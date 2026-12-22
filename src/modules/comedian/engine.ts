/**
 * Comedian engine: decides whether/how to react and produces the text.
 * One structured Mistral call returns {action, text, meme_idea}.
 */
import { prisma, logger } from "../../lib/infra";
import { IDEA_FIRST, leaksExample, personaMessages } from "../ai/persona";
import { aiBanter, aiStructured, ComedianDecision, LineOptions, LineScores } from "../ai/schemas";
import { aiAvailable, useGroq } from "../ai/mistral";
import { env } from "../../lib/env";
import { buildContext, contextPrompt, realPeopleText, type GroupContext } from "../context/memory";
import { renderMentions, normalizeAiMentions, escapeHtml, displayName, membersForPrompt } from "../mentions/mentions";
import { isOutputSafe, isRepeat, textHash, maskProfanity, humanize } from "../moderation/moderation";
import { getSettings } from "../admin/settings";
import { HINTS, SAFE_LINES, situation } from "../emotion/emotion";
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

const OPTIONS_JSON = `JSON, exactly three options: {"options":[{"idea":"","text":""},{"idea":"","text":""},{"idea":"","text":""}]`;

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

  const kind = situation(spoken, !!replied?.fromBot);
  const plain = async () => {
    const lines = SAFE_LINES[kind];
    const line = lines.find((l) => !ctx.recentJokes.includes(l)) ?? lines[Math.floor(Math.random() * lines.length)];
    await sendHtml(groupId, escapeHtml(line), { replyTo: tgMessageId });
    await logInteraction(groupId, "reply_plain", null, line);
  };

  try {
    const ask = (feedback: string) => aiBanter(
      ComedianDecision,
      personaMessages(
        contextPrompt(ctx),
        `${repliedLine}${author}: ${spoken || trigger.text}\n\n[${IDEA_FIRST} ${HINTS[kind]}${clipList}${feedback}
${OPTIONS_JSON},"action":"text"}. Kamdan-kam hollarda: ${extras.join("; ")}.]`,
      ),
      { temperature: feedback ? 0.6 : 0.3, maxTokens: 500, timeoutMs: 25_000 },
    );
    const real = `${realPeopleText(ctx)} ${author} ${repliedLine} ${spoken}`;
    const task = `Answer this message of ${author}: ${repliedLine}"${spoken}". ${kind === "question" ? "If it asks for a fact, the line must contain the right answer. " : ""}${kind === "complaint" ? "They did not understand the bot's earlier line, so the answer must admit that and must not continue that story. " : ""}${kind === "sad" ? "That person is down: only warm, sincere support is right, any teasing scores 0." : "Disagreeing, teasing and talking back are wanted."}`;
    let good: Awaited<ReturnType<typeof ask>> | null = null;
    let feedback = "";
    for (let i = 0; i < LINE_TRIES && !good; i++) {
      const { data, meta } = await ask(feedback);
      const drafts = [...data.options.map((x) => x.text), data.text].filter(Boolean);
      if (!drafts.length) {
        if (direct && ["none", "text"].includes(data.action)) continue; // an empty answer is no answer
        good = { data, meta };
        break;
      }
      const { text, why } = await bestLine(ctx, task, drafts, { real });
      if (text) good = { data: { ...data, text }, meta };
      else {
        await logInteraction(groupId, "reply", meta, null, `no sense: ${why}`);
        feedback = retryNote(why);
      }
    }
    if (!good) return direct ? await plain() : undefined; // a plain honest line is better than a senseless one
    const { data, meta } = good;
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
    if (data.action === "text" && !data.text) return direct ? await plain() : undefined;
    if (data.action === "meme" && settings.memesEnabled && data.meme_idea) {
      if (data.text) await deliver(groupId, ctx, data.text, direct ? "reply" : "proactive", direct ? tgMessageId : undefined, meta);
      await enqueueAi({ type: "meme", groupId: groupId.toString(), idea: data.meme_idea, replyTo: tgMessageId });
      return;
    }
    const sent = await deliver(groupId, ctx, data.text, direct ? "reply" : "proactive", direct || Math.random() < 0.5 ? tgMessageId : undefined, meta);
    if (!sent && direct) await plain();
  } catch (e) {
    await logInteraction(groupId, direct ? "reply" : "proactive", null, null, (e as Error).message);
    // answered with a fallback (or intentionally silent) → do not rethrow, a queue retry would double-post
    if (direct) await plain().catch(() => undefined);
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

/** Independent reading of finished lines: understandable, logical, and nothing in them invented. */
async function scoreLines(ctx: GroupContext, task: string, lines: string[], model?: string) {
  const talk = ctx.msgs.filter((m) => !m.fromBot).slice(-12).map((m) => `${m.user ? displayName(m.user) : "?"}: ${(m.text ?? "").slice(0, 160)}`).join("\n");
  const { data } = await aiStructured(
    LineScores,
    [
      {
        role: "user",
        content: `A bot in an Uzbek friends' group chat wants to post ONE of the lines below. Score each like a strict reader with no goodwill: never repair a line in your head. Plain, unfunny, disagreeing or cheeky lines are fine; lines that are unclear are not. This is casual spoken Uzbek: small letters, dropped pronouns and short forms are normal and no mistake.
Members:\n${membersForPrompt(ctx.members)}
Known facts:\n${ctx.memories.join("\n") || "(none)"}
What people wrote last:\n${talk || "(nobody wrote)"}
The bot's task: ${task.slice(0, 900)}

The lines ({{u:ID}} = that member is tagged):
${lines.map((l, i) => `${i + 1}. "${l}"`).join("\n")}

For every line, in the same order:
"gap": in a few English words, what a reader has to guess to make it logical: a missing step, a word that is not real Uzbek or is used wrongly, an ending that does not follow from the beginning, a quote or deed pinned on the wrong person. "nothing" when it is complete as written.
"score":
8-10 = a normal person gets it at first reading and it fits the task. General remarks, questions, teasing, irony and obvious exaggeration need no source in the chat.
4-6 = there is a gap, an odd phrase, two parts that have nothing to do with each other, several unrelated questions, a story without an ending, or it does not fit what that person said.
0-3 = nonsense; states the opposite of how ordinary things work; claims something about a person that is not above, or that another person said or did; names somebody who is not a member; or mocks somebody who is sad, ill or exhausted.
Return JSON: {"lines":[{"gap":"","score":0}]} with exactly ${lines.length} items.`,
      },
    ],
    { temperature: 0, maxTokens: 500, model },
  );
  if (data.lines.length !== lines.length) throw new Error("scores do not match the lines");
  return data.lines;
}

const LINE_TRIES = 2; // the first try is written calmly (cleanest Uzbek), the second looks further
type Read = { gap: string; score: number };
/** The line both readers understood best; null = none is good enough. `strict`: nobody asked, so silence is fine too (pure). */
export function pickLine(reads: Read[][], strict = false): number | null {
  const lowest = (i: number) => Math.min(...reads.map((r) => r[i].score));
  const mean = (i: number) => reads.reduce((s, r) => s + r[i].score, 0) / reads.length;
  const good = (reads[0] ?? []).map((_, i) => i).filter((i) => lowest(i) >= (strict ? 7 : 6) && mean(i) >= (strict ? 8 : 7));
  return good.sort((a, b) => mean(b) - mean(a) || lowest(b) - lowest(a))[0] ?? null;
}

/**
 * The only way from drafts to the group: two different models read exactly the texts that could be posted, the clearest one wins.
 * When neither reader can be reached nothing is good enough.
 */
export async function bestLine(ctx: GroupContext, task: string, drafts: string[], o: { real: string; wording?: boolean; strict?: boolean; fits?: (text: string) => boolean }): Promise<{ text: string | null; why: string }> {
  const lines = [...new Set(drafts.map((d) => humanize(d, ctx.recentJokes)))].filter((l) => l && !leaksExample(l, o.real, { wording: o.wording }) && (o.fits?.(l) ?? true));
  if (!lines.length) return { text: null, why: `yaroqli variant yo'q: ${drafts.join(" / ")}` };
  const readers = [undefined, ...(useGroq() ? [env().GROQ_SPARE_MODEL] : [])];
  const reads = (await Promise.allSettled(readers.map((m) => scoreLines(ctx, task, lines, m)))).flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  const best = pickLine(reads, o.strict);
  const why = lines.map((l, i) => `"${l.slice(0, 100)}" ${reads.map((r) => r[i].score).join("+") || "tekshirilmadi"} ${reads.find((r) => r[i].score < 7)?.[i].gap.slice(0, 80) ?? ""}`).join(" | ");
  return { text: best === null ? null : lines[best], why };
}
/** Calling somebody into the chat = exactly one question (pure). */
export const asksOnce = (text: string): boolean => (text.match(/\?+/g) ?? []).length === 1;
const retryNote = (why: string) => `\nOldingi variantlaring yaramadi: ${why.slice(0, 500)}. Butunlay boshqa, soddaroq, oxirigacha tugallangan gaplar yoz.`;

/**
 * One comic line for welcome / roast / report / prediction and the bot's own messages.
 * Every line is read a second time before it is posted; false = nothing good enough was written.
 */
export async function comicLine(groupId: bigint, kind: string, task: string, opts: { replyTo?: number; maxTokens?: number; idea?: string } = {}) {
  const ctx = await buildContext(groupId);
  if (!aiAvailable()) return false;
  const real = `${realPeopleText(ctx)} ${task}`;
  let feedback = "";
  for (let i = 0; i < LINE_TRIES; i++) {
    const { data, meta } = await aiBanter(
      LineOptions,
      personaMessages(contextPrompt(ctx), `[${task}\n${opts.idea ?? IDEA_FIRST}${feedback}\n${OPTIONS_JSON}}]`),
      { temperature: feedback ? 0.6 : 0.3, maxTokens: opts.maxTokens ?? 500 },
    );
    const { text, why } = await bestLine(ctx, task, data.options.map((x) => x.text), { real, wording: true, strict: kind.startsWith("auto_"), fits: kind === "auto_call" ? asksOnce : undefined });
    if (text) return deliver(groupId, ctx, text, kind, opts.replyTo, meta);
    await logInteraction(groupId, kind, meta, null, `no sense: ${why}`);
    feedback = retryNote(why);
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
