/**
 * Daily quiz: three logic questions a day with four options. Answers stay hidden until 19:30,
 * when the bot announces who answered what, the points of the day (quiz and duels) and roasts the lowest score.
 */
import { prisma } from "../../lib/infra";
import { getSettings } from "../admin/settings";
import { namesOf, standings, standingsHtml, type Standing } from "../arcade/points";
import { comicLine } from "../comedian/engine";
import { escapeHtml, mentionHtml } from "../mentions/mentions";
import { ROAST_RULES } from "../roast/roast";
import { lastResults } from "../scheduler/plan";
import { sendHtml } from "../telegram/api";
import { nextPuzzle } from "./puzzles";

/** Contest questions are polls with their own closing time, so the evening results leave them out. */
export const CONTEST_PREFIX = "tanlov:";
const DAILY = { NOT: { sourceId: { startsWith: CONTEST_PREFIX } } };

export const LETTERS = ["A", "B", "C", "D"];

/** Shuffle so the right answer is not always the letter the model likes (pure). */
export function shuffleOptions(options: string[], correct: number, rand: () => number = Math.random): { options: string[]; correct: number } {
  const order = options.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return { options: order.map((i) => options[i]), correct: order.indexOf(correct) };
}

export function quizHtml(d: { question: string; options: string[] }): string {
  return `🧠 <b>Mantiqiy savol</b>\n\n<b>${escapeHtml(d.question)}</b>\n\n${d.options.map((o, i) => `${LETTERS[i]}) ${escapeHtml(o)}`).join("\n")}\n\n<i>Bitta urinish. Kim nima deganini soat 19:30 da aytaman, eng past ball olgan tuzlanadi 😏</i>`;
}

/** Post the next logic question. */
export async function postQuiz(groupId: bigint): Promise<boolean> {
  const used = new Set((await prisma.quizQuestion.findMany({ where: { groupId }, select: { sourceId: true } })).map((r) => r.sourceId));
  const p = nextPuzzle(used);
  const { options, correct } = shuffleOptions(p.options, 0);
  const q = await prisma.quizQuestion.create({ data: { groupId, sourceId: used.has(p.id) ? `${p.id}@${Date.now()}` : p.id, body: "", question: p.question, options, correct, explanation: p.explanation } });
  try {
    const m = await sendHtml(groupId, quizHtml(q), {
      plainForLog: `[viktorina] ${q.question}`,
      keyboard: [options.map((_, n) => ({ text: LETTERS[n], data: `quiz:${q.id}:${n}` }))],
    });
    await prisma.quizQuestion.update({ where: { id: q.id }, data: { tgMessageId: m.message_id } });
    return true;
  } catch (e) {
    await prisma.quizQuestion.deleteMany({ where: { id: q.id, tgMessageId: null } }); // nobody saw it
    throw e;
  }
}

/** Button press. Returns the popup text; the right answer is never revealed here. */
export async function answerQuiz(groupId: bigint, userId: bigint, data: string): Promise<string> {
  const m = data.match(/^quiz:(\d+):([0-3])$/);
  const q = m ? await prisma.quizQuestion.findFirst({ where: { id: BigInt(m[1]), groupId } }) : null;
  if (!m || !q) return "Bu savol topilmadi";
  if (q.closed) return "Kech qolding, natijalar e'lon qilingan 😅";
  const r = await prisma.quizAnswer.createMany({ data: [{ questionId: q.id, userId, choice: Number(m[2]) }], skipDuplicates: true });
  return r.count ? `${LETTERS[Number(m[2])]} qabul qilindi. Natija soat 19:30 da 😏` : "Bitta urinish xolos, javobing allaqachon yozilgan 😎";
}

export interface ResultQuestion {
  question: string;
  options: string[];
  correct: number;
  explanation: string;
  answers: { userId: bigint; choice: number }[];
}

