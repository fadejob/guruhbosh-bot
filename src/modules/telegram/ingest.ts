/**
 * Update pipeline: dedupe → persist → identify user/group → update context →
 * route to games → decide whether AI should react → enqueue.
 * Bot's own messages and other bots are never used as AI triggers.
 */
import type { Message as TgMessage, User as TgUser, Chat } from "grammy/types";
import { prisma, logger } from "../../lib/infra";
import { again, kvIncr, rateLimit } from "../../lib/kv";
import { enqueueAi, type AiJob } from "../../queue/queues";
import { awake, mayAnswer } from "../admin/limits";
import { isBlocked } from "../moderation/abuse";
import { getSettings } from "../admin/settings";
import { redact } from "../moderation/moderation";
import { onMessageXp } from "../scoring/xp";
import { gameOnMessage } from "../games/engine";
import { SUMMARIZE_EVERY } from "../context/memory";
import { isVideoRequest } from "../videos/search";
import { againRequest, callsOthers, countsSelf, duelRequest, gameIn, isJokeRequest, namedMember, namedMembers, onlyAsks, planGame, wantsMore } from "../comedian/intents";
import { isJoke, retireJoke, teasable } from "../comedian/jokes";
import { reactMood, treatment } from "../emotion/emotion";
import { addFeedback, textFeedback } from "../emotion/feedback";
import { showResults } from "../rival/results";
import { linkImports } from "../history/history";
import { env } from "../../lib/env";

/** The bot's name in a sentence; "zarda qilma" and "zarda bo'ldi" are ordinary words, not a call. */
export const CALLED = /\b(?:guruhbosh|kuldir|zarda(?:jon|ga|ni|ning|dan|da)?)\b(?!\s+(?:qil|bo.?l))/i;

/** Returns true the first time an update id is seen (Redis fast path + DB unique key). */
export async function firstTimeUpdate(updateId: number, type: string, groupId?: bigint): Promise<boolean> {
  // only the unique violation means "already processed"; any other fault is tried again, or the message would be lost in silence
  return again(() =>
    prisma.botEvent.create({ data: { updateId: BigInt(updateId), type, groupId: groupId ?? null } }).then(
      () => true,
      (e: { code?: string }) => {
        if (e.code === "P2002") return false;
        throw e;
      },
    ),
  );
}

export async function upsertUser(u: TgUser) {
  return prisma.user.upsert({
    where: { id: BigInt(u.id) },
    create: { id: BigInt(u.id), username: u.username ?? null, firstName: u.first_name, lastName: u.last_name ?? null, isBot: u.is_bot },
    update: { username: u.username ?? null, firstName: u.first_name, lastName: u.last_name ?? null },
  });
}

export async function upsertGroup(chat: Chat) {
  const title = "title" in chat && chat.title ? chat.title : "guruh";
  const g = await prisma.group.upsert({
    where: { id: BigInt(chat.id) },
    create: { id: BigInt(chat.id), title },
    update: { title, isActive: true },
  });
  await getSettings(g.id);
  const linkedNow = await linkImports(g.id, title).catch(() => 0);
  if (linkedNow) await enqueueAi({ type: "import_digest", groupId: g.id.toString() }, { jobId: `digest-${g.id}-${Date.now()}` });
  return g;
}

export async function upsertMember(groupId: bigint, userId: bigint, status = "member") {
  return prisma.groupMember.upsert({
    where: { groupId_userId: { groupId, userId } },
    create: { groupId, userId, status },
    update: { lastSeenAt: new Date(), ...(status !== "member" ? { status } : {}), messageCount: { increment: 1 } },
  });
}

export function messageKind(m: TgMessage): string {
  if (m.text) return "text";
  if (m.photo) return "photo";
  if (m.sticker) return "sticker";
  if (m.voice || m.audio) return "voice";
  if (m.video || m.video_note || m.animation) return "video";
  if (m.document) return "document";
  return "service";
}

export function messageText(m: TgMessage): string {
  if (m.text) return m.text;
  if (m.sticker) return `[stiker ${m.sticker.emoji ?? ""}]`;
  if (m.caption) return m.caption;
  if (m.photo) return "[rasm]";
  if (m.voice) return "[ovozli xabar]";
  if (m.video_note) return "[dumaloq video]";
  if (m.video) return "[video]";
  if (m.animation) return "[gif]";
  if (m.document) return `[fayl ${m.document.file_name ?? ""}]`;
  return "";
}

