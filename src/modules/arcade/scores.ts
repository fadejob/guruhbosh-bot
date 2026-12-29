/** Points, records and leaderboards. Everything is summed from `game_results`. */
import { after } from "next/server";
import { prisma, logger } from "../../lib/infra";
import { enqueueAi } from "../../queue/queues";
import type { Outcome } from "../rival/record";
import { getSettings } from "../admin/settings";
import { localMidnight } from "../scheduler/plan";
import { PlayError, type Me } from "./auth";
import { advance, legalMoves, newPosition, outcome, sameMove } from "./rules/checkers";
import { replay } from "./rules/jump";
import { ALONE, LADDER, levelFor } from "./rules/level";
import { unpackScore } from "./rules/escape";
import { isOver } from "./rules/pong";
import type { AnyGame, RoomGame } from "./rules/types";
import { MODES, free, result } from "./rules/xo";

/** Mark at the end of `runKey`: a duel of two members that the bot has announced. */
export const HOSTED = ":d";
export const GAMES: AnyGame[] = ["uno", "mafia", "checkers", "duel", "jump", "pong", "checkers_ai", "trail", "xo", "xo_ai", "detective", "escape", "pongduel"];
const LEVEL_POINTS = [5, 10, 15];
const DRAWN = 5; // a draw against the computer
const TRIED = 2; // a game played to its end and lost

/** Points of one player for a finished room game. */
export function roomPoints(type: RoomGame, won: boolean, draw: boolean, players: number, people: number): number {
  if (type === "detective" && draw) return 0; // nobody solved anything
  if (type === "escape" && draw) return 0; // not out in time: the recovery mode is outside the rating
  if (people < 2) return won ? 15 : draw ? 5 : 3; // alone with computer players
  if (type === "xo") return won ? 15 : draw ? 5 : 2; // short, so worth less
  if (draw) return 10;
  if (!won) return 5;
  if (type === "uno") return Math.min(40, 20 + 5 * (players - 2));
  return type === "duel" ? 20 : 25;
}

const today = () => localMidnight(new Date(), "Asia/Tashkent");

/** Games against the computer give fewer points and only so many a day (set in the panel), so nobody can farm them. */
export async function soloLeft(gid: bigint, uid: bigint): Promise<number> {
  const { soloPointsPerDay } = await getSettings(gid);
  const r = await prisma.gameResult.aggregate({ where: { groupId: gid, userId: uid, solo: true, createdAt: { gte: today() } }, _sum: { points: true } });
  return Math.max(0, soloPointsPerDay - (r._sum.points ?? 0));
}

/** Tell the bot in the group how a game against it ended; it decides itself whether to say something. */
export const tellRival = (gid: bigint, uid: bigint, game: string, outcome: Outcome, run: string, called = false) =>
  after(() =>
    enqueueAi({ type: "rival_result", groupId: gid.toString(), userId: uid.toString(), game, outcome, called }, { jobId: `rival-${run}` }).catch((e) => logger.warn({ e: (e as Error).message }, "rival not told")),
  );

/** Games without the bot reach it too: it watches everything and may drop a word. */
export const tellWatcher = (gid: bigint, game: string, winners: string[], losers: string[], run: string, score?: number) =>
  after(() => enqueueAi({ type: "watched", groupId: gid.toString(), game, winners, losers, score }, { jobId: `watched-${run}` }).catch((e) => logger.warn({ e: (e as Error).message }, "rival not told")));

