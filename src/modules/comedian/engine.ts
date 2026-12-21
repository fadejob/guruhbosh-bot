/**
 * Comedian engine: decides whether/how to react and produces the text.
 * One structured Mistral call returns {action, text, meme_idea}.
 */
import { prisma, logger } from "../../lib/infra";
import { PERSONA, MENTION_RULES } from "../ai/persona";
import { aiStructured, ComedianDecision, ShortText } from "../ai/schemas";
import { aiAvailable } from "../ai/mistral";
import { buildContext, contextPrompt, type GroupContext } from "../context/memory";
import { renderMentions, normalizeAiMentions, escapeHtml, displayName } from "../mentions/mentions";
import { isOutputSafe, isRepeat, textHash, maskProfanity } from "../moderation/moderation";
import { getSettings } from "../admin/settings";
import { sendHtml, sendVoice, typing, tg } from "../telegram/api";

import { enqueueAi } from "../../queue/queues";

export type ReplyReason = "mention" | "reply_to_bot" | "ambient" | "media";

async function logInteraction(
  groupId: bigint,
  kind: string,
  meta: { model: string; promptTokens: number; completionTokens: number; latencyMs: number } | null,
  output: string | null,
  error?: string,
) {
  await prisma.aiInteraction
    .create({
      data: {
        groupId,
        kind,
        model: meta?.model ?? "unknown",
        promptTokens: meta?.promptTokens ?? 0,
        completionTokens: meta?.completionTokens ?? 0,
        latencyMs: meta?.latencyMs ?? 0,
        output,
        textHash: output ? textHash(output) : null,
        success: !error,
        error: error?.slice(0, 500),
      },
    })
    .catch((e) => logger.warn({ e: e.message }, "log interaction failed"));
}

/** Deliver an AI line to the group: mention rendering, safety, repetition guard. */
export async function deliver(groupId: bigint, ctx: Pick<GroupContext, "members">, aiText: string, kind: string, replyTo?: number, meta?: Parameters<typeof logInteraction>[2]) {
  const normalized = maskProfanity(normalizeAiMentions(aiText.trim(), ctx.members));
  if (!isOutputSafe(normalized)) {
    await logInteraction(groupId, kind, meta ?? null, normalized, "unsafe output blocked");
    return false;
  }
  if (await isRepeat(groupId, normalized)) {
    await logInteraction(groupId, kind, meta ?? null, normalized, "repeat blocked");
    return false;
  }
  const { html } = renderMentions(normalized, ctx.members);
  if (!html) return false;
  await sendHtml(groupId, html, { replyTo, plainForLog: normalized });
  await logInteraction(groupId, kind, meta ?? null, normalized);
  return true;
}

const FALLBACKS = [
  "miyam hozir biroz qotib qoldi, keyinroq javob beraman 🫠",
  "hozir ilhom yo'q, choy ichib kelaman ☕",
  "server ham sizlarning gaplaringizdan charchadi shekilli 😅",
];

