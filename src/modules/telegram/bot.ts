/**
 * grammY bot: commands, callbacks, membership events. The same Bot instance serves
 * long polling (local / single VPS) and webhook mode (updates arrive via the queue).
 */
import { Bot, type Context } from "grammy";
import { autoRetry } from "@grammyjs/auto-retry";
import { env } from "../../lib/env";
import { prisma, logger, captureError } from "../../lib/infra";
import { enqueueAi } from "../../queue/queues";
import { firstTimeUpdate, ingestGroupMessage, ingestNewMembers, ingestLeftMember, upsertGroup, upsertUser, upsertMember } from "./ingest";
import { botInfo, isGroupAdmin, sendHtml } from "./api";
import { mayAnswer } from "../admin/limits";
import { applySettingToggle, settingsKeyboard, settingsText } from "../admin/settings";
import { resolveReference } from "../mentions/mentions";
import { getMembers } from "../context/memory";
import { onPollAnswer } from "../polls/polls";
import { answerQuiz } from "../quiz/quiz";
import { addFeedback, reactionScore } from "../emotion/feedback";
import { startGroup } from "../arcade/auth";
import { onPress } from "../rival/duel";
import { afterGame, refuse } from "../rival/rival";

const isGroup = (ctx: Context) => ctx.chat?.type === "group" || ctx.chat?.type === "supergroup";

export const HELP = `😈 <b>ZARDA</b>, bu guruhning eng kuchli raqibi. Yordamchi emasman, lekin mayli, bir marta aytaman:

• Meni <b>@ bilan belgilang</b>, <b>Zarda</b> deb chaqiring yoki xabarimga <b>reply</b> qiling. Javobini olasiz
• Kuniga bittangizni <b>duelga</b> o'zim chaqiraman, har safar boshqa o'yin. O'zingiz ham "Zarda, shashkada duelga chiq" yoki "Zarda, Aziz bilan Bobur duel qilsin" desangiz bo'ladi
• /oyin: UNO, Xodilka, X-O, Mafiya, Shashka, Sakrash, Ping-pong. U yerda ham raqib menman 🎮
• <b>Video tashla futbol haqida</b>, <b>latifa ayt</b>, <b>Azizni roast qil</b>: meni belgilab yozing
• /roast @user yoki birovning xabariga reply qilib /roast, o'zingiz uchun /roastme

3 ta mantiqiy savol, so'rovnoma, tanlov va a'zolar dueli ham mendan ⚔️ Natijalar har kuni soat 19:30 da, haftalik ballar yakshanba kuni 🏆`;

const playButton = () => (env().PUBLIC_URL ? { text: "🎮 O'yinlar", web_app: { url: `${env().PUBLIC_URL}/play` } } : null);

/** Resolve a target user from reply or argument. */
async function targetFrom(ctx: Context): Promise<bigint | null> {
  const reply = ctx.message?.reply_to_message?.from;
  if (reply && !reply.is_bot) {
    await upsertUser(reply);
    return BigInt(reply.id);
  }
  const ent = ctx.message?.entities?.find((e) => e.type === "text_mention");
  if (ent && "user" in ent && ent.user) return BigInt(ent.user.id);
  const arg = (ctx.match as string | undefined)?.trim().split(/\s+/)[0];
  if (!arg || !ctx.chat) return null;
  const m = resolveReference(arg, await getMembers(BigInt(ctx.chat.id)));
  return m?.id ?? null;
}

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
  bot.command(["start", "help", "yordam"], (ctx) => {
    const button = isGroup(ctx) ? null : playButton(); // Telegram allows web_app buttons in private chats only
    return ctx.reply(HELP, { parse_mode: "HTML", ...(button ? { reply_markup: { inline_keyboard: [[button]] } } : {}) });
  });

  // ---- groups only from here ----
  const g = bot.filter(isGroup);

  g.command("roast", async (ctx) => {
    const target = await targetFrom(ctx);
    if (!target) return ctx.reply("Kimni? /roast @username yoki xabarga reply qiling");
    if (!(await mayAnswer(BigInt(ctx.chat.id), BigInt(ctx.from!.id), ctx.msg.message_id))) return;
    await enqueueAi({ type: "roast", groupId: ctx.chat.id.toString(), targetId: target.toString(), requestedBy: ctx.from!.id.toString(), replyTo: ctx.msg.message_id });
  });
  g.command("roastme", async (ctx) => {
    if (!(await mayAnswer(BigInt(ctx.chat.id), BigInt(ctx.from!.id), ctx.msg.message_id))) return;
    await enqueueAi({ type: "roast", groupId: ctx.chat.id.toString(), targetId: ctx.from!.id.toString(), requestedBy: ctx.from!.id.toString(), replyTo: ctx.msg.message_id });
  });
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
      if (data.startsWith("rv:no:")) {
        const text = await refuse(groupId, person.id, msg, data, person);
        return void (await ctx.answerCallbackQuery(text ? { text } : undefined).catch(() => undefined));
      }
      const r = await onPress(groupId, person.id, msg, data, person);
      await ctx.answerCallbackQuery(r.text ? { text: r.text } : undefined).catch(() => undefined); // an old press cannot be answered any more
      if (r.finished) await afterGame(groupId, { ...r.finished, game: "xo_duel", replyTo: msg, duel: true });
      return;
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
    await ingestGroupMessage(ctx.msg, await botInfo());
  });

  bot.catch((err) => captureError(err.error, { update: err.ctx.update.update_id }));
  return bot;
}

export const BOT_COMMANDS = [
  { command: "oyin", description: "O'yinlar: UNO, Xodilka, X-O..." },
  { command: "roast", description: "Roast qilish (@user yoki xabarga reply)" },
  { command: "roastme", description: "O'zimni roast qil" },
  { command: "help", description: "Yordam" },
];
