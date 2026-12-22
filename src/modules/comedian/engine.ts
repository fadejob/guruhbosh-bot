/**
 * Comedian engine: decides whether/how to react and produces the text.
 * One structured Mistral call returns {action, text, meme_idea}.
 */
import { prisma, logger } from "../../lib/infra";
import { IDEA_FIRST, leaksExample, personaMessages } from "../ai/persona";
import { aiBanter, aiStructured, ComedianDecision, Polished, SenseCheck, ShortText } from "../ai/schemas";
import { aiAvailable } from "../ai/mistral";
import { buildContext, contextPrompt, realPeopleText, type GroupContext } from "../context/memory";
import { renderMentions, normalizeAiMentions, escapeHtml, displayName, membersForPrompt } from "../mentions/mentions";
import { isOutputSafe, isRepeat, textHash, maskProfanity, humanize } from "../moderation/moderation";
import { getSettings } from "../admin/settings";
import { emotionHint } from "../emotion/emotion";
import { botInfo, sendHtml, sendVoice, typing, tg } from "../telegram/api";

import { sendVideoFor } from "../videos/videos";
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
export async function deliver(groupId: bigint, ctx: Pick<GroupContext, "members" | "recentJokes">, aiText: string, kind: string, replyTo?: number, meta?: Parameters<typeof logInteraction>[2]) {
  const normalized = maskProfanity(normalizeAiMentions(humanize(aiText, ctx.recentJokes), ctx.members));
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
  const author = trigger.user ? displayName(trigger.user) : "kimdir";

  const replied = trigger.replyToTgId
    ? await prisma.message.findUnique({ where: { groupId_tgMessageId: { groupId, tgMessageId: trigger.replyToTgId } }, include: { user: true } })
    : null;
  const repliedLine = replied?.text ? `(${replied.fromBot ? "sening" : (replied.user ? displayName(replied.user) : "kimdir") + "ning"} "${replied.text.slice(0, 300)}" degan gapiga javoban)\n` : "";
  const spoken = (trigger.text ?? "").replace(new RegExp(`@${(await botInfo()).username}`, "gi"), "").trim();
  const extras = [
    settings.memesEnabled ? `"action":"meme" va "meme_idea" (vaziyat rasmda chindan juda kulgili bo'lsa, 10 tadan 1 marta)` : "",
    `"action":"video" va "video_topic" (gapning o'zi kulgili video so'rab tursa, juda kam)`,
  ].filter(Boolean);
  const clipList = ctx.clips.length
    ? `\nGuruhda ishlatiladigan ovozli memlar (@ovozqanibot). Vaziyatga AYNAN mos kelsa, matn o'rniga action "voice" va clip_id tanlashing mumkin (kamdan-kam, matndan ko'ra kuchliroq bo'lsagina):\n${ctx.clips.map((c) => `#${c.id}: "${(c.transcript ?? "").slice(0, 120)}"`).join("\n")}`
    : "";

  try {
    const ask = (feedback = "") => aiBanter(
      ComedianDecision,
      personaMessages(
        contextPrompt(ctx),
        `${repliedLine}${author}: ${spoken || trigger.text}\n\n[${IDEA_FIRST} ${emotionHint(spoken)}${clipList}${feedback}
JSON: {"idea":"","text":"","action":"text"}. Kamdan-kam hollarda: ${extras.join("; ")}.]`,
      ),
      { temperature: 0.7, maxTokens: 400, timeoutMs: 25_000 },
    );
    const real = `${realPeopleText(ctx)} ${author} ${repliedLine} ${spoken}`;
    let { data, meta } = await ask();
    // read the answer once more before sending; when the reader is unavailable the answer goes out as it is
    const read = async (text: string) =>
      leaksExample(text, real)
        ? { ok: false, why: "namunadagi odam yoki voqea ishlatilgan" }
        : makesSense(ctx, `Answer this message of ${author}: ${repliedLine}"${spoken}". If it asks for a fact, the line must contain the right answer.`, text).catch(() => ({ ok: true, why: "" }));
    if (data.text) {
      const [r, clean] = await Promise.all([read(data.text), polish(data.text, data.idea, spoken)]);
      if (r.ok) data.text = clean;
      else {
        ({ data, meta } = await ask(`\nOldingi urinishing yaramadi: "${data.text.slice(0, 160)}" (${r.why}). Sodda, mantiqli va aynan shu gapga javob bo'ladigan boshqa gap yoz.`));
        if (data.text) data.text = await polish(data.text, data.idea, spoken);
      }
    }
    if (leaksExample(data.text, real)) data.text = direct ? "qo'y endi, bunga gap topolmay qoldim 😅" : "";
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
    if (data.action === "video" && data.video_topic) {
      if (await sendVideoFor(groupId, data.video_topic, tgMessageId)) return logInteraction(groupId, "video", meta, null);
    }
    if (data.action === "video") data.action = "text"; // no fitting clip → answer in words
    if (data.action === "text" && !data.text) data.text = "qo'y endi, bunga gap topolmay qoldim 😅";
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

/** Independent reading of a finished line: understandable, logical, and nothing in it invented. */
async function readLine(ctx: GroupContext, task: string, text: string) {
  const talk = ctx.msgs.filter((m) => !m.fromBot).slice(-12).map((m) => `${m.user ? displayName(m.user) : "?"}: ${(m.text ?? "").slice(0, 160)}`).join("\n");
  const { data } = await aiStructured(
    SenseCheck,
    [
      {
        role: "user",
        content: `A bot in an Uzbek friends' group chat wants to post the line below. Judge only whether it makes sense; being plain or unfunny is fine.
Members:\n${membersForPrompt(ctx.members)}
Known facts:\n${ctx.memories.join("\n") || "(none)"}
What people wrote last:\n${talk || "(nobody wrote)"}
The bot's task: ${task.slice(0, 900)}

The line ({{u:ID}} = that member is tagged): "${text}"

"meaning": say in English what the line literally means and, if it is a joke, what the joke is.
"score":
8-10 = a normal person gets it at first reading. General remarks, questions, teasing, irony and obvious exaggeration need no source in the chat.
4-6 = you have to guess what is meant, an odd phrase, or two parts that have nothing to do with each other; also a question that does not fit what that person said.
0-3 = nonsense; states the opposite of how ordinary things work; claims something about a person that is not above, or that another person said or did; or names somebody who is not a member.
Return JSON: {"meaning":"","score":0}`,
      },
    ],
    { temperature: 0, maxTokens: 400 },
  );
  return { ok: data.score >= SENSE_MIN, why: data.meaning };
}

/** A language repair may not turn into another message: same people tagged, similar length (pure). */
export function sameLine(before: string, after: string): boolean {
  const tags = (s: string) => (s.match(/\{\{u:-?\d+\}\}/g) ?? []).sort().join();
  return after.trim().length > 0 && tags(before) === tags(after) && after.length < before.length * 1.6 + 20 && after.length > before.length * 0.5;
}

/** Proofread a finished line against what it was meant to say; the model's Uzbek has made-up words now and then. Never fails: the draft is the fallback. */
async function polish(text: string, idea: string | null | undefined, said: string): Promise<string> {
  const { data } = await aiBanter(
    Polished,
    [
      {
        role: "user",
        content: `You are a strict Uzbek proofreader from Tashkent. A friend writes in a group chat${said ? ` as an answer to "${said.slice(0, 300)}"` : ""}.
${idea ? `What they want to say: ${idea}\n` : ""}Draft: "${text}"
"errors": the words in the draft (at most 5, no comments) that are not real Uzbek words, have a wrong person or tense ending, or do not fit the wanted meaning.
"text": the final message: natural, grammatical spoken Uzbek (Latin, small letters, "sen" and never "siz" to one person), as short as the draft, same wit. Keep every {{u:ID}} tag as it is. Use only common words you are sure about. If the draft has no errors, repeat it exactly.
Return JSON: {"errors":"","text":""}`,
      },
    ],
    { temperature: 0, maxTokens: 500, timeoutMs: 12_000 },
  ).catch(() => ({ data: { text: "" } }));
  return sameLine(text, data.text) ? data.text.trim() : text;
}

/** `strict` (nobody asked for the line): two separate readings must both understand it, otherwise silence is better. */
export async function makesSense(ctx: GroupContext, task: string, text: string, strict = false) {
  const reads = await Promise.all(Array.from({ length: strict ? 2 : 1 }, () => readLine(ctx, task, text)));
  return reads.find((r) => !r.ok) ?? reads[0];
}

const LINE_TRIES = 3;
const SENSE_MIN = 7;

/**
 * One comic line for welcome / roast / report / prediction and the bot's own messages.
 * Every line is read a second time before it is posted; false = nothing good enough was written.
 */
export async function comicLine(groupId: bigint, kind: string, task: string, opts: { replyTo?: number; maxTokens?: number; idea?: string } = {}) {
  const ctx = await buildContext(groupId);
  if (!aiAvailable()) return false;
  const unasked = kind.startsWith("auto_");
  const strict = unasked || kind === "roast"; // a roast has a ready joke to fall back on
  const real = `${realPeopleText(ctx)} ${task}`;
  let feedback = "";
  for (let i = 0; i < LINE_TRIES; i++) {
    const { data, meta } = await aiBanter(
      ShortText,
      personaMessages(contextPrompt(ctx), `[${task}\n${opts.idea ?? IDEA_FIRST}${feedback}\nJSON: {"idea":"","text":""}]`),
      { temperature: 0.7, maxTokens: opts.maxTokens ?? 400 },
    );
    // when the check itself is unavailable, a requested line still goes out; an unasked one is not worth the risk
    const check = leaksExample(data.text, real, { wording: true })
      ? { ok: false, why: "namunadagi odam yoki voqea ishlatilgan" }
      : await makesSense(ctx, task, data.text, strict).catch(() => ({ ok: !unasked, why: "tekshirib bo'lmadi" }));
    if (check.ok) return deliver(groupId, ctx, await polish(data.text, data.idea, ""), kind, opts.replyTo, meta);
    await logInteraction(groupId, kind, meta, data.text, `no sense: ${check.why}`);
    feedback = `\nOldingi urinishing yaramadi: "${data.text.slice(0, 160)}" (${check.why}). Butunlay boshqa, sodda va mantiqli gap yoz.`;
  }
  return false;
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
