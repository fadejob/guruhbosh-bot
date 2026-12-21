/** XP & leaderboards. Anti-spam: per-user cooldown, minimum length, daily cap for message XP. */
import { prisma } from "../../lib/infra";
import { kvGet, kvSet, kvIncr } from "../../lib/kv";
import { displayName, escapeHtml } from "../mentions/mentions";

export const MESSAGE_XP = 2;
export const MESSAGE_COOLDOWN_SEC = 60;
export const DAILY_MESSAGE_XP_CAP = 60;

export function levelForXp(xp: number): number {
  // level n needs 50 * n * (n-1) xp  → 1:0, 2:100, 3:300, 4:600 ...
  let lvl = 1;
  while (50 * (lvl + 1) * lvl <= xp) lvl++;
  return lvl;
}

/** Pure anti-spam rule, unit-tested. */
export function messageEarnsXp(text: string | null | undefined, secondsSinceLast: number | null, earnedToday: number): boolean {
  const t = (text ?? "").trim();
  if (t.length < 4) return false;
  if (/^(.)\1+$/u.test(t.replace(/\s/g, ""))) return false; // "aaaaa", "))))"
  if (secondsSinceLast !== null && secondsSinceLast < MESSAGE_COOLDOWN_SEC) return false;
  return earnedToday + MESSAGE_XP <= DAILY_MESSAGE_XP_CAP;
}

export async function addXp(groupId: bigint, userId: bigint, amount: number, reason: string, extra: Partial<Record<"wins" | "gamesPlayed" | "roastWins" | "roastLosses" | "messages", number>> = {}) {
  const row = await prisma.userScore.upsert({
    where: { groupId_userId: { groupId, userId } },
    create: { groupId, userId, xp: amount, level: levelForXp(amount), ...extra },
    update: {
      xp: { increment: amount },
      ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, { increment: v }])),
    },
  });
  const lvl = levelForXp(row.xp);
  if (lvl !== row.level) await prisma.userScore.update({ where: { groupId_userId: { groupId, userId } }, data: { level: lvl } });
  if (amount) await prisma.xpEvent.create({ data: { groupId, userId, amount, reason } });
  return { xp: row.xp, level: lvl, leveledUp: lvl > row.level };
}

/** Called for every human message. Returns level-up info if any. */
export async function onMessageXp(groupId: bigint, userId: bigint, text: string | null) {
  const lastKey = `xp:last:${groupId}:${userId}`;
  const dayKey = `xp:day:${groupId}:${userId}:${new Date().toISOString().slice(0, 10)}`;
  const [last, today] = await Promise.all([kvGet(lastKey), kvGet(dayKey)]);
  const since = last ? (Date.now() - Number(last)) / 1000 : null;
  if (!messageEarnsXp(text, since, Number(today ?? 0))) {
    await prisma.userScore.upsert({
      where: { groupId_userId: { groupId, userId } },
      create: { groupId, userId, messages: 1 },
      update: { messages: { increment: 1 } },
    });
    return null;
  }
  await Promise.all([kvSet(lastKey, String(Date.now()), 3600), kvIncr(dayKey, MESSAGE_XP, 90000)]);
  return addXp(groupId, userId, MESSAGE_XP, "message", { messages: 1 });
}

export type Period = "day" | "week" | "month" | "all";

export async function leaderboard(groupId: bigint, period: Period, limit = 10) {
  if (period === "all") {
    const rows = await prisma.userScore.findMany({ where: { groupId }, orderBy: { xp: "desc" }, take: limit, include: { user: true } });
    return rows.map((r) => ({ user: r.user, xp: r.xp, level: r.level, wins: r.wins }));
  }
  const since = new Date(Date.now() - { day: 1, week: 7, month: 30 }[period] * 864e5);
  const agg = await prisma.xpEvent.groupBy({
    by: ["userId"],
    where: { groupId, createdAt: { gte: since } },
    _sum: { amount: true },
    orderBy: { _sum: { amount: "desc" } },
    take: limit,
  });
  const users = await prisma.user.findMany({ where: { id: { in: agg.map((a) => a.userId) } } });
  const scores = await prisma.userScore.findMany({ where: { groupId, userId: { in: agg.map((a) => a.userId) } } });
  return agg.map((a) => ({
    user: users.find((u) => u.id === a.userId)!,
    xp: a._sum.amount ?? 0,
    level: scores.find((s) => s.userId === a.userId)?.level ?? 1,
    wins: scores.find((s) => s.userId === a.userId)?.wins ?? 0,
  }));
}

export function leaderboardHtml(rows: Awaited<ReturnType<typeof leaderboard>>, title: string): string {
  if (!rows.length) return `<b>${title}</b>\nHali hech kim XP yig'magan. Gaplashinglar-da 😴`;
  const medal = ["🥇", "🥈", "🥉"];
  return [
    `<b>${title}</b>`,
    ...rows.map((r, i) => `${medal[i] ?? `${i + 1}.`} ${escapeHtml(displayName(r.user))} — ${r.xp} XP · lvl ${r.level} · 🏆${r.wins}`),
  ].join("\n");
}
