/** Sending channel clips: algorithmic search → one AI call for the caption → learn from reactions. */
import { prisma, logger } from "../../lib/infra";
import { personaMessages } from "../ai/persona";
import { aiBanter, VideoPick } from "../ai/schemas";
import { bestLine } from "../comedian/engine";
import { buildContext, contextPrompt, realPeopleText, type GroupContext } from "../context/memory";
import { normalizeAiMentions, renderMentions } from "../mentions/mentions";
import { isOutputSafe, maskProfanity } from "../moderation/moderation";
import { sendChannelVideo, typing } from "../telegram/api";
import { queryWords, searchVideos, tellsWhat, videoKey, type ChannelVideo } from "./search";
import { TOPICS, detectTopics, topicById } from "./topics";

/**
 * Which topic to try next when nobody asked for one (pure, unit-tested).
 * 70%: a liked topic or, to go deeper, one of its related topics. 30%: something new.
 * Disliked topics and the last few topics are left out.
 */
export function pickTopic(history: { topics: string[]; score: number }[], rand: () => number = Math.random): string {
  const score = new Map<string, number>();
  for (const h of history) for (const t of h.topics) score.set(t, (score.get(t) ?? 0) + h.score);
  const recent = new Set(history.slice(0, 3).flatMap((h) => h.topics));
  const liked = [...score].filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([t]) => t);
  const usable = (t: string) => topicById.has(t) && (score.get(t) ?? 0) >= 0 && !recent.has(t);
  const pick = (xs: string[]) => xs[Math.floor(rand() * xs.length)];
  if (liked.length && rand() < 0.7) {
    const base = pick(liked);
    const deeper = [...(topicById.get(base)?.related ?? []), base].filter(usable);
    if (deeper.length) return pick(deeper);
  }
  const fresh = TOPICS.map((t) => t.id).filter(usable);
  return pick(fresh.length ? fresh : TOPICS.map((t) => t.id));
}

async function captionFor(ctx: GroupContext, clips: ChannelVideo[], situation: string) {
  const { data } = await aiBanter(
    VideoPick,
    personaMessages(
      contextPrompt(ctx),
      `${situation}\nQidiruv shu videolarni topdi (izohi bo'yicha):\n${clips.map((v, i) => `${i + 1}. ${v.text.slice(0, 160)}`).join("\n")}
Eng mosini tanla (hech biri mos bo'lmasa yoki uyatli bo'lsa index null) va ostiga bitta qisqa gap yoz. U videodagi vaziyatni guruhda chindan yozilgan gapga yoki a'zolar ro'yxatidagi odamga o'xshatsin; bunday gap bo'lmasa, hammaga tanish hayotiy holatga (masalan: "dushanba ertalab hamma shunaqa"). Yo'q odam va voqeani to'qima, izohda aytilmagan narsani videoda bor deb yozma. "Mana video", "kulgili video" kabi quruq gap yozma, asl izohni ko'chirma.
JSON qaytar: {"index":1,"idea":"the caption idea in plain English, max 12 words","text":"o'sha gap jonli o'zbekchada"}`,
    ),
    { temperature: 0.3, maxTokens: 250 },
  );
  return data;
}

/**
 * Find and send one clip. `query` = what somebody asked for; without it the bot follows the current talk or the group's taste.
 * Returns false when nothing suitable was found or sent.
 */
export async function sendVideoFor(groupId: bigint, query: string | null, replyTo?: number): Promise<boolean> {
  const [ctx, history] = await Promise.all([
    buildContext(groupId),
    prisma.sentVideo.findMany({ where: { groupId }, orderBy: { createdAt: "desc" }, take: 500, select: { channel: true, postId: true, topics: true, score: true } }),
  ]);
  if (query) await typing(groupId, "upload_video");
  const talk = ctx.msgs.filter((m) => !m.fromBot && Date.now() - m.createdAt.getTime() < 30 * 60_000).slice(-4).map((m) => m.text ?? "").join(" ");
  let topics = detectTopics(query ?? talk);
  let words = queryWords(query ?? "", topics);
  const taste = !words.length;
  if (taste) {
    topics = [topicById.get(pickTopic(history.slice(0, 120)))!];
    words = queryWords("", topics);
  }
  const clips = await searchVideos(words, new Set(history.map(videoKey)));
  if (!clips.length) return false;

  let order = clips;
  let caption = "";
  try {
    const pick = await captionFor(ctx, clips, query ? `Guruhda senga yozishdi: "${query.slice(0, 300)}"` : taste ? "Guruhni kuldirish uchun o'zing video tashlamoqchisan." : `Guruhdagi suhbatga mos video tashlamoqchisan. Suhbat: "${talk.slice(0, 300)}"`);
    // the model sometimes refuses a perfectly fitting clip: one about the very topic somebody asked for still goes out
    const asked = new Set(query ? detectTopics(query).map((t) => t.id) : []);
    const chosen = clips[(pick.index ?? 0) - 1] as ChannelVideo | undefined;
    const clip = chosen ?? clips.find((v) => detectTopics(v.text).some((t) => asked.has(t.id)));
    if (!clip) return false;
    order = [clip, ...clips.filter((v) => v !== clip)];
    const about = clip.text;
    // the AI never sees the clip itself: when the channel does not say what happens in it, its own words stay
    if (chosen && pick.text && tellsWhat(about)) {
      const { text } = await bestLine(ctx, `videoning ostiga yozuv. Videoning asl izohi: "${about.slice(0, 200)}". "Shu", "bu" so'zlari videodagi holatni bildiradi`, [pick.text], { real: `${realPeopleText(ctx)} ${about}`, wording: true });
      if (text) caption = maskProfanity(normalizeAiMentions(text, ctx.members));
    }
  } catch (e) {
    logger.warn({ e: (e as Error).message }, "video caption AI failed");
    if (!query) return false; // somebody asked → the clip itself still goes out
  }
  // the caption belongs to the chosen clip; if that one cannot be sent, the next goes out with its own caption
  for (const [i, v] of order.slice(0, 3).entries()) {
    const text = i === 0 && caption && isOutputSafe(caption) ? caption : v.text;
    try {
      const m = await sendChannelVideo(groupId, `https://t.me/${videoKey(v)}`, renderMentions(text, ctx.members).html, text, replyTo);
      await prisma.sentVideo.create({
        data: { groupId, channel: v.channel, postId: v.postId, tgMessageId: m.message_id, topics: [...new Set([...topics, ...detectTopics(v.text)].map((t) => t.id))].slice(0, 4), auto: !query },
      });
      return true;
    } catch (e) {
      logger.warn({ e: (e as Error).message, video: videoKey(v) }, "video send failed, trying the next one");
    }
  }
  return false;
}

export const videosToday = (groupId: bigint) => prisma.sentVideo.count({ where: { groupId, auto: true, createdAt: { gt: new Date(Date.now() - 20 * 3600_000) } } });
