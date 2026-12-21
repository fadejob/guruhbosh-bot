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
import { applySettingToggle, getSettings, settingsKeyboard, settingsText } from "../admin/settings";
import { allGames, findGame, startGame, stopGame, gameOnCallback } from "../games/engine";
import "../games/modules";
import { leaderboard, leaderboardHtml, type Period } from "../scoring/xp";
import { escapeHtml, resolveReference } from "../mentions/mentions";
import { getMembers } from "../context/memory";
import { redact } from "../moderation/moderation";
import { embed } from "../ai/mistral";
import { linkImports, historyProfile } from "../history/history";

const isGroup = (ctx: Context) => ctx.chat?.type === "group" || ctx.chat?.type === "supergroup";

export const HELP = `<b>GURUHBOSH</b> — guruhning hazilkash a'zosi 😎
Meni @ bilan chaqiring yoki xabarimga javob yozing.

<b>Hazil</b>
/roast @user — do'stona roast (yoki xabarga reply)
/roastme — o'zingni roast qildir
/meme [g'oya] — meme yasash
/bashorat — kulgili bashorat

<b>O'yinlar</b>  /oyin — ro'yxat, /stop — to'xtatish
<b>Reyting</b>  /reyting [kun|hafta|oy|umumiy], /profil

<b>Maxfiylik</b>
/eslab [fakt] — men haqingda eslab qolsin
/xotiram — men haqimda nimani biladi
/unut — men haqimdagi xotirani o'chirish
/roastoff, /roaston — roastdan voz kechish/qaytish

<b>Adminlar</b>
/sozlamalar — barcha avtomatik funksiyalar
/tinch 23 8 — tinch vaqt (yoki /tinch off)
/cheklash [daqiqa] — reply qilingan odamni bot uchun vaqtincha cheklash, /ruxsat — bekor qilish
/xotira_tozalash — guruh xotirasini o'chirish
/hisobot — haftalik hisobot hozir
/tarix_ulash — import qilingan eski yozishmalarni guruhga ulash

<b>Ovozlar</b>  @ovozqanibot orqali yuborilgan ovozlarni o'rganaman: /ovozlar`;

