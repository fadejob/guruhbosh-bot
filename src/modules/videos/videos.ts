/** Sending channel clips: algorithmic search → one AI call for the caption → learn from reactions. */
import { prisma, logger } from "../../lib/infra";
import { personaMessages } from "../ai/persona";
import { aiBanter, VideoPick } from "../ai/schemas";
import { bestLine } from "../comedian/engine";
import { buildContext, oneThing, realPeopleText, type GroupContext } from "../context/memory";
import { membersForPrompt, normalizeAiMentions, renderMentions } from "../mentions/mentions";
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

async function captionFor(ctx: GroupContext, thing: string, clips: ChannelVideo[], query: string) {
  const { data } = await aiBanter(
    VideoPick,
    personaMessages(
      `Guruh a'zolari:\n${membersForPrompt(ctx.members)}${thing ? `\n\nGuruhdan bitta narsa (videoga mos kelsagina ishlat, mos kelmasa tilga olma):\n${thing}` : ""}`,
      `Guruhda senga yozishdi: "${query.slice(0, 300)}"\nQidiruv shu videolarni topdi (izohi bo'yicha):\n${clips.map((v, i) => `${i + 1}. ${v.text.slice(0, 160)}`).join("\n")}
Eng mosini tanla; to'liq mosi bo'lmasa ham eng yaqinini tanla (index null faqat hammasi uyatli yoki haqoratli bo'lsa) va ostiga bitta qisqa gap yoz. U videodagi vaziyatni shu bitta narsaga o'xshatsin; u mos kelmasa, hammaga tanish hayotiy holatga (masalan: "dushanba ertalab hamma shunaqa"). Yo'q odam va voqeani to'qima, izohda aytilmagan narsani videoda bor deb yozma. "Mana video", "kulgili video" kabi quruq gap yozma, asl izohni ko'chirma.
JSON qaytar: {"index":1,"idea":"the caption idea in plain English, max 12 words","text":"o'sha gap jonli o'zbekchada"}`,
    ),
    { temperature: 0.3, maxTokens: 250 },
  );
  return data;
}

/**
 * Find and send one clip. `query` = what somebody asked for; when it names no topic, the group's taste decides.
 * Returns false when nothing suitable was found or sent.
 */
export async function sendVideoFor(groupId: bigint, query: string, replyTo?: number): Promise<boolean> {
  const [ctx, history] = await Promise.all([
    buildContext(groupId),
    prisma.sentVideo.findMany({ where: { groupId }, orderBy: { createdAt: "desc" }, take: 500, select: { channel: true, postId: true, topics: true, score: true } }),
  ]);
  await typing(groupId, "upload_video");
  // first what was asked for; when the channels have nothing on it, something this group likes: a request never ends with empty hands
  const sent = new Set(history.map(videoKey));
  const asked = detectTopics(query);
  const taste = topicById.get(pickTopic(history.slice(0, 120)))!;
  const tries = [{ topics: asked, words: queryWords(query, asked) }, ...[taste, topicById.get("prikol")!, topicById.get("dost")!].map((t) => ({ topics: [t], words: queryWords("", [t]) }))].filter((t) => t.words.length);
  let topics = asked;
  let clips: ChannelVideo[] = [];
  for (const t of tries) {
    clips = await searchVideos(t.words, sent);
    topics = t.topics;
    if (clips.length) break;
  }
  if (!clips.length) return false;

  let order = clips;
  let caption = "";
  try {
    const thing = oneThing(ctx);
    const pick = await captionFor(ctx, thing, clips, query);
    // the model sometimes refuses a perfectly fitting clip: one about the very topic somebody asked for still goes out
    const about = new Set(topics.map((t) => t.id));
    const chosen = clips[(pick.index ?? 0) - 1] as ChannelVideo | undefined;
    const clip = chosen ?? clips.find((v) => detectTopics(v.text).some((t) => about.has(t.id)));
    if (!clip) return false;
    order = [clip, ...clips.filter((v) => v !== clip)];
    const told = clip.text;
    // the AI never sees the clip itself: when the channel does not say what happens in it, its own words stay
    if (chosen && pick.text && tellsWhat(told)) {
      const { text } = await bestLine({ ...ctx, memories: thing ? [thing] : [] }, `videoning ostiga yozuv. Videoning asl izohi: "${told.slice(0, 200)}". "Shu", "bu" so'zlari videodagi holatni bildiradi`, [pick.text], { real: `${realPeopleText(ctx)} ${told}`, wording: true });
      if (text) caption = maskProfanity(normalizeAiMentions(text, ctx.members));
    }
  } catch (e) {
    logger.warn({ e: (e as Error).message }, "video caption AI failed");
  }
  // the caption belongs to the chosen clip; if that one cannot be sent, the next goes out with its own caption
  for (const [i, v] of order.slice(0, 3).entries()) {
    const text = i === 0 && caption && isOutputSafe(caption) ? caption : v.text;
    try {
      const m = await sendChannelVideo(groupId, `https://t.me/${videoKey(v)}`, renderMentions(text, ctx.members).html, text, replyTo);
      await prisma.sentVideo.create({
        data: { groupId, channel: v.channel, postId: v.postId, tgMessageId: m.message_id, topics: [...new Set([...topics, ...detectTopics(v.text)].map((t) => t.id))].slice(0, 4) },
      });
      return true;
    } catch (e) {
      logger.warn({ e: (e as Error).message, video: videoKey(v) }, "video send failed, trying the next one");
    }
  }
  return false;
}
