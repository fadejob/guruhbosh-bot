/** AI job processor: one place that maps job types to module functions, serialised per group. */
import type { Job } from "bullmq";
import { withLock, logger } from "../lib/infra";
import { sendHtml } from "../modules/telegram/api";
import type { AiJob } from "../queue/queues";
import { handleReply, welcome, prediction } from "../modules/comedian/engine";
import { enrichMedia, mentionsBot } from "../modules/comedian/media";
import { createMeme } from "../modules/memes/meme";
import { summarizeGroup } from "../modules/context/memory";
import { gameOnTimer } from "../modules/games/engine";
import { tick } from "../modules/scheduler/scheduler";
import { LOGIC_QUESTIONS } from "../modules/scheduler/plan";
import { sendVideoFor } from "../modules/videos/videos";
import { announceDuel, callDuel } from "../modules/arcade/challenge";
import { announceWeek } from "../modules/arcade/points";
import { postCheer, postOffer } from "../modules/arcade/presenter";
import { tellJoke } from "../modules/comedian/jokes";
import { announceResults, postQuiz } from "../modules/quiz/quiz";
import { postZakovatText } from "../modules/zakovat/texts";
import { postZakovatBanter } from "../modules/zakovat/banter";
import { announceOpen, announceZakovat, prepareGame } from "../modules/zakovat/game";
import { afterGame, callOut, closeCall, comeBack, offerApp, openTable, provoke, watched } from "../modules/rival/rival";
import { closePolls, postContest, postPoll } from "../modules/polls/polls";
import { digestImported } from "../modules/history/history";
import { chatAwake } from "../modules/admin/limits";
import { pausedNow } from "../modules/admin/settings";
import { groupApproved } from "../modules/admin/approval";

export const AI_BUSY = "Miyam qizib ketdi (AI vaqtincha ishlamayapti). Taslim bo'ldi deb o'ylama, birozdan keyin qayta yoz 😤";

/** User-requested AI work must never end in silence: on failure send a short apology instead (never for the bot's own ideas). */
async function orApology(groupId: bigint, replyTo: number | undefined, fn: () => Promise<unknown>) {
  try {
    if ((await fn()) !== false) return;
  } catch (e) {
    logger.warn({ e: (e as Error).message, groupId: groupId.toString() }, "requested AI job failed");
  }
  if (replyTo) await sendHtml(groupId, AI_BUSY, { replyTo }).catch(() => undefined);
}

/** Whoever asked for a game gets at least the button to all of them. */
async function orGames(groupId: bigint, replyTo: number | undefined, fn: () => Promise<boolean>) {
  const done = await fn().catch((e) => {
    logger.warn({ e: (e as Error).message, groupId: groupId.toString() }, "requested game failed");
    if (!replyTo) throw e;
    return false;
  });
  if (!done && replyTo) await offerApp(groupId, replyTo);
}

export async function processAiJob(job: Job<AiJob>) {
  return runAiJob(job.data);
}

