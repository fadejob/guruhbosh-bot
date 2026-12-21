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
import { applySettingToggle, settingsKeyboard, settingsText } from "../admin/settings";
import { resolveReference } from "../mentions/mentions";
import { getMembers } from "../context/memory";

const isGroup = (ctx: Context) => ctx.chat?.type === "group" || ctx.chat?.type === "supergroup";

export const HELP = `<b>GURUHBOSH</b> — guruhning hazilkash a'zosi 😎

• Meni <b>@ bilan belgilang</b> yoki xabarimga <b>reply</b> qiling — gapingizni o'qib, javob beraman
• /roast @user — yoki birovning xabariga reply qilib /roast
• /roastme — o'zingni roast qildir

Kerak joyda o'zim meme ham chizaman 🎨`;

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
      await sendHtml(groupId, `Salom, xalq! Men <b>GURUHBOSH</b> — endi bu guruhning rasmiy hazilkashiman 😎\nHammani kuzataman, eslab qolaman va o'z vaqtida "tuzlayman". Yordam: /help`);
    } else if (st === "administrator" && old !== "administrator") {
      await sendHtml(groupId, "Adminlik uchun rahmat 🫡 endi kuchim to'liq. Qochib qutulolmaysizlar 😈");
    }
  });

  bot.command(["start", "help", "yordam"], (ctx) => ctx.reply(HELP, { parse_mode: "HTML" }));

  // ---- groups only from here ----
  const g = bot.filter(isGroup);

  g.command("roast", async (ctx) => {
    const target = await targetFrom(ctx);
    if (!target) return ctx.reply("Kimni? /roast @username yoki xabarga reply qiling");
    await enqueueAi({ type: "roast", groupId: ctx.chat.id.toString(), targetId: target.toString(), requestedBy: ctx.from!.id.toString(), replyTo: ctx.msg.message_id });
  });
  g.command("roastme", async (ctx) => {
    await enqueueAi({ type: "roast", groupId: ctx.chat.id.toString(), targetId: ctx.from!.id.toString(), requestedBy: ctx.from!.id.toString(), replyTo: ctx.msg.message_id });
  });
  // ---- callbacks ----
  bot.on("callback_query:data", async (ctx) => {
    const data = ctx.callbackQuery.data;
    const chatId = ctx.callbackQuery.message?.chat.id;
    if (!chatId) return ctx.answerCallbackQuery();
    const groupId = BigInt(chatId);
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

  // ---- membership & messages ----
  g.on("message:new_chat_members", async (ctx) => {
    await ingestNewMembers(ctx.msg, await botInfo());
  });
  g.on("message:left_chat_member", (ctx) => ingestLeftMember(ctx.msg));
  g.on("message", async (ctx) => {
    if (ctx.msg.text?.startsWith("/")) return; // unknown commands are not chat
    await ingestGroupMessage(ctx.msg, await botInfo());
  });

  bot.catch((err) => captureError(err.error, { update: err.ctx.update.update_id }));
  return bot;
}

export const BOT_COMMANDS = [
  { command: "roast", description: "Roast qilish (@user yoki xabarga reply)" },
  { command: "roastme", description: "O'zimni roast qil" },
  { command: "help", description: "Yordam" },
];