/** Points per participant, best first (pure). */
export function scoreboard(qs: ResultQuestion[]): { userId: bigint; score: number; answered: number }[] {
  const by = new Map<bigint, { userId: bigint; score: number; answered: number }>();
  for (const q of qs)
    for (const a of q.answers) {
      const r = by.get(a.userId) ?? { userId: a.userId, score: 0, answered: 0 };
      r.answered++;
      if (a.choice === q.correct) r.score++;
      by.set(a.userId, r);
    }
  return [...by.values()].sort((a, b) => b.score - a.score || b.answered - a.answered);
}

export function resultsHtml(qs: ResultQuestion[], names: Map<bigint, string>, day: Standing[] = []): string {
  const name = (id: bigint) => names.get(id) ?? "kimdir";
  const blocks = qs.map((q, i) => {
    const who = q.answers.map((a) => `${name(a.userId)} ${LETTERS[a.choice]} ${a.choice === q.correct ? "✅" : "❌"}`).join(", ");
    return `<b>${i + 1}. ${escapeHtml(q.question)}</b>\nTo'g'ri javob: ${LETTERS[q.correct]}) ${escapeHtml(q.options[q.correct])}${q.explanation ? `\n<i>${escapeHtml(q.explanation)}</i>` : ""}\n${who || "hech kim javob bermadi"}`;
  });
  const table = day.length ? `🏅 <b>Bugungi ballar</b>\n${standingsHtml(day, names)}` : "";
  return `📊 <b>Bugungi natijalar</b>\n\n${[...blocks, table].filter(Boolean).join("\n\n")}`;
}

export async function announceResults(groupId: bigint): Promise<boolean> {
  await prisma.quizQuestion.updateMany({ where: { groupId, closed: false, tgMessageId: null, ...DAILY }, data: { closed: true } }); // never reached the group
  const rows = await prisma.quizQuestion.findMany({ where: { groupId, closed: false, ...DAILY }, include: { answers: { orderBy: { createdAt: "asc" } } }, orderBy: { id: "asc" } });
  if (!rows.length) return false;
  // closing first makes the announcement single even if the job runs twice
  const closed = await prisma.quizQuestion.updateMany({ where: { id: { in: rows.map((r) => r.id) }, closed: false }, data: { closed: true } });
  if (!closed.count) return false;

  const board = scoreboard(rows);
  const end = lastResults(new Date(), (await getSettings(groupId)).timezone);
  const day = await standings(groupId, new Date(end.getTime() - 864e5), end);
  const { users, names } = await namesOf([...board, ...day].map((b) => b.userId));
  await sendHtml(groupId, resultsHtml(rows, names, day));

  if (!board.length) {
    await sendHtml(groupId, `${rows.length} ta savol tashladim, bitta ham javob yo'q. Mayli, bilmasligingizni yashirganingiz ham aqllilik 😌`);
    return true;
  }
  const low = board[board.length - 1].score;
  const losers = board.filter((b) => b.score === low).map((b) => users.find((u) => u.id === b.userId)).filter((u) => u && !u.roastOptOut);
  const loser = losers[Math.floor(Math.random() * losers.length)];
  if (!loser || low === rows.length) return true;
  const wrong = rows
    .flatMap((q) => q.answers.filter((a) => a.userId === loser.id && a.choice !== q.correct).map((a) => `"${q.question}" ga "${q.options[a.choice]}" dedi, to'g'risi "${q.options[q.correct]}"`))
    .join("; ");
  const ok = await comicLine(
    groupId,
    "quiz_roast",
    `Bugungi viktorinada eng past ball {{u:${loser.id}}} da: ${low}/${rows.length}. Xatolari: ${wrong || "yo'q, shunchaki qolgan savollarga javob bermagan"}. Uni belgilab, aynan shu javoblari ustidan 2 gapda tuzla. ${ROAST_RULES}`,
    { maxTokens: 300 },
  ).catch(() => false);
  if (!ok) await sendHtml(groupId, `${mentionHtml(loser)}, bugun ${low}/${rows.length}. Ertaga savolni o'qib javob ber, tugma chiroyli ekan deb bosma 😅`);
  return true;
}