/** Work out what a solo game was worth from its moves; the phone's own claim is never trusted where it can be replayed. */
export function judgeSolo(game: string, p: Record<string, any>): { score: number; won: boolean; points: number; rival: Outcome | null } {
  const level = Math.min(2, Math.max(0, Math.floor(Number(p.level)) || 0));
  if (game === "jump") {
    if (!Array.isArray(p.holds) || p.holds.length > 3000) throw new PlayError("Noto'g'ri natija");
    const score = replay(Number(p.seed) || 0, p.holds.map(Number));
    return { score, won: false, points: score ? Math.max(1, Math.min(25, Math.floor(score / 4))) : 0, rival: null };
  }
  if (game === "pong") {
    const [mine, his, rally, ms] = [p.mine, p.his, p.rally, p.ms].map((x) => Math.floor(Number(x)));
    if (!isOver(mine, his) || !(Math.min(mine, his) >= 0) || !(rally >= 0) || rally > ms / 350) throw new PlayError("Noto'g'ri natija");
    const won = mine > his;
    return { score: rally, won, points: won ? LEVEL_POINTS[level] : TRIED, rival: won ? -1 : 1 };
  }
  if (game === "checkers_ai") {
    if (!Array.isArray(p.moves) || p.moves.length > 400) throw new PlayError("Noto'g'ri natija");
    let pos = newPosition();
    for (const path of p.moves as number[][]) {
      const m = legalMoves(pos.board, pos.side).find((x) => sameMove(x, path));
      if (!m) throw new PlayError("Noto'g'ri natija");
      pos = advance(pos, m);
    }
    const o = outcome(pos);
    const won = o !== null && o !== 0 && o === (p.side === -1 ? -1 : 1);
    return { score: 0, won, points: won ? LEVEL_POINTS[level] : o === 0 ? DRAWN : o === null ? 0 : TRIED, rival: o === null ? null : won ? -1 : o === 0 ? 0 : 1 };
  }
  if (game === "xo_ai") {
    const mode = MODES.find((m) => m === p.mode);
    if (!mode || !Array.isArray(p.moves) || p.moves.length > 60) throw new PlayError("Noto'g'ri natija");
    const moves: number[] = [];
    for (const c of p.moves as number[]) {
      if (result(mode, moves) !== null || !free(mode, moves).includes(c)) throw new PlayError("Noto'g'ri natija");
      moves.push(c);
    }
    const r = result(mode, moves);
    const won = r === (p.side === 1 ? 1 : 0);
    return { score: 0, won, points: won ? LEVEL_POINTS[level] : r === -1 ? DRAWN : r === null ? 0 : TRIED, rival: r === null ? null : won ? -1 : r === -1 ? 0 : 1 };
  }
  throw new PlayError("Bunday o'yin yo'q");
}

/** The person's last results against the bot in one game, oldest first. */
const pastSolo = (gid: bigint, uid: bigint, game: string) =>
  prisma.gameResult
    .findMany({ where: { groupId: gid, userId: uid, game, solo: true, rival: { not: null } }, orderBy: { id: "desc" }, take: LADDER, select: { rival: true } })
    .then((rows) => rows.map((r) => r.rival as Outcome).reverse());

/** How hard the bot plays this person in each game alone. */
export const soloLevels = async (me: Me): Promise<Record<string, number>> =>
  Object.fromEntries(await Promise.all(ALONE.map(async (game) => [game, levelFor(await pastSolo(BigInt(me.gid), BigInt(me.uid), game))])));

export async function saveSolo(me: Me, game: string, run: string, payload: Record<string, unknown>) {
  if (!/^[\w-]{8,40}$/.test(run)) throw new PlayError("Noto'g'ri natija");
  const gid = BigInt(me.gid);
  const uid = BigInt(me.uid);
  const past = (ALONE as readonly string[]).includes(game) ? await pastSolo(gid, uid, game) : [];
  const r = judgeSolo(game, { ...payload, level: levelFor(past) }); // the level is ours, not the phone's
  const [left, best] = await Promise.all([
    soloLeft(gid, uid),
    prisma.gameResult.aggregate({ where: { groupId: gid, userId: uid, game }, _max: { score: true } }),
  ]);
  const points = Math.min(r.points, left);
  const saved = await prisma.gameResult.createMany({ data: { groupId: gid, userId: uid, game, points, score: r.score, won: r.won, solo: true, rival: r.rival, runKey: `s:${run}` }, skipDuplicates: true });
  if (saved.count && r.rival !== null) tellRival(gid, uid, game, r.rival, run);
  const before = best._max.score ?? 0;
  if (saved.count && game === "jump" && before && r.score > before) tellWatcher(gid, game, [me.uid], [], run, r.score);
  return { score: r.score, points, best: Math.max(before, r.score), record: r.score > before, levels: { [game]: levelFor(saved.count && r.rival !== null ? [...past, r.rival].slice(-LADDER) : past) } };
}