export interface IngestResult {
  stored: boolean;
  mentionedBot: boolean;
  replyToBot: boolean;
  consumedByGame: boolean;
}

/** Handle a normal group message (not a command). */
export function voiceBots(): string[] {
  return env()
    .VOICE_BOTS.split(",")
    .map((s) => s.trim().toLowerCase().replace(/^@/, ""))
    .filter(Boolean);
}

/** Voice clip sent through a voice-clip bot (inline "via @ovozqanibot" or posted by it). */
export function voiceClipSource(m: TgMessage, botId: number): string | null {
  if (!m.voice && !m.audio) return null;
  const via = m.via_bot?.username?.toLowerCase() ?? (m.from?.is_bot && m.from.id !== botId ? m.from.username?.toLowerCase() : undefined);
  return via && voiceBots().includes(via) ? via : null;
}

export async function recordVoiceClip(groupId: bigint, m: TgMessage, via: string) {
  const f = m.voice ?? m.audio!;
  return prisma.voiceClip.upsert({
    where: { groupId_fileUniqueId: { groupId, fileUniqueId: f.file_unique_id } },
    create: { groupId, fileUniqueId: f.file_unique_id, fileId: f.file_id, viaBot: via, duration: f.duration ?? 0 },
    update: { uses: { increment: 1 }, fileId: f.file_id, lastUsedAt: new Date() },
  });
}

