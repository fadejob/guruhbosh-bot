/**
 * Daily quiz, 3 times a day: first a short text with everyone tagged, 30–120 minutes later a 4-option question about it (texts from oasst2_uzbek).
 * Answers stay hidden until the evening, when the bot announces who answered what and roasts the lowest score.
 */
import texts from "../../data/quiz-texts.json";
import { prisma, logger } from "../../lib/infra";
import { aiStructured, QuizCheck, QuizPlan } from "../ai/schemas";
import { kvGet, kvSet } from "../../lib/kv";
import { getSettings } from "../admin/settings";
import { comicLine } from "../comedian/engine";
import { getMembers } from "../context/memory";
import { displayName, escapeHtml, mentionHtml, type MemberRef } from "../mentions/mentions";
import { ROAST_RULES } from "../roast/roast";
import { askAt } from "../scheduler/plan";
import { sendHtml } from "../telegram/api";

export const LETTERS = ["A", "B", "C", "D"];
const TRIES = 3;
const CHOICES = 8;

type Source = (typeof texts)[number];

export interface QuizDraft {
  body: string;
  question: string;
  options: string[];
  correct: number; // 0-based
  explanation: string;
}

/** Shuffle so the right answer is not always the letter the model likes (pure). */
export function shuffleOptions(options: string[], correct: number, rand: () => number = Math.random): { options: string[]; correct: number } {
  const order = options.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return { options: order.map((i) => options[i]), correct: order.indexOf(correct) };
}

/** Let the AI pick the most interesting of several dataset texts and turn it into a question; null when nothing fits or the answer key does not survive a second look. */
export async function draftQuiz(sources: Source[]): Promise<(QuizDraft & { sourceId: string }) | null> {
  const { data: p } = await aiStructured(
    QuizPlan,
    [
      {
        role: "user",
        content: `Do'stlar guruhi uchun viktorina tayyorla. Manbalar (mashina tarjimasi, xatosi bo'lishi mumkin):
${sources.map((s, i) => `[${i + 1}] ${s.q}\n${s.a.slice(0, 420)}`).join("\n\n")}

1) "pick": oddiy yigitlarga eng qiziq, hayratlanarli va aniq faktga ega manba raqami (tabiat, koinot, tarix, sport, hayvonlar, inson tanasi, ixtirolar kabi). Texnik ko'rsatma, maslahat, siyosat, din, uyatli mavzu yaramaydi. Hech biri qiziq bo'lmasa: {"pick":0}.
2) "text": 3-4 gaplik ravon, xatosiz, tabiiy o'zbekcha matn (lotin). Manbadagi xato va g'alati tarjimani tuzat, faqat ishonching komil faktlarni yoz. Birinchi gapdanoq mavzuga kir: "Bu qiziqarli savol", "Ha, albatta" kabi javob ohangi bo'lmasin.
3) "question": matnni o'qigan odam o'ylab topadigan bitta savol. Javobi matnda so'zma-so'z ko'rinib turmasin, lekin matndan kelib chiqsin.
4) "options": 4 ta qisqa variant, faqat bittasi to'g'ri, qolgani ishonarli, biri kulgili bo'lsa ham bo'ladi. "correct": to'g'ri variant raqami (1-4). "explanation": 1 gap.
JSON qaytar: {"pick":1,"text":"...","question":"...","options":["...","...","...","..."],"correct":1,"explanation":"..."}`,
      },
    ],
    { temperature: 0.4, maxTokens: 900 },
  );
  const src = sources[p.pick - 1];
  if (!src || p.options.length !== 4 || p.text.length < 60 || !p.question || new Set(p.options.map((o) => o.toLowerCase().trim())).size !== 4) return null;
  const s = shuffleOptions(p.options, p.correct - 1);
  const { data: check } = await aiStructured(
    QuizCheck,
    [
      {
        role: "user",
        content: `Matn: ${p.text}\nSavol: ${p.question}\n${s.options.map((o, i) => `${i + 1}) ${o}`).join("\n")}\nTo'g'ri javob raqamini top. Matnda fakt xato bo'lsa, bir nechta variant to'g'ri bo'lsa yoki hech biri to'g'ri bo'lmasa 0. JSON qaytar: {"answer":1}`,
      },
    ],
    { temperature: 0, maxTokens: 60 },
  );
  if (check.answer !== s.correct + 1) return null;
  return { sourceId: src.id, body: p.text, question: p.question, options: s.options, correct: s.correct, explanation: p.explanation };
}

/** The reading text; every member is tagged so nobody can say they missed it. */
export function quizTextHtml(body: string, members: MemberRef[]): string {
  const tags = members.map(mentionHtml).join(" ");
  return `📖 <b>Kun matni</b>\n\n${escapeHtml(body)}${tags ? `\n\n${tags}` : ""}\n\n<i>Diqqat bilan o'qing: 30 daqiqadan 2 soatgacha vaqt ichida shu matndan savol beraman.</i>`;
}

