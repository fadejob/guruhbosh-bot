/** Telegram polls: one for fun and one contest a day. A contest is a quiz question, so its points go the same way as the others. */
import { prisma, logger } from "../../lib/infra";
import { kvGet, kvSet } from "../../lib/kv";
import { getSettings } from "../admin/settings";
import { QUIZ_POINTS, namesOf } from "../arcade/points";
import { teasable } from "../comedian/jokes";
import { displayName, escapeHtml } from "../mentions/mentions";
import { CONTEST_PREFIX, shuffleOptions } from "../quiz/quiz";
import { nextOf } from "../rival/rival";
import { closePoll, sendHtml, sendPoll } from "../telegram/api";
import { CONTEST, CONTEST_LOST, CONTEST_WON, POLLS, POLL_EMPTY, POLL_ENDS, type PollIdea } from "./bank";

const POLL_MIN = 180;
const CONTEST_MIN = 90;
const MAX_OPTIONS = 10;

interface OpenPoll {
  msg: number;
  until: number;
  /** the contest question; empty for a poll without a right answer */
  quiz?: string;
}
const openKey = (groupId: bigint) => `polls:open:${groupId}`;
const openPolls = async (groupId: bigint) => JSON.parse((await kvGet(openKey(groupId))) ?? "[]") as OpenPoll[];

async function closeLater(groupId: bigint, msg: number, minutes: number, quiz?: string) {
  const until = Date.now() + minutes * 60_000;
  await kvSet(openKey(groupId), JSON.stringify([...(await openPolls(groupId)), { msg, until, quiz } satisfies OpenPoll]));
  await prisma.scheduledEvent.create({ data: { groupId, kind: "poll_close", runAt: new Date(until) } });
}

/** The options as they are shown: members stand in for {M} (pure). Null = this group is too small for the question. */
export function optionsOf(idea: PollIdea, members: string[]): string[] | null {
  const fixed = idea.options.filter((o) => o !== "{M}");
  if (fixed.length === idea.options.length) return fixed;
  const names = [...new Set(members)].slice(0, MAX_OPTIONS - fixed.length);
  return names.length > 1 ? [...names, ...fixed].map((o) => o.slice(0, 100)) : null;
}

export async function postPoll(groupId: bigint): Promise<boolean> {
  const { gamesEnabled } = await getSettings(groupId);
  if (!gamesEnabled) return false;
  const people = (await teasable(groupId)).map(displayName);
  for (let i = 0; i < POLLS.length; i++) {
    const question = await nextOf(`poll:next:${groupId}`, POLLS.map((p) => p.question));
    const idea = POLLS.find((p) => p.question === question)!;
    const options = optionsOf(idea, people);
    if (!options) continue;
    const m = await sendPoll(groupId, `😈 ${question}`, options, { allows_multiple_answers: !!idea.many });
    await closeLater(groupId, m.message_id, POLL_MIN);
    return true;
  }
  return false;
}

export async function postContest(groupId: bigint): Promise<boolean> {
  const { gamesEnabled } = await getSettings(groupId);
  if (!gamesEnabled) return false;
  const question = await nextOf(`contest:next:${groupId}`, CONTEST.map((c) => c.q));
  const { options, correct } = shuffleOptions([...CONTEST.find((c) => c.q === question)!.o], 0);
  const q = await prisma.quizQuestion.create({ data: { groupId, sourceId: `${CONTEST_PREFIX}${Date.now()}`, body: "", question, options, correct, explanation: "" } });
  try {
    const m = await sendPoll(groupId, `🏆 Tanlov, ${QUIZ_POINTS} ball: ${question}`, options, { type: "quiz", correct_option_ids: [correct], explanation: `To'g'ri javob: ${options[correct]}` });
    await prisma.quizQuestion.update({ where: { id: q.id }, data: { tgMessageId: m.message_id } });
    await kvSet(`poll:${m.poll.id}`, q.id.toString(), 86400);
    await closeLater(groupId, m.message_id, CONTEST_MIN, q.id.toString());
    return true;
  } catch (e) {
    await prisma.quizQuestion.deleteMany({ where: { id: q.id, tgMessageId: null } }); // nobody saw it
    throw e;
  }
}

/** Somebody has answered a contest; the first answer counts. Other polls need no bookkeeping. */
export async function onPollAnswer(pollId: string, userId: bigint, choice: number | undefined): Promise<boolean> {
  const id = choice === undefined ? null : await kvGet(`poll:${pollId}`);
  if (!id) return false;
  const q = await prisma.quizQuestion.findUnique({ where: { id: BigInt(id) }, select: { closed: true } });
  if (!q || q.closed) return false;
  return !!(await prisma.quizAnswer.createMany({ data: [{ questionId: BigInt(id), userId, choice: choice! }], skipDuplicates: true })).count;
}

/** What most people chose; several when they share the first place (pure). */
export function leaders(options: { text: string; voter_count: number }[]): { names: string[]; votes: number } {
  const votes = Math.max(0, ...options.map((o) => o.voter_count));
  return { names: votes ? options.filter((o) => o.voter_count === votes).map((o) => o.text) : [], votes };
}

/** Close every poll whose time is up and say what came out. */
export async function closePolls(groupId: bigint): Promise<boolean> {
  const all = await openPolls(groupId);
  const due = all.filter((p) => p.until <= Date.now() + 30_000);
  if (!due.length) return false;
  await kvSet(openKey(groupId), JSON.stringify(all.filter((p) => !due.includes(p)))); // first, so that a second run says nothing twice
  for (const p of due) {
    const poll = await closePoll(groupId, p.msg).catch((e) => {
      logger.warn({ e: (e as Error).message }, "poll not closed"); // deleted or closed by an admin
      return null;
    });
    if (p.quiz) await contestEnd(groupId, BigInt(p.quiz), p.msg);
    else if (poll) {
      const { names, votes } = leaders(poll.options);
      const text = names.length
        ? `📊 <b>So'rovnoma yopildi</b>\n${names.length > 1 ? "Teng keldi" : "Eng ko'p ovoz"}: <b>${escapeHtml(names.join(", "))}</b> (${votes} ta ovoz)\n${escapeHtml(await nextOf(`poll:end:${groupId}`, POLL_ENDS))}`
        : `📊 ${escapeHtml(await nextOf(`poll:none:${groupId}`, POLL_EMPTY))}`;
      await sendHtml(groupId, text, { replyTo: p.msg });
    }
  }
  return true;
}

async function contestEnd(groupId: bigint, id: bigint, msg: number) {
  const q = await prisma.quizQuestion.findUnique({ where: { id }, include: { answers: { orderBy: { createdAt: "asc" } } } });
  if (!q || q.closed) return;
  await prisma.quizQuestion.update({ where: { id }, data: { closed: true } });
  const right = q.answers.filter((a) => a.choice === q.correct).map((a) => a.userId);
  const { names } = await namesOf(right);
  const who = right.map((u) => names.get(u) ?? "kimdir").join(", ");
  const line = await nextOf(`contest:end:${right.length ? "won" : "lost"}:${groupId}`, right.length ? CONTEST_WON : CONTEST_LOST);
  await sendHtml(groupId, `🏁 <b>Tanlov tugadi</b>\nTo'g'ri javob: <b>${escapeHtml(q.options[q.correct])}</b>\n${right.length ? `Topganlar: ${who}, har biriga ${QUIZ_POINTS} ball.\n` : ""}${escapeHtml(line)}`, { replyTo: msg });
}