export async function ingestGroupMessage(m: TgMessage, bot: { id: number; username: string }): Promise<IngestResult> {
  const res: IngestResult = { stored: false, mentionedBot: false, replyToBot: false, consumedByGame: false };
  const clipVia = voiceClipSource(m, bot.id);
  if (clipVia && m.from?.is_bot) {
    // the voice bot posted itself: learn the clip, never trigger AI (no bot↔bot loops)
    const groupId = BigInt(m.chat.id);
    await upsertGroup(m.chat);
    const clip = await recordVoiceClip(groupId, m, clipVia);
    await enqueueAi({ type: "reply", groupId: groupId.toString(), tgMessageId: m.message_id, reason: "clip_only", media: { kind: "voice", fileId: clip.fileId, clipId: clip.id.toString() } }, { jobId: `clip-${groupId}-${m.message_id}` });
    return res;
  }
  if (!m.from || m.from.is_bot) return res; // ignore bots (incl. ourselves) → no loops
  const groupId = BigInt(m.chat.id);
  const group = await upsertGroup(m.chat);
  const user = await upsertUser(m.from);
  const member = await upsertMember(groupId, user.id);
  const clip = clipVia ? await recordVoiceClip(groupId, m, clipVia) : null;
  const text = clip ? `[ovozli mem @${clipVia}]${clip.transcript ? ` "${clip.transcript}"` : ""}` : redact(messageText(m));
  const kind = messageKind(m);

  await prisma.message
    .create({
      data: { groupId, tgMessageId: m.message_id, userId: user.id, kind, text, replyToTgId: m.reply_to_message?.message_id ?? null },
    })
    .catch(() => undefined); // unique (groupId,tgMessageId) → duplicate
  res.stored = true;
  await prisma.group.update({ where: { id: group.id }, data: { lastMessageAt: new Date() } });

  await onMessageXp(groupId, user.id, m.text ?? null).catch(() => null);

  // periodic summarisation into long-term memory
  const cnt = await kvIncr(`msgcount:${groupId}`);
  if (cnt % SUMMARIZE_EVERY === 0) await enqueueAi({ type: "summarize", groupId: groupId.toString() }, { jobId: `sum-${groupId}-${cnt}` });

  // blocked for swearing (see handleReply): the message is still remembered, but nothing else happens
  if (await isBlocked(user.id)) return res;

  const lower = (m.text ?? m.caption ?? "").toLowerCase();
  res.mentionedBot =
    lower.includes(`@${bot.username.toLowerCase()}`) ||
    CALLED.test(lower) ||
    !!m.entities?.some((e) => e.type === "text_mention" && e.user?.id === bot.id);
  res.replyToBot = m.reply_to_message?.from?.id === bot.id;
  if (res.replyToBot && m.reply_to_message) {
    const liked = textFeedback(m.text ?? "");
    await addFeedback(groupId, m.reply_to_message.message_id, liked);
    if (liked < 0) await retireJoke(groupId, m.reply_to_message.message_id);
  }

  // games first
  if (m.text && !res.mentionedBot) {
    res.consumedByGame = await gameOnMessage(groupId, {
      tgMessageId: m.message_id,
      userId: user.id,
      firstName: user.firstName,
      text: m.text,
      replyToTgId: m.reply_to_message?.message_id,
    }).catch((e) => {
      logger.warn({ e: (e as Error).message }, "game onMessage failed");
      return false;
    });
    if (res.consumedByGame) return res;
  }

  // muted by admin → still stored, never triggers the bot
  if (member.mutedUntil && member.mutedUntil > new Date()) return res;

  const direct = res.mentionedBot || res.replyToBot;
  if (direct) {
    if (!(await mayAnswer(groupId, user.id, m.message_id))) return res;
    await reactMood(groupId, treatment(text));
    const plain = text.replace(new RegExp(`@${bot.username}`, "gi"), " ");
    if (await resultsAsked(groupId, user.id, m, plain, true)) return res;
    const more = res.replyToBot && wantsMore(plain) ? await kindOf(groupId, m.reply_to_message!.message_id) : null; // "yana bitta"
    if (more === "video" || isVideoRequest(plain)) {
      await videoAsked(groupId, m, plain);
      return res;
    }
    if (await jokeAsked(groupId, m, plain, more === "joke")) return res;
    if (await gameAsked(groupId, user.id, m, plain, true)) return res;
    await enqueueAi(
      { type: "reply", groupId: groupId.toString(), tgMessageId: m.message_id, reason: res.mentionedBot ? "mention" : "reply_to_bot" },
      { jobId: `reply-${groupId}-${m.message_id}`, priority: 1 },
    );
    return res;
  }

  // not said to the bot, but clearly meant for it: "latifa ayt", or people calling each other to one of its games
  if (m.text && text.length < 120) {
    const toPerson = m.reply_to_message?.from && !m.reply_to_message.from.is_bot;
    const joke = !toPerson && onlyAsks(text) && isJokeRequest(text);
    const video = !toPerson && !joke && onlyAsks(text) && isVideoRequest(text);
    if (joke || video) {
      if (await mayAnswer(groupId, user.id, m.message_id)) await (joke ? jokeAsked(groupId, m, text) : videoAsked(groupId, m, text));
      return res;
    }
    if (await resultsAsked(groupId, user.id, m, text, false)) return res;
    if (await gameAsked(groupId, user.id, m, text, false)) return res;
  }

  // media handling (voice → transcription, photo → description) is done in the worker
  const voiceId = m.voice?.file_id ?? m.audio?.file_id;
  const photoId = m.photo ? [...m.photo].sort((a, b) => b.width - a.width).find((p) => p.width <= 1280)?.file_id ?? m.photo[0].file_id : undefined;
  if ((voiceId && (m.voice?.duration ?? 0) <= 300) || photoId) {
    await enqueueAi(
      {
        type: "reply",
        groupId: groupId.toString(),
        tgMessageId: m.message_id,
        reason: "media",
        media: voiceId
          ? { kind: "voice", fileId: voiceId, ...(clip ? { clipId: clip.id.toString() } : {}) }
          : { kind: "photo", fileId: photoId!, caption: m.caption },
      },
      { jobId: `media-${groupId}-${m.message_id}` },
    );
    return res;
  }

  return res; // unaddressed chat is only remembered; spontaneous messages come from the scheduler
}


const videoAsked = (groupId: bigint, m: TgMessage, text: string) =>
  enqueueAi({ type: "video", groupId: groupId.toString(), query: text, replyTo: m.message_id }, { jobId: `video-${groupId}-${m.message_id}` });

/** What the bot's message was, for "yana bitta" under it. */
async function kindOf(groupId: bigint, tgMessageId: number): Promise<"joke" | "video" | null> {
  if (await isJoke(groupId, tgMessageId)) return "joke";
  return (await prisma.sentVideo.findFirst({ where: { groupId, tgMessageId }, select: { id: true } })) ? "video" : null;
}

