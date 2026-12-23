/**
 * grammY bot: commands, callbacks, membership events. The same Bot instance serves
 * long polling (local / single VPS) and webhook mode (updates arrive via the queue).
 */
import { Bot, type Context } from "grammy";
import { autoRetry } from "@grammyjs/auto-retry";
import { env } from "../../lib/env";
import { prisma, logger, captureError } from "../../lib/infra";
import { firstTimeUpdate, ingestGroupMessage, ingestNewMembers, ingestLeftMember, upsertGroup, upsertUser, upsertMember } from "./ingest";
import { botInfo, isGroupAdmin, sendHtml } from "./api";
import { chatAwake } from "../admin/limits";
import { pausedNow } from "../admin/settings";
import { groupApproved } from "../admin/approval";
import { BLOCKED_PLAY, isBlocked } from "../moderation/abuse";
import { applySettingToggle, settingsKeyboard, settingsText } from "../admin/settings";
import { onPollAnswer } from "../polls/polls";
import { answerQuiz } from "../quiz/quiz";
import { addFeedback, reactionScore } from "../emotion/feedback";
import { startGroup } from "../arcade/auth";
import { IN_APP } from "../rival/lines";
import { refuse } from "../rival/rival";
import { again } from "../../lib/kv";

const isGroup = (ctx: Context) => ctx.chat?.type === "group" || ctx.chat?.type === "supergroup";

export const HELP = `😈 <b>ZARDA</b>, bu guruhning eng kuchli raqibi. Yordamchi emasman, lekin mayli, bir marta aytaman:

• Meni <b>@ bilan belgilang</b>, <b>Zarda</b> deb chaqiring yoki xabarimga <b>reply</b> qiling. Javobini olasiz
• Kuniga bittangizni <b>duelga</b> o'zim chaqiraman, har safar boshqa o'yin. O'zingiz ham "Zarda, shashkada duelga chiq" yoki "Zarda, Aziz bilan Bobur duel qilsin" desangiz bo'ladi
• /oyin: UNO, Xodilka, X-O, Mafiya, Shashka, Sakrash, Ping-pong. U yerda ham raqib menman 🎮
• <b>Video tashla futbol haqida</b>, <b>latifa ayt</b>: meni belgilab yozing

So'rovnoma, tanlov va a'zolar dueli ham mendan ⚔️ Natijalar har kuni soat 19:30 da, haftalik ballar yakshanba kuni 🏆`;

const playButton = () => (env().PUBLIC_URL ? { text: "🎮 O'yinlar", web_app: { url: `${env().PUBLIC_URL}/play` } } : null);

