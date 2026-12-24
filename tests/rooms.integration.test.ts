/** Rules of an announced duel against the real database; nothing is sent to Telegram. Run: RUN_INTEGRATION=1 npx vitest run tests/rooms.integration.test.ts */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "../src/lib/infra";
import { begin, localRules, step, type LocalGame } from "../src/modules/arcade/rules/local";
import { actRoom, createChallenge, createRivalTable, createRoom, joinRoom, leaveRoom, openRooms, playedAlone, waitRoom } from "../src/modules/arcade/rooms";

// messages to the group are work for after the answer: here they are left out
vi.mock("next/server", async (real) => ({ ...(await real<object>()), after: () => undefined }));

const G = -999000003n;
const me = (n: number, name: string) => ({ uid: `99900001${n}`, gid: G.toString(), name });
const [aziz, sherzod, other] = [me(1, "Aziz"), me(2, "Sherzod"), me(3, "Temur")];
const clean = () => prisma.group.deleteMany({ where: { id: G } });

describe.skipIf(process.env.RUN_INTEGRATION !== "1")("announced duel (db)", () => {
  beforeAll(async () => {
    await clean();
    await prisma.group.create({ data: { id: G, title: "test", isActive: false } });
  });
  afterAll(async () => {
    await clean();
    await prisma.$disconnect();
  });

  it("lets only the announced pair play", { timeout: 30_000 }, async () => {
    const id = await createChallenge(G, "checkers", [aziz, sherzod].map((p) => ({ id: p.uid, name: p.name })));
    await expect(joinRoom(other, id)).rejects.toThrow("Aziz va Sherzod");
    expect(await openRooms(G.toString(), aziz.uid)).toEqual([]); // empty tables are not listed

    let room = await joinRoom(sherzod, id);
    expect([room.host, room.max, room.seats.length]).toEqual([sherzod.uid, 2, 1]); // the first to come may start
    await leaveRoom(sherzod, id);
    room = await joinRoom(aziz, id); // still open after the only player left
    expect(room.status).toBe("waiting");
    room = await joinRoom(sherzod, id);
    expect([room.host, room.seats.length]).toEqual([aziz.uid, 2]);
    await expect(actRoom(sherzod, id, { type: "start" })).rejects.toThrow();
    expect((await actRoom(aziz, id, { type: "start" })).status).toBe("playing");
    // nobody else comes in while they play, by no way
    await expect(joinRoom(other, id)).rejects.toThrow("kira olmaydi");
    await expect(waitRoom(id, other, 0, false, new AbortController().signal)).rejects.toThrow("kira olmaydi");
    await expect(actRoom(other, id, { type: "start" })).rejects.toThrow("kira olmaydi");
    expect(await openRooms(G.toString(), other.uid)).toEqual([]);
    expect((await openRooms(G.toString(), aziz.uid)).map((r) => r.id)).toEqual([id]);
  });

  /** A whole trail game against the bot, as the phone would record it. */
  const alone = (name: string): LocalGame => {
    let g = begin({ type: "trail", seed: 7, option: "ipak", began: 1000, seats: [{ id: aziz.uid, name }, { id: "bot1", name: "Zarda", bot: true, level: 1 }] });
    for (let now = 1000; !localRules("trail")!.winners(g.state); ) {
      const mine = g.state.turn === 0;
      now = mine ? now + 5 : Math.max(now, g.state.deadline);
      g = step(g, mine ? [now, aziz.uid, g.state.pick ? { type: "pick", id: "c0" } : { type: "roll" }] : [now, ""]);
    }
    return g;
  };
  const results = () => prisma.gameResult.count({ where: { groupId: G, userId: BigInt(aziz.uid), game: "trail" } });

  it("takes in a game played on the phone once, however often it is sent", { timeout: 30_000 }, async () => {
    await prisma.user.upsert({ where: { id: BigInt(aziz.uid) }, create: { id: BigInt(aziz.uid), firstName: "Aziz" }, update: {} });
    const { tape } = alone(aziz.name);
    const room = await createRoom(aziz, "trail");
    const got = await playedAlone(aziz, room.id, "run-one-0001", tape);
    expect([got.points > 0, got.room?.status, got.room?.seats.length]).toEqual([true, "finished", 2]);
    expect((await playedAlone(aziz, room.id, "run-one-0001", tape)).points).toBe(got.points);
    expect(await results()).toBe(1);
    // the table is gone or a friend sits there: only the result is kept
    await playedAlone(aziz, "", "run-two-0001", tape);
    await playedAlone(aziz, "", "run-two-0001", tape);
    expect(await results()).toBe(2);
    await joinRoom(sherzod, room.id);
    expect((await playedAlone(aziz, room.id, "run-six-0001", tape)).room).toBeNull();
    expect((await joinRoom(aziz, room.id)).seats.map((x) => x.id)).toContain(sherzod.uid);
    await expect(playedAlone(other, "", "run-bad-0001", tape)).rejects.toThrow("Noto'g'ri");
    await expect(playedAlone(aziz, "", "run-bad-0002", { ...tape, steps: tape.steps.slice(0, 3) })).rejects.toThrow("tugamagan");
  });
  it("closes the bot's own call with it", { timeout: 30_000 }, async () => {
    const id = await createRivalTable(G, "trail", { id: aziz.uid, name: aziz.name }, 1);
    await joinRoom(aziz, id);
    expect((await playedAlone(aziz, id, "run-call-001", alone(aziz.name).tape)).room?.status).toBe("finished");
  });
  it("counts a tap once when it is sent again", { timeout: 30_000 }, async () => {
    const room = await createRoom(aziz, "trail");
    await actRoom(aziz, room.id, { type: "bots", bots: 1 }, "k1");
    const a = await actRoom(aziz, room.id, { type: "setup", option: "oy" }, "k2");
    const b = await actRoom(aziz, room.id, { type: "setup", option: "tog" }, "k2");
    expect([a.option, b.option, a.version]).toEqual(["oy", "oy", b.version]);
  });
});
