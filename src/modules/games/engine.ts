/**
 * Game framework: one active game per group, state persisted in `games.state` (JSON),
 * timers as delayed BullMQ jobs (survive restarts), all mutations under the group game lock.
 */
import type { Game } from "@prisma/client";
import { prisma, withLock, logger } from "../../lib/infra";
import { enqueueAi } from "../../queue/queues";
import { addXp } from "../scoring/xp";
import { sendHtml } from "../telegram/api";
import { escapeHtml } from "../mentions/mentions";

export interface GameMsg {
  tgMessageId: number;
  userId: bigint;
  firstName: string;
  text: string;
  replyToTgId?: number;
}

export interface GameCtx<S = Record<string, unknown>> {
  game: Game;
  groupId: bigint;
  state: S;
  save(state: S): Promise<void>;
  finish(winnerIds: bigint[], summaryHtml?: string): Promise<void>;
  timer(action: string, delayMs: number, payload?: Record<string, unknown>): Promise<void>;
  addPoints(userId: bigint, points: number): Promise<void>;
  say(html: string, opts?: Parameters<typeof sendHtml>[2]): ReturnType<typeof sendHtml>;
}

export interface GameModule<S = Record<string, unknown>> {
  type: string;
  title: string;
  aliases: string[];
  description: string;
  /** Prepare initial state and announce the game. May throw to abort. */
  start(c: GameCtx<S>, starter: { id: bigint; firstName: string }, args: string): Promise<void>;
  onMessage?(c: GameCtx<S>, msg: GameMsg): Promise<boolean>;
  onCallback?(c: GameCtx<S>, userId: bigint, data: string): Promise<string | void>;
  onTimer?(c: GameCtx<S>, action: string, payload?: Record<string, unknown>): Promise<void>;
}

const registry = new Map<string, GameModule<any>>();
export function registerGame(m: GameModule<any>) {
  registry.set(m.type, m);
}
export function findGame(name: string): GameModule<any> | undefined {
  const n = name.toLowerCase();
  return [...registry.values()].find((g) => g.type === n || g.aliases.includes(n));
}
export function allGames() {
  return [...registry.values()];
}

function makeCtx(game: Game): GameCtx<any> {
  const groupId = game.groupId;
  const ctx: GameCtx<any> = {
    game,
    groupId,
    state: game.state as any,
    async save(state) {
      ctx.state = state;
      await prisma.game.update({ where: { id: game.id }, data: { state: state as object } });
    },
    async finish(winnerIds, summaryHtml) {
      await prisma.game.update({
        where: { id: game.id },
        data: { status: "finished", winnerId: winnerIds[0] ?? null, state: ctx.state as object },
      });
      const parts = await prisma.gameParticipant.findMany({ where: { gameId: game.id } });
      for (const p of parts) await addXp(groupId, p.userId, 3, `game:${game.type}`, { gamesPlayed: 1 });
      for (const w of winnerIds) await addXp(groupId, w, 20, `win:${game.type}`, { wins: 1 });
      if (summaryHtml) await sendHtml(groupId, summaryHtml);
    },
    async timer(action, delayMs, payload) {
      await enqueueAi(
        { type: "game_ai", groupId: groupId.toString(), gameId: game.id.toString(), action, payload },
        { delay: delayMs, jobId: `game-${game.id}-${action}-${Date.now()}` },
      );
    },
    async addPoints(userId, points) {
      await prisma.gameParticipant.upsert({
        where: { gameId_userId: { gameId: game.id, userId } },
        create: { gameId: game.id, userId, score: points },
        update: { score: { increment: points } },
      });
    },
    say: (html, opts) => sendHtml(groupId, html, opts),
  };
  return ctx;
}

export async function activeGame(groupId: bigint) {
  return prisma.game.findFirst({ where: { groupId, status: "active" }, orderBy: { createdAt: "desc" } });
}