/** Main reaction to a message. */
export async function handleReply(groupId: bigint, tgMessageId: number, reason: ReplyReason) {
  const settings = await getSettings(groupId);
  const direct = reason === "mention" || reason === "reply_to_bot";
  if (!aiAvailable()) {
    if (direct) await sendHtml(groupId, escapeHtml(FALLBACKS[Math.floor(Math.random() * FALLBACKS.length)]), { replyTo: tgMessageId });
    return;
  }
  if (direct) await typing(groupId);

  const ctx = await buildContext(groupId);
  const trigger = await prisma.message.findUnique({ where: { groupId_tgMessageId: { groupId, tgMessageId } }, include: { user: true } });
  if (!trigger) return;
  const author = trigger.user ? `${displayName(trigger.user)} [ID ${trigger.userId}]` : "kimdir";

  const replied = trigger.replyToTgId
    ? await prisma.message.findUnique({ where: { groupId_tgMessageId: { groupId, tgMessageId: trigger.replyToTgId } }, include: { user: true } })
    : null;
  const repliedLine = replied?.text ? `\nU ${replied.fromBot ? "sening" : (replied.user ? displayName(replied.user) : "kimdir") + "ning"} shu xabaringga javob yozgan: "${replied.text.slice(0, 400)}"` : "";
  const instructions =
    `${author} senga yozdi: "${trigger.text ?? ""}"${repliedLine}\n` +
    `Vazifa: shu gapni tushunib, unga mos, mantiqli va kulgili javob ber (action "text"). Savol bo'lsa — avval aniq javob, keyin tegish. ` +
    `Odamni laqab bilan chaqirsang yoki eski voqeasini eslatsang — zo'r.` +
    (settings.memesEnabled
      ? ` Agar vaziyat rasmda ko'rsatilsa juda kulgili bo'ladigan bo'lsa (kamdan-kam, 10 tadan 1 holda), action "meme": text — qisqa izoh, meme_idea — aniq kim nima qilgani va nimasi kulgili.`
      : "");
  const clipList = ctx.clips.length
    ? `\nGuruhda ishlatiladigan ovozli memlar (@ovozqanibot). Vaziyatga AYNAN mos kelsa, matn o'rniga action "voice" va clip_id tanlashing mumkin (kamdan-kam, matndan ko'ra kuchliroq bo'lsagina):\n${ctx.clips.map((c) => `#${c.id}: "${(c.transcript ?? "").slice(0, 120)}"`).join("\n")}`
    : "";

  try {
    const { data, meta } = await aiStructured(
      ComedianDecision,
      [
        { role: "system", content: `${PERSONA}\n\n${MENTION_RULES}` },
        { role: "system", content: contextPrompt(ctx) },
        {
          role: "user",
          content: `${instructions}${clipList}\nJSON qaytar: {"action":"none|text|meme|voice","text":"guruhga yoziladigan gap (voice bo'lsa ixtiyoriy)","meme_idea":"agar meme bo'lsa, vaziyat tavsifi","clip_id":"voice bo'lsa ovoz raqami","reason":"qisqa sabab"}`,
        },
      ],
      { temperature: 0.75, maxTokens: 400, timeoutMs: 25_000 },
    );
    if (direct && data.action === "none") data.action = "text";
    if (data.action === "none" || (!data.text && data.action === "text")) {
      await logInteraction(groupId, "decision_none", meta, null);
      return;
    }
    if (data.action === "voice" && data.clip_id != null) {
      const clip = ctx.clips.find((c) => c.id.toString() === String(data.clip_id).replace("#", ""));
      if (clip && (await sendClip(groupId, clip, direct || Math.random() < 0.6 ? tgMessageId : undefined))) {
        if (data.text && direct) await deliver(groupId, ctx, data.text, "reply", undefined, meta);
        else await logInteraction(groupId, "voice_clip", meta, `[ovozli mem #${clip.id}] ${clip.transcript ?? ""}`);
        return;
      }
      data.action = "text"; // unknown clip → fall back to text
      if (!data.text) return;
    }
    if (data.action === "meme" && settings.memesEnabled && data.meme_idea) {
      if (data.text) await deliver(groupId, ctx, data.text, direct ? "reply" : "proactive", direct ? tgMessageId : undefined, meta);
      await enqueueAi({ type: "meme", groupId: groupId.toString(), idea: data.meme_idea, replyTo: tgMessageId });
      return;
    }
    await deliver(groupId, ctx, data.text, direct ? "reply" : "proactive", direct || Math.random() < 0.5 ? tgMessageId : undefined, meta);
  } catch (e) {
    await logInteraction(groupId, direct ? "reply" : "proactive", null, null, (e as Error).message);
    // answered with a fallback (or intentionally silent) → do not rethrow, a queue retry would double-post
    if (direct) await sendHtml(groupId, escapeHtml(FALLBACKS[Math.floor(Math.random() * FALLBACKS.length)]), { replyTo: tgMessageId }).catch(() => undefined);
    logger.warn({ e: (e as Error).message, groupId: groupId.toString() }, "reply AI failed");
  }
}

/** Re-send a learned voice clip (file_id received by this bot is reusable). Voice first, audio fallback. */
export async function sendClip(groupId: bigint, clip: { id: bigint; fileId: string; transcript: string | null }, replyTo?: number): Promise<boolean> {
  try {
    await sendVoice(groupId, clip.fileId, clip.transcript ?? "", replyTo);
  } catch {
    try {
      await tg().sendAudio(groupId.toString(), clip.fileId, replyTo ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {});
    } catch (e) {
      logger.warn({ e: (e as Error).message }, "clip send failed");
      return false;
    }
  }
  await prisma.voiceClip.update({ where: { id: clip.id }, data: { botUses: { increment: 1 } } });
  return true;
}