/** "@bot latifa ayt": hand the request to its own job; false = an ordinary message. */
async function jokeAsked(groupId: bigint, m: TgMessage, text: string, sure = false): Promise<boolean> {
  if (!sure && !isJokeRequest(text)) return false;
  const tagged = m.entities?.flatMap((e) => (e.type === "text_mention" && !e.user.is_bot ? [e.user.id] : []))[0];
  const from = m.reply_to_message?.from;
  const replied = from && !from.is_bot ? BigInt(from.id) : undefined;
  const heroId = tagged ? BigInt(tagged) : (namedMember(text, await teasable(groupId))?.id ?? replied);
  await enqueueAi({ type: "joke", groupId: groupId.toString(), replyTo: m.message_id, request: text.trim(), heroId: heroId?.toString() }, { jobId: `joke-${groupId}-${m.message_id}` });
  return true;
}

const TEAM = new Set(["uno", "trail", "mafia", "detective", "escape"]);
const TOPIC_MS = 2 * 3_600_000;
/** The game people are on right now: under whose message they write, what was said last, or what was played last. `pair` = who played it against each other. */
async function talkedGame(groupId: bigint, askedBy: bigint, m: TgMessage): Promise<{ game: string; pair: bigint[]; here: boolean } | null> {
  const over = m.reply_to_message;
  const since = new Date(Date.now() - TOPIC_MS);
  const [under, said, played] = await Promise.all([
    over ? prisma.gameRoom.findFirst({ where: { groupId, inviteMsgId: over.message_id }, select: { type: true, state: true } }) : null,
    prisma.message.findMany({ where: { groupId, tgMessageId: { lt: m.message_id }, createdAt: { gte: new Date(Date.now() - 30 * 60_000) } }, orderBy: { tgMessageId: "desc" }, take: 10, select: { text: true } }),
    prisma.gameRoom.findFirst({ where: { groupId, updatedAt: { gte: since }, status: { not: "waiting" } }, orderBy: { updatedAt: "desc" }, select: { type: true, state: true } }),
  ]);
  const people = (r: { state: unknown } | null) => {
    const st = r?.state as { pair?: { id: string }[]; seats?: { id: string; bot?: boolean }[]; game?: { seats?: { id: string; bot?: boolean }[] } } | undefined;
    const ids = (st?.pair ?? st?.game?.seats ?? st?.seats ?? []).map((s) => s.id).filter((id) => /^\d+$/.test(id)).map(BigInt);
    return ids.length === 2 && ids.includes(askedBy) ? ids : []; // somebody else's duel is not repeated by a passer-by
  };
  const pairOf = (game: string) => people([under, played].find((r) => r?.type === game) ?? null);
  const above = under?.type ?? (over && gameIn(over.text ?? over.caption ?? ""));
  if (above) return { game: above, pair: pairOf(above), here: true };
  for (const x of said) {
    const game = gameIn(x.text ?? "");
    if (game) return { game, pair: pairOf(game), here: false };
  }
  return played ? { game: played.type, pair: people(played), here: false } : null;
}

/** "Reyting", "Azizning uno natijasi", "mening hisobim": the table itself is the answer; false = an ordinary message. */
function resultsAsked(groupId: bigint, askedBy: bigint, m: TgMessage, text: string, direct: boolean): Promise<boolean> {
  const over = m.reply_to_message;
  return showResults(groupId, {
    askedBy,
    text,
    direct,
    under: direct && over?.from?.is_bot ? (over.text ?? over.caption ?? "") : undefined,
    tagged: m.entities?.flatMap((e) => (e.type === "text_mention" && !e.user.is_bot ? [BigInt(e.user.id)] : [])),
    repliedTo: over?.from && !over.from.is_bot ? BigInt(over.from.id) : undefined,
    replyTo: m.message_id,
    may: async () => (direct || (await mayAnswer(groupId, askedBy, m.message_id))) && (await rateLimit(`results:${groupId}`, 12, 600)),
  }).catch((e) => {
    logger.warn({ e: (e as Error).message }, "results not shown");
    return false;
  });
}