export async function startGame(groupId: bigint, type: string, starter: { id: bigint; firstName: string }, args = "") {
  const mod = findGame(type);
  if (!mod) throw new Error("unknown game");
  return withLock(`game:${groupId}`, async () => {
    const existing = await activeGame(groupId);
    if (existing) {
      // auto-expire stale games (older than 30 min)
      if (Date.now() - existing.updatedAt.getTime() > 30 * 60_000) {
        await prisma.game.update({ where: { id: existing.id }, data: { status: "cancelled" } });
      } else {
        await sendHtml(groupId, `Hozir <b>${escapeHtml(findGame(existing.type)?.title ?? existing.type)}</b> o'yini ketyapti. Tugatish: /stop`);
        return null;
      }
    }
    const game = await prisma.game.create({ data: { groupId, type: mod.type, state: {}, startedBy: starter.id } });
    const ctx = makeCtx(game);
    try {
      await mod.start(ctx, starter, args);
    } catch (e) {
      logger.warn({ e: (e as Error).message, type }, "game start failed");
      await prisma.game.update({ where: { id: game.id }, data: { status: "cancelled" } });
      await sendHtml(groupId, `O'yinni boshlab bo'lmadi: ${escapeHtml((e as Error).message.slice(0, 120))}`);
      return null;
    }
    return game;
  });
}

export async function stopGame(groupId: bigint) {
  const g = await activeGame(groupId);
  if (!g) return false;
  await prisma.game.update({ where: { id: g.id }, data: { status: "cancelled" } });
  return true;
}

/** Route a group message to the active game. Returns true if the game consumed it. */
export async function gameOnMessage(groupId: bigint, msg: GameMsg): Promise<boolean> {
  const g = await activeGame(groupId);
  if (!g) return false;
  const mod = registry.get(g.type);
  if (!mod?.onMessage) return false;
  return withLock(`game:${groupId}`, async () => {
    const fresh = await prisma.game.findUnique({ where: { id: g.id } });
    if (!fresh || fresh.status !== "active") return false;
    return mod.onMessage!(makeCtx(fresh), msg);
  });
}

export async function gameOnCallback(gameId: bigint, groupId: bigint, userId: bigint, data: string): Promise<string | void> {
  return withLock(`game:${groupId}`, async () => {
    const g = await prisma.game.findUnique({ where: { id: gameId } });
    if (!g || g.groupId !== groupId || g.status !== "active") return "O'yin tugagan";
    const mod = registry.get(g.type);
    return mod?.onCallback?.(makeCtx(g), userId, data);
  });
}

export async function gameOnTimer(gameId: bigint, groupId: bigint, action: string, payload?: Record<string, unknown>) {
  await withLock(`game:${groupId}`, async () => {
    const g = await prisma.game.findUnique({ where: { id: gameId } });
    if (!g || g.groupId !== groupId || g.status !== "active") return;
    const mod = registry.get(g.type);
    await mod?.onTimer?.(makeCtx(g), action, payload);
  });
}

/** Record a vote (unique per voter per game). Returns false if already voted. */
export async function castVote(gameId: bigint, voterId: bigint, choice: string): Promise<boolean> {
  try {
    await prisma.vote.create({ data: { gameId, voterId, choice } });
    return true;
  } catch {
    return false;
  }
}

export async function tallyVotes(gameId: bigint): Promise<Map<string, number>> {
  const votes = await prisma.vote.groupBy({ by: ["choice"], where: { gameId }, _count: { _all: true } });
  return new Map(votes.map((v) => [v.choice, v._count._all]));
}

export async function topScorers(gameId: bigint) {
  const parts = await prisma.gameParticipant.findMany({ where: { gameId }, orderBy: { score: "desc" } });
  const best = parts[0]?.score ?? 0;
  return { parts, winners: best > 0 ? parts.filter((p) => p.score === best).map((p) => p.userId) : [] };
}