export interface BoardRow {
  id: string;
  name: string;
  /** a team: its own line of small print */
  note?: string;
  value: number;
  wins: number;
  games: number;
}

/** Escape rooms are ranked by team: every escape with its points, then the time left, then fewer hints. */
async function teamBoard(gid: string, period: string): Promise<BoardRow[]> {
  const rows = await prisma.gameResult.findMany({
    where: { groupId: BigInt(gid), game: "escape", score: { gt: 0 }, ...(period === "day" ? { createdAt: { gte: today() } } : {}) },
    orderBy: { score: "desc" },
    take: 150,
    select: { runKey: true, score: true, userId: true, user: { select: { firstName: true } } },
  });
  const teams = new Map<string, typeof rows>();
  for (const r of rows) teams.set(r.runKey, [...(teams.get(r.runKey) ?? []), r]);
  return [...teams.values()].slice(0, 30).map((team) => {
    const { total, left, hints } = unpackScore(team[0].score);
    return { id: team[0].userId.toString(), name: team.map((r) => r.user.firstName).join(", "), note: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")} qolganda${hints ? `, ${hints} ta ishora` : ", ishorasiz"}`, value: total, wins: 1, games: 1 };
  });
}

/** `all` = points of every game; jump and pong rank by record; the rest by points. */
export async function board(gid: string, game: string, period: string): Promise<BoardRow[]> {
  if (game === "escape") return teamBoard(gid, period);
  const names = game === "all" ? undefined : game === "checkers" || game === "xo" ? [game, `${game}_ai`, `${game}_duel`] : [game];
  const record = game === "jump" || game === "pong";
  const rows = await prisma.gameResult.groupBy({
    by: ["userId"],
    where: { groupId: BigInt(gid), ...(names ? { game: { in: names } } : {}), ...(period === "day" ? { createdAt: { gte: today() } } : {}) },
    _sum: { points: true },
    _max: { score: true },
    _count: { _all: true },
  });
  const [users, wins] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: rows.map((r) => r.userId) } }, select: { id: true, firstName: true } }),
    prisma.gameResult.groupBy({
      by: ["userId"],
      where: { groupId: BigInt(gid), won: true, ...(names ? { game: { in: names } } : {}), ...(period === "day" ? { createdAt: { gte: today() } } : {}) },
      _count: { _all: true },
    }),
  ]);
  return rows
    .map((r) => ({
      id: r.userId.toString(),
      name: users.find((u) => u.id === r.userId)?.firstName ?? "?",
      value: (record ? r._max.score : r._sum.points) ?? 0,
      wins: wins.find((w) => w.userId === r.userId)?._count._all ?? 0,
      games: r._count._all,
    }))
    .sort((a, b) => b.value - a.value || b.wins - a.wins);
}

export async function myStats(me: Me) {
  const where = { groupId: BigInt(me.gid) };
  const [totals, bests] = await Promise.all([
    prisma.gameResult.groupBy({ by: ["userId"], where, _sum: { points: true } }),
    prisma.gameResult.groupBy({ by: ["game"], where: { ...where, userId: BigInt(me.uid) }, _max: { score: true } }),
  ]);
  const mine = totals.find((t) => t.userId === BigInt(me.uid))?._sum.points ?? 0;
  return {
    points: mine,
    rank: mine ? 1 + totals.filter((t) => (t._sum.points ?? 0) > mine).length : 0,
    best: Object.fromEntries(bests.map((b) => [b.game, b._max.score ?? 0])) as Record<string, number>,
  };
}
