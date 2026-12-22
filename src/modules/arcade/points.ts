/** Points people earn against each other: right quiz answers plus duels. Announced every evening and once a week. */
import { prisma } from "../../lib/infra";
import { kvDel, kvSetNx } from "../../lib/kv";
import { HOSTED } from "./scores";
import { displayName, escapeHtml, mentionHtml } from "../mentions/mentions";
import { lastWeekEnd, WEEK_MS } from "../scheduler/plan";
import { getSettings } from "../admin/settings";
import { sendHtml } from "../telegram/api";

export const QUIZ_POINTS = 5;
/** Two people against each other; games with the computer and big tables do not count here, announced duels of any game do. */
const DUELS = ["duel", "checkers", "xo"];

export interface Standing {
  userId: bigint;
  quiz: number;
  duel: number;
  total: number;
}

/** Right answers and duel points of one period put together, best first; people without points are left out (pure). */
export function addUp(right: bigint[], duels: { userId: bigint; points: number }[]): Standing[] {
  const by = new Map<bigint, Standing>();
  const add = (userId: bigint, quiz: number, duel: number) => {
    const s = by.get(userId) ?? { userId, quiz: 0, duel: 0, total: 0 };
    by.set(userId, { userId, quiz: s.quiz + quiz, duel: s.duel + duel, total: s.total + quiz + duel });
  };
  for (const id of right) add(id, QUIZ_POINTS, 0);
  for (const d of duels) add(d.userId, 0, d.points);
  return [...by.values()].filter((s) => s.total > 0).sort((a, b) => b.total - a.total || b.duel - a.duel);
}

export async function standings(groupId: bigint, from: Date, to: Date): Promise<Standing[]> {
  const createdAt = { gte: from, lt: to };
  const [questions, duels] = await Promise.all([
    prisma.quizQuestion.findMany({ where: { groupId, closed: true, createdAt }, select: { correct: true, answers: { select: { userId: true, choice: true } } } }), // open questions would give the answer away
    prisma.gameResult.groupBy({ by: ["userId"], where: { groupId, OR: [{ game: { in: [...DUELS, "zakovat"] } }, { runKey: { endsWith: HOSTED } }], solo: false, createdAt }, _sum: { points: true } }),
  ]);
  return addUp(
    questions.flatMap((q) => q.answers.filter((a) => a.choice === q.correct).map((a) => a.userId)),
    duels.map((d) => ({ userId: d.userId, points: d._sum.points ?? 0 })),
  );
}

/** One line per person; equal totals share a place. `names` are already HTML. */
export function standingsHtml(rows: Standing[], names: Map<bigint, string>, limit = 10): string {
  return rows
    .slice(0, limit)
    .map((r) => {
      const place = rows.findIndex((x) => x.total === r.total);
      const parts = [r.quiz && `savol ${r.quiz}`, r.duel && `duel ${r.duel}`].filter(Boolean).join(", ");
      return `${["🥇", "🥈", "🥉"][place] ?? `${place + 1}.`} ${names.get(r.userId) ?? "kimdir"}: <b>${r.total} ball</b> (${parts})`;
    })
    .join("\n");
}

export async function namesOf(ids: bigint[]) {
  const users = await prisma.user.findMany({ where: { id: { in: ids } } });
  return { users, names: new Map(users.map((u) => [u.id, escapeHtml(displayName(u))])) };
}

/** `winners` are mentions, already HTML (pure). */
export function weeklyHtml(rows: Standing[], names: Map<bigint, string>, winners: string[]): string {
  const cheer = winners.length > 1 ? `Bu hafta birinchi o'rin teng bo'lindi: ${winners.join(" va ")}. Tabriklaymiz!` : `Hafta g'olibi: ${winners[0]}. Tabriklaymiz!`;
  return `🏆 <b>Haftalik ballar</b>\nTanlov savollari, duellar va Zakovat birga hisoblandi.\n\n${standingsHtml(rows, names)}\n\n${cheer}\nYangi hafta boshlandi, hisob yana noldan.`;
}

/** The closing of the week. Silent when nobody earned anything. */
export async function announceWeek(groupId: bigint): Promise<boolean> {
  const { timezone } = await getSettings(groupId);
  const end = lastWeekEnd(new Date(), timezone);
  const rows = await standings(groupId, new Date(end.getTime() - WEEK_MS), end);
  if (!rows.length) return false;
  const key = `weekly:${groupId}:${end.toISOString()}`;
  if (!(await kvSetNx(key, "1", 8 * 86400))) return false; // the job ran twice
  try {
    const { users, names } = await namesOf(rows.map((r) => r.userId));
    const winners = rows.filter((r) => r.total === rows[0].total).map((r) => users.find((u) => u.id === r.userId)).filter((u) => u !== undefined);
    await sendHtml(groupId, weeklyHtml(rows, names, winners.map(mentionHtml)));
  } catch (e) {
    await kvDel(key);
    throw e;
  }
  return true;
}
