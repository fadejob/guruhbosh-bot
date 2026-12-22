/**
 * Integration tests against the real Postgres + Redis (no Telegram / AI calls).
 * Run: RUN_INTEGRATION=1 npx vitest run tests/integration.test.ts
 * Uses fake negative group ids that are deleted afterwards.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { Message } from "grammy/types";
import { prisma, redis, withLock } from "../src/lib/infra";
import { firstTimeUpdate, ingestGroupMessage } from "../src/modules/telegram/ingest";
import { getMembers, recentMessages, retrieveMemories } from "../src/modules/context/memory";
import { addXp, leaderboard } from "../src/modules/scoring/xp";
import { castVote } from "../src/modules/games/engine";

const RUN = process.env.RUN_INTEGRATION === "1";
const G1 = -999000001n;
const G2 = -999000002n;
const U1 = 999000001;
const U2 = 999000002;
const bot = { id: 1, username: "test_bot" };

function msg(chatId: bigint, id: number, userId: number, name: string, text: string): Message {
  return {
    message_id: id,
    date: Math.floor(Date.now() / 1000),
    chat: { id: Number(chatId), type: "supergroup", title: `test ${chatId}` },
    from: { id: userId, is_bot: false, first_name: name },
    text,
  } as Message;
}

async function cleanup() {
  await prisma.group.deleteMany({ where: { id: { in: [G1, G2] } } });
  await prisma.user.deleteMany({ where: { id: { in: [BigInt(U1), BigInt(U2)] } } });
  await prisma.xpEvent.deleteMany({ where: { groupId: { in: [G1, G2] } } });
  await prisma.userScore.deleteMany({ where: { groupId: { in: [G1, G2] } } });
  await prisma.botEvent.deleteMany({ where: { updateId: { in: [999000001n] } } });
  await redis().del("upd:999000001");
}

describe.skipIf(!RUN)("integration (db + redis)", () => {
  beforeAll(async () => {
    await cleanup();
    // keep the bot quiet for fake groups: activity 0
    for (const g of [G1, G2]) {
      await prisma.group.create({ data: { id: g, title: `test ${g}` } });
      await prisma.groupSettings.create({ data: { groupId: g, activityLevel: 0, autoJokes: false } });
    }
  });
  afterAll(async () => {
    await cleanup();
    await prisma.$disconnect();
    redis().disconnect();
  });

  it("dedupes repeated Telegram updates", async () => {
    expect(await firstTimeUpdate(999000001, "message")).toBe(true);
    expect(await firstTimeUpdate(999000001, "message")).toBe(false);
    await redis().del("upd:999000001"); // even if Redis forgets, DB unique key still dedupes
    expect(await firstTimeUpdate(999000001, "message")).toBe(false);
  });

  it("stores messages and members per group, never mixing groups", async () => {
    await ingestGroupMessage(msg(G1, 1, U1, "Ali", "bugun futbol o'ynaymizmi?"), bot);
    await ingestGroupMessage(msg(G1, 2, U2, "Vali", "men kechikaman"), bot);
    await ingestGroupMessage(msg(G2, 1, U1, "Ali", "ikkinchi guruhdagi maxfiy gap"), bot);
    await ingestGroupMessage(msg(G1, 2, U2, "Vali", "men kechikaman"), bot); // duplicate message id

    const g1 = await recentMessages(G1);
    const g2 = await recentMessages(G2);
    expect(g1.map((m) => m.text)).toEqual(["bugun futbol o'ynaymizmi?", "men kechikaman"]);
    expect(g2.map((m) => m.text)).toEqual(["ikkinchi guruhdagi maxfiy gap"]);
    expect((await getMembers(G1)).map((m) => m.firstName).sort()).toEqual(["Ali", "Vali"]);
    expect((await getMembers(G2)).map((m) => m.firstName)).toEqual(["Ali"]);
  });

  it("ignores messages from bots (no self-reply loops)", async () => {
    const m = msg(G1, 3, U1, "Bot", "salom");
    (m.from as { is_bot: boolean }).is_bot = true;
    const r = await ingestGroupMessage(m, bot);
    expect(r.stored).toBe(false);
  });

  it("redacts personal data before storing", async () => {
    await ingestGroupMessage(msg(G1, 4, U1, "Ali", "mening raqamim +998 90 123 45 67"), bot);
    const row = await prisma.message.findUnique({ where: { groupId_tgMessageId: { groupId: G1, tgMessageId: 4 } } });
    expect(row?.text).not.toContain("123 45 67");
  });

  it("memory retrieval is scoped to the group", async () => {
    const gm = await prisma.groupMemory.create({ data: { groupId: G2, type: "inside_joke", content: "G2 sirli hazil" } });
    await prisma.memoryEmbedding.create({ data: { groupId: G2, groupMemoryId: gm.id, vector: Array(1024).fill(0.03) } });
    const fromG1 = await retrieveMemories(G1, "hazil");
    expect(fromG1.join(" ")).not.toContain("G2 sirli hazil");
  });

  it("xp leaderboards are per group", async () => {
    await addXp(G1, BigInt(U1), 50, "test");
    await addXp(G2, BigInt(U2), 70, "test");
    const lb1 = await leaderboard(G1, "all");
    expect(lb1.find((r) => r.user.id === BigInt(U2))?.xp ?? 0).toBeLessThan(70);
    const week = await leaderboard(G1, "week");
    expect(week[0].user.id).toBe(BigInt(U1));
  });

  it("one vote per voter per game", async () => {
    const game = await prisma.game.create({ data: { groupId: G1, type: "who_more", state: {} } });
    expect(await castVote(game.id, BigInt(U1), "a")).toBe(true);
    expect(await castVote(game.id, BigInt(U1), "b")).toBe(false);
  });

  it("group lock serialises work", async () => {
    const order: number[] = [];
    let second: Promise<void> = Promise.resolve();
    await withLock("test:g", async () => {
      second = withLock("test:g", async () => void order.push(2)); // asks while the first one still holds the lock
      await new Promise((r) => setTimeout(r, 500));
      order.push(1);
    });
    await second;
    expect(order).toEqual([1, 2]);
  });
});