/** Transport-independent job runner (BullMQ worker or serverless /api/jobs). */
export async function runAiJob(d: AiJob) {
  if (d.type === "tick") return tick();
  const groupId = BigInt(d.groupId);
  const started = Date.now();
  if (!(await groupApproved(groupId))) return; // not allowed in the panel (or no longer): nothing at all

  // game timers must not wait behind slow AI work (memes): separate lock namespace inside engine
  if (d.type === "game_ai") {
    await gameOnTimer(BigInt(d.gameId), groupId, d.action, d.payload);
    return;
  }
  // summarisation is background work; keep it out of the reply lock
  if (d.type === "summarize") {
    const n = await withLock(`sum:${groupId}`, () => summarizeGroup(groupId), { waitMs: 5000 }).catch(() => 0);
    logger.info({ groupId: d.groupId, n }, "summarized");
    return;
  }
  if (d.type === "import_digest") {
    const n = await withLock(`digest:${groupId}`, () => digestImported(groupId), { waitMs: 2000, ttlMs: 600_000 }).catch((e) => {
      logger.warn({ e: (e as Error).message }, "import digest failed");
      return 0;
    });
    logger.info({ groupId: d.groupId, n }, "imported history digested");
    return;
  }
  // sent from the web panel: goes out whatever the hour, even with Zarda switched off
  const admin = (d.type === "joke" || d.type === "video") && d.admin === true;
  // switched off in the panel: Zarda says nothing at all (the games in the app go on)
  if (!admin && (await pausedNow(groupId))) {
    if (d.type === "reply" && d.reason === "media" && d.media) await enrichMedia(groupId, d.tgMessageId, d.media).catch(() => undefined);
    return;
  }
  // outside chat hours Zarda answers nobody: a request queued just before 23:30 is dropped too (games, results and the plan go on)
  const answer = !admin && ( (d.type === "reply" && d.reason !== "clip_only") || d.type === "video" || d.type === "prediction" || d.type === "provoke" || ((d.type === "joke" || d.type === "meme") && d.replyTo));
  if (answer && !(await chatAwake(groupId))) {
    if (d.type === "reply" && d.reason === "media" && d.media) await enrichMedia(groupId, d.tgMessageId, d.media).catch(() => undefined); // still remembered
    return;
  }
  // the week's questions can take minutes when the AI has to write some: their own lock, the chat keeps flowing
  if (d.type === "zakovat_prepare") {
    await withLock(`zk:${groupId}`, async () => (await prepareGame(groupId)) && announceOpen(groupId), { ttlMs: 290_000 }); // made late on Sunday: the group hears at once
    return;
  }
  // memes are slow → own lock so text replies keep flowing
  if (d.type === "meme") {
    await withLock(`meme:${groupId}`, () => orApology(groupId, d.replyTo, () => createMeme(groupId, d.idea, d.replyTo)), { ttlMs: 180_000 });
    return;
  }

  // a finished game is answered at once, it never waits behind the AI
  const lock = d.type === "rival_result" || d.type === "watched" ? `rival:${groupId}` : `ai:${groupId}`;
  await withLock(lock, async () => {
    switch (d.type) {
      case "reply": {
        if (d.reason === "clip_only" && d.media) {
          await enrichMedia(groupId, d.tgMessageId, d.media);
          return;
        }
        if (d.reason === "media" && d.media) {
          const text = await enrichMedia(groupId, d.tgMessageId, d.media);
          if (!text) return;
          if (await mentionsBot(text)) return handleReply(groupId, d.tgMessageId);
          return;
        }
        return handleReply(groupId, d.tgMessageId, d.reason !== "reply_to_bot");
      }
      case "welcome":
        return welcome(groupId, d.userIds.map(BigInt));
      case "video":
        if (await sendVideoFor(groupId, d.query, d.replyTo)) return;
        return sendHtml(groupId, "qidirdim, lekin bu mavzuda ko'rsatishga arziydigani chiqmadi. boshqacharoq ayt-chi 🤷", { replyTo: d.replyTo });
      case "quiz":
        return LOGIC_QUESTIONS && postQuiz(groupId); // one planned before they were turned off is dropped
      case "zakovat_text":
        return postZakovatText(groupId);
      case "zakovat_banter":
        return postZakovatBanter(groupId);
      case "zakovat_open":
        return announceOpen(groupId);
      case "zakovat_results":
        return announceZakovat(groupId);
      case "joke":
        return orApology(groupId, d.replyTo, () => tellJoke(groupId, { heroId: d.heroId ? BigInt(d.heroId) : undefined, request: d.request, replyTo: d.replyTo }));
      case "duel":
        return orGames(groupId, d.replyTo, () => announceDuel(groupId, { pair: d.pair?.map(BigInt), game: d.game, replyTo: d.replyTo }));
      case "table":
        return orGames(groupId, d.replyTo, () => openTable(groupId, { game: d.game, userId: BigInt(d.userId), others: d.others.map(BigInt), replyTo: d.replyTo }));
      case "duel_start":
        return callDuel(groupId);
      case "rival_result":
        return afterGame(groupId, { userId: BigInt(d.userId), game: d.game, outcome: d.outcome, duel: d.called });
      case "rival_duel":
        return orGames(groupId, d.replyTo, () => callOut(groupId, { userId: d.userId ? BigInt(d.userId) : undefined, game: d.game, replyTo: d.replyTo, self: d.self, alone: d.alone }));
      case "watched":
        return watched(groupId, d);
      case "poll":
        return postPoll(groupId);
      case "contest":
        return postContest(groupId);
      case "poll_close":
        return closePolls(groupId);
      case "rival_wait":
        return closeCall(groupId);
      case "rival_back":
        return comeBack(groupId);
      case "provoke":
        return provoke(groupId);
      case "quiz_results":
        return announceResults(groupId);
      case "prediction":
        return orApology(groupId, d.replyTo, () => prediction(groupId, d.replyTo));
      case "weekly":
        return announceWeek(groupId);
      case "cheer":
        return postCheer(groupId);
      case "offer":
        return postOffer(groupId);
    }
  });
  logger.info({ type: d.type, groupId: d.groupId, ms: Date.now() - started }, "ai job done");
}