export function createBot(): Bot {
  const bot = new Bot(env().TELEGRAM_BOT_TOKEN);
  bot.api.config.use(autoRetry({ maxRetryAttempts: 3, maxDelaySeconds: 30 }));

  // 1. dedupe every update
  bot.use(async (ctx, next) => {
    const first = await firstTimeUpdate(ctx.update.update_id, Object.keys(ctx.update).filter((k) => k !== "update_id")[0] ?? "?", ctx.chat ? BigInt(ctx.chat.id) : undefined);
    if (!first) return logger.debug({ id: ctx.update.update_id }, "duplicate update skipped");
    await next();
  });

  // 2. keep users/groups/members fresh for commands too
  bot.use(async (ctx, next) => {
    if (isGroup(ctx) && ctx.from && !ctx.from.is_bot && ctx.chat) {
      await upsertGroup(ctx.chat);
      await upsertUser(ctx.from);
      await upsertMember(BigInt(ctx.chat.id), BigInt(ctx.from.id));
    }
    await next();
  });

  // 2b. a group not allowed in the web panel: the bot does nothing there (it only shows up in the panel)
  bot.use(async (ctx, next) => {
    if (isGroup(ctx) && ctx.chat && !ctx.myChatMember && !(await groupApproved(BigInt(ctx.chat.id)))) return;
    await next();
  });

  // 3. a person blocked for swearing gets nothing from the bot: no commands, buttons, quiz or contest answers (plain messages are still remembered in ingest)
  bot.use(async (ctx, next) => {
    const from = ctx.from ?? ctx.pollAnswer?.user;
    if (from && !from.is_bot && (ctx.callbackQuery || ctx.pollAnswer || ctx.messageReaction || ctx.message?.text?.startsWith("/")) && (await isBlocked(BigInt(from.id)))) {
      if (ctx.callbackQuery) await ctx.answerCallbackQuery({ text: BLOCKED_PLAY, show_alert: true }).catch(() => undefined);
      return;
    }
    await next();
  });

  // 4. Zarda switched off in this group (web panel): commands get no answer either (messages are still remembered)
  bot.use(async (ctx, next) => {
    if (ctx.chat && ctx.chat.type !== "private" && ctx.message?.text?.startsWith("/") && (await pausedNow(BigInt(ctx.chat.id)))) return;
    await next();
  });

  // bot itself added / promoted / removed
  bot.on("my_chat_member", async (ctx) => {
    const st = ctx.myChatMember.new_chat_member.status;
    const groupId = BigInt(ctx.chat.id);
    if (st === "left" || st === "kicked") {
      await prisma.group.updateMany({ where: { id: groupId }, data: { isActive: false } });
      return;
    }
    await upsertGroup(ctx.chat);
    const old = ctx.myChatMember.old_chat_member.status;
    if (!(await groupApproved(groupId))) return; // says nothing until the admin allows this group
    if ((old === "left" || old === "kicked") && (st === "member" || st === "administrator")) {
      await sendHtml(groupId, `Keldim. Men <b>ZARDA</b>, bu guruhning eng kuchli raqibi 😈\nOldingi zo'rlaringiz endi iste'foga chiqsin. Kimligimni bilmoqchi bo'lsangiz: /help`);
    } else if (st === "administrator" && old !== "administrator") {
      await sendHtml(groupId, "Admin bo'ldim. Endi kuchim to'liq, qochib qutulolmaysizlar 😈");
    }
  });

  bot.command(["oyin", "oyinlar", "games"], async (ctx) => {
    const url = isGroup(ctx) ? `https://t.me/${(await botInfo()).username}?startapp=${startGroup(BigInt(ctx.chat.id))}` : null;
    const button = url ? { text: "O'yinlarni ochish", url } : playButton();
    if (!button) return ctx.reply("O'yinlar hozircha yopiq");
    await ctx.reply("🎮 Qaysi o'yinda yutqazmoqchisan? UNO, Xodilka, X-O, Mafiya, Shashka, Sakrash, Ping-pong", { reply_markup: { inline_keyboard: [[button]] } });
  });
  bot.command(["start", "help", "yordam"], async (ctx) => {
    if (isGroup(ctx) && !(await chatAwake(BigInt(ctx.chat.id)))) return; // asleep outside 18:00–23:30
    const button = isGroup(ctx) ? null : playButton(); // Telegram allows web_app buttons in private chats only
    return ctx.reply(HELP, { parse_mode: "HTML", ...(button ? { reply_markup: { inline_keyboard: [[button]] } } : {}) });
  });

  // ---- groups only from here ----
  const g = bot.filter(isGroup);

  // ---- callbacks ----
  bot.on("callback_query:data", async (ctx) => {
    const data = ctx.callbackQuery.data;
    const chatId = ctx.callbackQuery.message?.chat.id;
    if (!chatId) return ctx.answerCallbackQuery();
    const groupId = BigInt(chatId);
    if (data.startsWith("quiz:")) return ctx.answerCallbackQuery({ text: await answerQuiz(groupId, BigInt(ctx.from.id), data) });
    if (data.startsWith("rv:")) {
      const msg = ctx.callbackQuery.message!.message_id;
      const person = { id: BigInt(ctx.from.id), firstName: ctx.from.first_name, username: ctx.from.username ?? null };
      const text = data.startsWith("rv:no:") ? await refuse(groupId, person.id, msg, data, person) : IN_APP; // the rest are buttons of old messages
      return void (await ctx.answerCallbackQuery(text ? { text } : undefined).catch(() => undefined)); // an old press cannot be answered any more
    }
    if (data.startsWith("set:")) {
      if (!(await isGroupAdmin(groupId, ctx.from.id))) return ctx.answerCallbackQuery({ text: "Faqat adminlar uchun", show_alert: true });
      const key = data.slice(4);
      if (key === "noop") return ctx.answerCallbackQuery();
      const s = await applySettingToggle(groupId, key);
      await ctx.editMessageText(settingsText(s), {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: settingsKeyboard(s).map((r) => r.map((b) => ({ text: b.text, callback_data: b.data }))) },
      }).catch(() => undefined);
      return ctx.answerCallbackQuery({ text: "Saqlandi" });
    }
    return ctx.answerCallbackQuery();
  });

  // ---- reactions teach the bot what the group likes ----
  bot.on("message_reaction", (ctx) => {
    const r = ctx.messageReaction;
    return addFeedback(BigInt(ctx.chat.id), r.message_id, reactionScore(r.new_reaction) - reactionScore(r.old_reaction));
  });

  // ---- contests are Telegram quizzes ----
  bot.on("poll_answer", async (ctx) => {
    const { poll_id, user, option_ids } = ctx.pollAnswer;
    if (!user || user.is_bot) return;
    await upsertUser(user);
    await onPollAnswer(poll_id, BigInt(user.id), option_ids[0]);
  });

  // ---- membership & messages ----
  g.on("message:new_chat_members", async (ctx) => {
    await ingestNewMembers(ctx.msg, await botInfo());
  });
  g.on("message:left_chat_member", async (ctx) => {
    await ingestLeftMember(ctx.msg);
    if (ctx.msg.left_chat_member.id === ctx.me.id) await prisma.group.updateMany({ where: { id: BigInt(ctx.chat.id) }, data: { isActive: false } }); // step 2 has just marked it active
  });
  g.on("message", async (ctx) => {
    if (ctx.msg.text?.startsWith("/")) return; // unknown commands are not chat
    await again(async () => ingestGroupMessage(ctx.msg, await botInfo())); // safe to repeat: the message and its jobs are stored once
  });

  bot.catch((err) => captureError(err.error, { update: err.ctx.update.update_id }));
  return bot;
}

export const BOT_COMMANDS = [
  { command: "oyin", description: "O'yinlar: UNO, Xodilka, X-O..." },
  { command: "help", description: "Yordam" },
];