/** "Zarda, uno och", "Aziz bilan Bobur duel qilsin", "Aziz, shashka o'ynaymizmi": open exactly that game; false = an ordinary message. */
async function gameAsked(groupId: bigint, askedBy: bigint, m: TgMessage, text: string, direct: boolean): Promise<boolean> {
  let wish = duelRequest(text);
  let before: bigint[] = [];
  const again = againRequest(text);
  if (again && (again.open || !wish?.game)) {
    // "yana", "revansh", "ochib tashla": which game is meant is clear from the talk
    const topic = await talkedGame(groupId, askedBy, m);
    const game = again.game ?? topic?.game;
    if (game && (again.sure || direct || topic?.here)) {
      wish = { game, open: again.open || !!wish?.open || TEAM.has(game), we: true };
      if (topic?.game === game) before = topic.pair.filter((id) => id !== askedBy);
    } else if (!direct || !wish) return false;
  } else if (!wish || (!direct && !callsOthers(text, wish))) return false;
  const settings = await getSettings(groupId);
  if (!settings.gamesEnabled || (!direct && !awake(settings))) return false;
  const people = await teasable(groupId);
  const tagged = new Set(m.entities?.flatMap((e) => (e.type === "text_mention" ? [BigInt(e.user.id)] : [])));
  const named = [...new Set([...people.filter((p) => tagged.has(p.id)), ...namedMembers(text, people)].map((p) => p.id))];
  const from = m.reply_to_message?.from;
  if (!named.length && !wish.open && from && !from.is_bot && people.some((p) => p.id === BigInt(from.id))) named.push(BigInt(from.id)); // whoever wants to be left alone is not called
  if (!named.length && !wish.open) named.push(...before.filter((id) => people.some((p) => p.id === id)));
  // among themselves people may talk about games all evening: a few tables an hour are enough then
  if (!(await rateLimit(`rival:ask:${groupId}:${askedBy}${direct ? "" : ":others"}`, direct ? 20 : again ? 10 : 4, 3600))) return false;
  const plan = planGame(wish, { askedBy, named, self: countsSelf(text), direct });
  const base = { groupId: groupId.toString(), replyTo: m.message_id };
  const job: AiJob =
    plan.kind === "table"
      ? { type: "table", ...base, game: wish.game!, userId: askedBy.toString(), others: plan.others.map(String) }
      : plan.kind === "pair"
        ? { type: "duel", ...base, pair: [plan.pair[0].toString(), plan.pair[1].toString()], game: wish.game }
        : { type: "rival_duel", ...base, userId: plan.target.toString(), game: wish.game, self: plan.target === askedBy, alone: plan.alone };
  await enqueueAi(job, { jobId: `duel-${groupId}-${m.message_id}` });
  return true;
}

/** New members joined. */
export async function ingestNewMembers(m: TgMessage, bot: { id: number }) {
  const groupId = BigInt(m.chat.id);
  await upsertGroup(m.chat);
  const humans = (m.new_chat_members ?? []).filter((u) => !u.is_bot);
  const botAdded = (m.new_chat_members ?? []).some((u) => u.id === bot.id);
  for (const u of humans) {
    await upsertUser(u);
    await prisma.groupMember.upsert({
      where: { groupId_userId: { groupId, userId: BigInt(u.id) } },
      create: { groupId, userId: BigInt(u.id) },
      update: { status: "member", joinedAt: new Date() },
    });
  }
  if (m.from && !m.from.is_bot) await upsertUser(m.from);
  await prisma.message
    .create({ data: { groupId, tgMessageId: m.message_id, userId: m.from && !m.from.is_bot ? BigInt(m.from.id) : null, kind: "service", text: `[guruhga qo'shildi: ${humans.map((u) => u.first_name).join(", ")}]` } })
    .catch(() => undefined);
  if (botAdded) return { botAdded: true, humans };
  return { botAdded: false, humans };
}

export async function ingestLeftMember(m: TgMessage) {
  const u = m.left_chat_member;
  if (!u) return;
  const groupId = BigInt(m.chat.id);
  await prisma.groupMember.updateMany({ where: { groupId, userId: BigInt(u.id) }, data: { status: "left" } });
  await prisma.message
    .create({ data: { groupId, tgMessageId: m.message_id, userId: null, kind: "service", text: `[${u.first_name} guruhni tark etdi]` } })
    .catch(() => undefined);
}