export function quizHtml(d: Pick<QuizDraft, "question" | "options">): string {
  return `🧠 <b>Kun savoli</b>\n\n<b>${escapeHtml(d.question)}</b>\n\n${d.options.map((o, i) => `${LETTERS[i]}) ${escapeHtml(o)}`).join("\n")}\n\n<i>Bitta urinish. Kim nima deganini kechqurun aytaman, eng past ball olgan tuzlanadi 😏</i>`;
}

const textKey = (id: bigint) => `quiz:text:${id}`;

/** Step 1: prepare the whole quiz, post only its text and plan the question. */
export async function postQuizText(groupId: bigint): Promise<boolean> {
  const used = new Set((await prisma.quizQuestion.findMany({ where: { groupId }, select: { sourceId: true } })).map((r) => r.sourceId));
  const pool = texts.filter((t) => !used.has(t.id));
  for (let i = 0; i < TRIES && pool.length; i++) {
    const sources = Array.from({ length: Math.min(CHOICES, pool.length) }, () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    const draft = await draftQuiz(sources).catch((e) => {
      logger.warn({ e: (e as Error).message }, "quiz draft failed");
      return null;
    });
    if (!draft) continue;
    const [members, settings, row] = await Promise.all([getMembers(groupId), getSettings(groupId), prisma.quizQuestion.create({ data: { groupId, ...draft } })]);
    let textId: number;
    try {
      textId = (await sendHtml(groupId, quizTextHtml(draft.body, members), { plainForLog: `[kun matni] ${draft.body}` })).message_id;
    } catch (e) {
      await prisma.quizQuestion.delete({ where: { id: row.id } }); // nobody saw the text → nothing to ask about
      throw e;
    }
    await prisma.scheduledEvent.create({ data: { groupId, kind: "quiz_ask", runAt: askAt(new Date(), settings.timezone) } });
    await kvSet(textKey(row.id), String(textId), 86400);
    return true;
  }
  return false;
}

/** Step 2: ask about the oldest text that has no question yet, as a reply to that text. */
export async function askQuiz(groupId: bigint): Promise<boolean> {
  const q = await prisma.quizQuestion.findFirst({ where: { groupId, closed: false, tgMessageId: null }, orderBy: { id: "asc" } });
  if (!q) return false;
  const textId = Number(await kvGet(textKey(q.id))) || undefined;
  try {
    const m = await sendHtml(groupId, quizHtml(q), {
      replyTo: textId,
      plainForLog: `[viktorina] ${q.question}`,
      keyboard: [q.options.map((_, n) => ({ text: LETTERS[n], data: `quiz:${q.id}:${n}` }))],
    });
    await prisma.quizQuestion.update({ where: { id: q.id }, data: { tgMessageId: m.message_id } });
    return true;
  } catch (e) {
    await prisma.scheduledEvent.create({ data: { groupId, kind: "quiz_ask", runAt: new Date(Date.now() + 5 * 60_000) } }); // ends when the evening results close the question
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
  return r.count ? `${LETTERS[Number(m[2])]} qabul qilindi. Natija kechqurun 😏` : "Bitta urinish xolos, javobing allaqachon yozilgan 😎";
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

export function resultsHtml(qs: ResultQuestion[], names: Map<bigint, string>): string {
  const name = (id: bigint) => names.get(id) ?? "kimdir";
  const blocks = qs.map((q, i) => {
    const who = q.answers.map((a) => `${name(a.userId)} ${LETTERS[a.choice]} ${a.choice === q.correct ? "✅" : "❌"}`).join(", ");
    return `<b>${i + 1}. ${escapeHtml(q.question)}</b>\nTo'g'ri javob: ${LETTERS[q.correct]}) ${escapeHtml(q.options[q.correct])}\n${who || "hech kim javob bermadi"}`;
  });
  const table = scoreboard(qs).map((r, i) => `${["🥇", "🥈", "🥉"][i] ?? "▫️"} ${name(r.userId)}: ${r.score}/${qs.length}`);
  return `📊 <b>Bugungi viktorina natijalari</b>\n\n${blocks.join("\n\n")}${table.length ? `\n\n${table.join("\n")}` : ""}`;
}

export async function announceResults(groupId: bigint): Promise<boolean> {
  await prisma.quizQuestion.updateMany({ where: { groupId, closed: false, tgMessageId: null }, data: { closed: true } }); // text went out but the question never did
  const rows = await prisma.quizQuestion.findMany({ where: { groupId, closed: false }, include: { answers: { orderBy: { createdAt: "asc" } } }, orderBy: { id: "asc" } });
  if (!rows.length) return false;
  // closing first makes the announcement single even if the job runs twice
  const closed = await prisma.quizQuestion.updateMany({ where: { id: { in: rows.map((r) => r.id) }, closed: false }, data: { closed: true } });
  if (!closed.count) return false;

  const board = scoreboard(rows);
  const users: (MemberRef & { roastOptOut: boolean })[] = await prisma.user.findMany({ where: { id: { in: board.map((b) => b.userId) } } });
  const names = new Map(users.map((u) => [u.id, escapeHtml(displayName(u))]));
  await sendHtml(groupId, resultsHtml(rows, names));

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