async function requireAdmin(ctx: Context): Promise<boolean> {
  if (!ctx.chat || !ctx.from) return false;
  const ok = await isGroupAdmin(BigInt(ctx.chat.id), ctx.from.id);
  if (!ok) await ctx.reply("Bu buyruq faqat guruh adminlari uchun 👮");
  return ok;
}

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
  g.command("meme", async (ctx) => {
    const s = await getSettings(BigInt(ctx.chat.id));
    if (!s.memesEnabled) return ctx.reply("Meme bu guruhda o'chirilgan");
    const idea = (ctx.match as string).trim() || "guruhdagi oxirgi suhbatdagi eng kulgili vaziyat";
    await enqueueAi({ type: "meme", groupId: ctx.chat.id.toString(), idea: redact(idea), requestedBy: ctx.from!.id.toString(), replyTo: ctx.msg.message_id });
  });
  g.command("bashorat", (ctx) => enqueueAi({ type: "prediction", groupId: ctx.chat.id.toString(), replyTo: ctx.msg.message_id }));

  g.command(["oyin", "game"], async (ctx) => {
    const groupId = BigInt(ctx.chat.id);
    const s = await getSettings(groupId);
    if (!s.gamesEnabled) return ctx.reply("O'yinlar bu guruhda o'chirilgan");
    const [name, ...rest] = (ctx.match as string).trim().split(/\s+/);
    const mod = name ? findGame(name) : undefined;
    if (!mod) {
      const list = allGames().map((x) => `• <code>/oyin ${x.aliases[0]}</code> — <b>${x.title}</b>: ${escapeHtml(x.description)}`).join("\n");
      return ctx.reply(`🎮 <b>O'yinlar</b>\n${list}`, { parse_mode: "HTML" });
    }
    let args = rest.join(" ");
    const replyUser = ctx.msg.reply_to_message?.from;
    if (replyUser && !replyUser.is_bot) {
      await upsertUser(replyUser);
      args = `${replyUser.username ? "@" + replyUser.username : replyUser.first_name} ${args}`;
    }
    await startGame(groupId, mod.type, { id: BigInt(ctx.from!.id), firstName: ctx.from!.first_name }, args);
  });
  g.command("stop", async (ctx) => {
    const ok = await stopGame(BigInt(ctx.chat.id));
    await ctx.reply(ok ? "O'yin to'xtatildi ⏹" : "Hozir o'yin yo'q");
  });

  g.command("reyting", async (ctx) => {
    const arg = (ctx.match as string).trim().toLowerCase();
    const map: Record<string, [Period, string]> = {
      kun: ["day", "Kunlik reyting"],
      hafta: ["week", "Haftalik reyting"],
      oy: ["month", "Oylik reyting"],
      umumiy: ["all", "Umumiy reyting"],
    };
    const [period, title] = map[arg] ?? map.hafta;
    const rows = await leaderboard(BigInt(ctx.chat.id), period);
    await ctx.reply(leaderboardHtml(rows, `🏆 ${title}`), { parse_mode: "HTML" });
  });
  g.command("profil", async (ctx) => {
    const s = await prisma.userScore.findUnique({ where: { groupId_userId: { groupId: BigInt(ctx.chat.id), userId: BigInt(ctx.from!.id) } } });
    if (!s) return ctx.reply("Hali statistikang yo'q");
    await ctx.reply(
      `👤 <b>${escapeHtml(ctx.from!.first_name)}</b>\nXP: ${s.xp} · Level: ${s.level}\nG'alabalar: ${s.wins} · O'yinlar: ${s.gamesPlayed}\nRoast: ${s.roastWins}W/${s.roastLosses}L · Xabarlar: ${s.messages}`,
      { parse_mode: "HTML" },
    );
  });

  // ---- privacy: users manage their own memory ----
  g.command("eslab", async (ctx) => {
    const fact = redact((ctx.match as string).trim());
    if (fact.length < 3) return ctx.reply("Masalan: /eslab men futbolni yaxshi ko'raman");
    const groupId = BigInt(ctx.chat.id);
    const row = await prisma.userMemory.create({ data: { groupId, userId: BigInt(ctx.from!.id), type: "stated_fact", content: fact.slice(0, 300), source: "stated", verified: true } });
    await prisma.user.update({ where: { id: BigInt(ctx.from!.id) }, data: { profilingOptOut: false } });
    try {
      const [v] = await embed([fact]);
      await prisma.memoryEmbedding.create({ data: { groupId, userMemoryId: row.id, vector: v } });
    } catch {
      /* embeddings are best-effort */
    }
    await ctx.reply("Eslab qoldim 🧠 (endi bu sening ustingdan kulishga ham ishlatilishi mumkin 😏)");
  });
  g.command("xotiram", async (ctx) => {
    const rows = await prisma.userMemory.findMany({ where: { groupId: BigInt(ctx.chat.id), userId: BigInt(ctx.from!.id) }, orderBy: { createdAt: "desc" }, take: 20 });
    if (!rows.length) return ctx.reply("Sen haqingda hech narsa eslab qolmaganman 🤷");
    const lines = rows.map((r) => `• ${escapeHtml(r.content)}${r.source === "inferred" ? " <i>(taxmin)</i>" : ""}`);
    await ctx.reply(`🧠 <b>Sen haqingda bilganlarim</b> (shu guruhda):\n${lines.join("\n")}\n\nO'chirish: /unut`, { parse_mode: "HTML" });
  });
  g.command("unut", async (ctx) => {
    const r = await prisma.userMemory.deleteMany({ where: { groupId: BigInt(ctx.chat.id), userId: BigInt(ctx.from!.id) } });
    await prisma.user.update({ where: { id: BigInt(ctx.from!.id) }, data: { profilingOptOut: true } });
    await ctx.reply(`🗑 ${r.count} ta xotira o'chirildi. Endi sen haqingda yangi xulosalar yozmayman. Qaytarish: /eslab ...`);
  });
  g.command("roastoff", async (ctx) => {
    await prisma.user.update({ where: { id: BigInt(ctx.from!.id) }, data: { roastOptOut: true } });
    await ctx.reply("Bo'pti, seni roast qilmayman 🕊");
  });
  g.command("roaston", async (ctx) => {
    await prisma.user.update({ where: { id: BigInt(ctx.from!.id) }, data: { roastOptOut: false } });
    await ctx.reply("Qaytding! Endi ehtiyot bo'l 😈");
  });

  // ---- admin ----
  g.command(["sozlamalar", "settings"], async (ctx) => {
    if (!(await requireAdmin(ctx))) return;
    const s = await getSettings(BigInt(ctx.chat.id));
    await ctx.reply(settingsText(s), {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: settingsKeyboard(s).map((r) => r.map((b) => ({ text: b.text, callback_data: b.data }))) },
    });
  });
  g.command("tinch", async (ctx) => {
    if (!(await requireAdmin(ctx))) return;
    const groupId = BigInt(ctx.chat.id);
    const arg = (ctx.match as string).trim();
    if (arg === "off") {
      await prisma.groupSettings.update({ where: { groupId }, data: { quietStart: null, quietEnd: null } });
      return ctx.reply("Tinch vaqt o'chirildi");
    }
    const [a, b] = arg.split(/\s+/).map(Number);
    if (!(a >= 0 && a < 24 && b >= 0 && b < 24)) return ctx.reply("Format: /tinch 23 8 (soatlar) yoki /tinch off");
    await prisma.groupSettings.update({ where: { groupId }, data: { quietStart: a, quietEnd: b } });
    await ctx.reply(`🌙 Tinch vaqt: ${a}:00–${b}:00. Bu vaqtda o'zimdan gapirmayman.`);
  });
  g.command("cheklash", async (ctx) => {
    if (!(await requireAdmin(ctx))) return;
    const target = ctx.msg.reply_to_message?.from;
    if (!target) return ctx.reply("Kimni cheklash kerak? Uning xabariga reply qiling: /cheklash 60");
    const minutes = Math.min(Math.max(Number((ctx.match as string).trim()) || 60, 1), 10080);
    await upsertUser(target);
    await prisma.groupMember.upsert({
      where: { groupId_userId: { groupId: BigInt(ctx.chat.id), userId: BigInt(target.id) } },
      create: { groupId: BigInt(ctx.chat.id), userId: BigInt(target.id), mutedUntil: new Date(Date.now() + minutes * 60_000) },
      update: { mutedUntil: new Date(Date.now() + minutes * 60_000) },
    });
    await ctx.reply(`⛔ ${escapeHtml(target.first_name)} ${minutes} daqiqa davomida bot bilan muloqot qila olmaydi.`, { parse_mode: "HTML" });
  });
  g.command("ruxsat", async (ctx) => {
    if (!(await requireAdmin(ctx))) return;
    const target = ctx.msg.reply_to_message?.from;
    if (!target) return ctx.reply("Xabariga reply qiling: /ruxsat");
    await prisma.groupMember.updateMany({ where: { groupId: BigInt(ctx.chat.id), userId: BigInt(target.id) }, data: { mutedUntil: null } });
    await ctx.reply("✅ Cheklov olib tashlandi");
  });
  g.command("xotira_tozalash", async (ctx) => {
    if (!(await requireAdmin(ctx))) return;
    const groupId = BigInt(ctx.chat.id);
    const [a, b, c] = await prisma.$transaction([
      prisma.groupMemory.deleteMany({ where: { groupId } }),
      prisma.userMemory.deleteMany({ where: { groupId } }),
      prisma.conversation.deleteMany({ where: { groupId } }),
    ]);
    await prisma.group.update({ where: { id: groupId }, data: { humorStyle: null } });
    await ctx.reply(`🧹 Guruh xotirasi tozalandi (${a.count + b.count + c.count} ta yozuv).`);
  });
  g.command("tarix", async (ctx) => {
    const groupId = BigInt(ctx.chat.id);
    const [total, done] = await Promise.all([
      prisma.importedMessage.count({ where: { groupId } }),
      prisma.importedMessage.count({ where: { groupId, processed: true } }),
    ]);
    if (!total) return ctx.reply("Bu guruhga eski yozishmalar ulanmagan. Admin: /tarix_ulash");
    await ctx.reply(`📚 ${escapeHtml(await historyProfile(groupId))}\nXotiraga o'qib chiqilgan: ${done}/${total}`, { parse_mode: "HTML" });
  });
  g.command("tarix_ulash", async (ctx) => {
    if (!(await requireAdmin(ctx))) return;
    const groupId = BigInt(ctx.chat.id);
    const titles = await prisma.importedMessage.groupBy({ by: ["groupTitle"], where: { groupId: null }, _count: { _all: true } });
    const arg = (ctx.match as string).trim();
    const pick = arg ? titles.find((t) => t.groupTitle === arg) : titles.length === 1 ? titles[0] : undefined;
    if (!pick) {
      if (!titles.length) return ctx.reply("Ulanmagan import yo'q.");
      return ctx.reply(`Qaysi tarix? /tarix_ulash <nom>\n${titles.map((t) => `• ${t.groupTitle} (${t._count._all})`).join("\n")}`);
    }
    const n = await linkImports(groupId, pick.groupTitle, true);
    await enqueueAi({ type: "import_digest", groupId: groupId.toString() }, { jobId: `digest-${groupId}-${Date.now()}` });
    await ctx.reply(`✅ "${pick.groupTitle}" tarixidan ${n} ta xabar ulandi. Endi ularni o'qib, eslab qolaman 🧠`);
  });
  g.command("ovozlar", async (ctx) => {
    const groupId = BigInt(ctx.chat.id);
    const clips = await prisma.voiceClip.findMany({ where: { groupId }, orderBy: { uses: "desc" }, take: 10 });
    if (!clips.length) return ctx.reply("Hali ovozli mem o'rganmadim. @ovozqanibot orqali yuboring — eslab qolaman 🎙");
    await ctx.reply(`🎙 <b>Guruhning eng ko'p ishlatilgan ovozlari</b>\n${clips.map((c, i) => `${i + 1}. ${escapeHtml(c.transcript ?? "(hali eshitilmagan)")} — ${c.uses}x`).join("\n")}`, { parse_mode: "HTML" });
  });
  g.command("hisobot", async (ctx) => {
    if (!(await requireAdmin(ctx))) return;
    await enqueueAi({ type: "weekly_report", groupId: ctx.chat.id.toString() });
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
    if (data.startsWith("g:")) {
      const [, gameId, ...rest] = data.split(":");
      await upsertUser(ctx.from);
      await upsertMember(groupId, BigInt(ctx.from.id));
      try {
        const text = await gameOnCallback(BigInt(gameId), groupId, BigInt(ctx.from.id), rest.join(":"));
        return ctx.answerCallbackQuery(text ? { text } : undefined);
      } catch (e) {
        captureError(e, { where: "game callback" });
        return ctx.answerCallbackQuery({ text: "Xatolik, qayta urinib ko'ring" });
      }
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
  { command: "help", description: "Yordam" },
  { command: "roast", description: "Do'stona roast (@user yoki reply)" },
  { command: "roastme", description: "O'zimni roast qil" },
  { command: "meme", description: "Meme yasash" },
  { command: "oyin", description: "O'yinlar" },
  { command: "stop", description: "O'yinni to'xtatish" },
  { command: "reyting", description: "Reyting: kun|hafta|oy|umumiy" },
  { command: "profil", description: "Mening statistikam" },
  { command: "bashorat", description: "Kulgili bashorat" },
  { command: "eslab", description: "Men haqimda eslab qol" },
  { command: "xotiram", description: "Men haqimda nima bilasan" },
  { command: "unut", description: "Men haqimdagi xotirani o'chir" },
  { command: "roastoff", description: "Meni roast qilma" },
  { command: "roaston", description: "Roastga qaytish" },
  { command: "sozlamalar", description: "Admin: sozlamalar" },
  { command: "tinch", description: "Admin: tinch vaqt" },
  { command: "cheklash", description: "Admin: vaqtincha cheklash" },
  { command: "hisobot", description: "Admin: haftalik hisobot" },
  { command: "tarix", description: "Guruh tarixi holati" },
  { command: "tarix_ulash", description: "Admin: eski yozishmalarni ulash" },
  { command: "ovozlar", description: "O'rganilgan ovozli memlar" },
];