/** Generic one-shot comic line generator used by welcome / idle / report / prediction. */
export async function comicLine(groupId: bigint, kind: string, task: string, opts: { replyTo?: number; maxTokens?: number } = {}) {
  const ctx = await buildContext(groupId);
  if (!aiAvailable()) return false;
  const { data, meta } = await aiStructured(
    ShortText,
    [
      { role: "system", content: `${PERSONA}\n\n${MENTION_RULES}` },
      { role: "system", content: contextPrompt(ctx) },
      { role: "user", content: `${task}\nJSON qaytar: {"text":"..."}` },
    ],
    { temperature: 0.95, maxTokens: opts.maxTokens ?? 400 },
  );
  return deliver(groupId, ctx, data.text, kind, opts.replyTo, meta);
}

export async function welcome(groupId: bigint, userIds: bigint[]) {
  const settings = await getSettings(groupId);
  if (!settings.welcomeNew) return;
  const users = await prisma.user.findMany({ where: { id: { in: userIds } } });
  if (!users.length) return;
  const who = users.map((u) => `{{u:${u.id}}} (${displayName(u)})`).join(", ");
  const ok = await comicLine(
    groupId,
    "welcome",
    `Guruhga yangi a'zo(lar) qo'shildi: ${who}. Ularni darhol ${"{{u:ID}}"} bilan belgilab, guruh uslubida hazil bilan kutib ol. Xohlasang, o'zini tanishtirishni taklif qil (masalan qiziqishlari). 1-3 gap.`,
  ).catch((e) => {
    logger.warn({ e: (e as Error).message }, "welcome AI failed");
    return false;
  });
  if (!ok) {
    const names = users.map((u) => (u.username ? `@${escapeHtml(u.username)}` : `<a href="tg://user?id=${u.id}">${escapeHtml(u.firstName)}</a>`)).join(", ");
    await sendHtml(groupId, `${names}, xush kelibsan! O'zingni tanishtir, bu yerda hazilni yuragi keng odamlar yashaydi 😄`);
  }
}

export async function idlePing(groupId: bigint) {
  await comicLine(
    groupId,
    "idle",
    `Guruh anchadan beri jim. Jimlikni buzish uchun quyidagilardan BIRINI qil: kutilmagan qiziq savol ber, yoki biror a'zoni ({{u:ID}}) hazil bilan suhbatga chaqir, yoki /oyin buyrug'i bilan mini-o'yin o'ynashni taklif qil. Qisqa bo'lsin.`,
  );
}

export async function prediction(groupId: bigint, replyTo?: number) {
  return comicLine(groupId, "prediction", `Guruh a'zolaridan biri yoki butun guruh uchun kulgili, absurd, lekin guruh kontekstiga bog'liq "bashorat" qil. 1-2 gap, astrolog ohangida.`, { replyTo });
}

export async function weeklyReport(groupId: bigint) {
  const since = new Date(Date.now() - 7 * 864e5);
  const top = await prisma.message.groupBy({
    by: ["userId"],
    where: { groupId, createdAt: { gte: since }, fromBot: false, userId: { not: null } },
    _count: { _all: true },
    orderBy: { _count: { userId: "desc" } },
    take: 5,
  });
  const convs = await prisma.conversation.findMany({ where: { groupId, createdAt: { gte: since } }, orderBy: { createdAt: "desc" }, take: 6 });
  const stats = top.map((t) => `ID ${t.userId}: ${t._count._all} xabar`).join("; ");
  await comicLine(
    groupId,
    "weekly_report",
    `Haftalik komedik hisobot yoz (sport sharhlovchisi yoki yangiliklar boshlovchisi ohangida). Statistika: ${stats || "deyarli hech kim yozmadi"}. Hafta mavzulari: ${convs.map((c) => c.topic).join(", ") || "noma'lum"}. "Haftaning eng ko'p gapirgani", "haftaning eng jim odami" kabi nominatsiyalar ber, {{u:ID}} bilan belgila. 5-7 qisqa qator.`,
    { maxTokens: 700 },
  );
}
