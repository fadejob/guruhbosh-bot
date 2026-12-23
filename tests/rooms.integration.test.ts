/** Rules of an announced duel against the real database; nothing is sent to Telegram. Run: RUN_INTEGRATION=1 npx vitest run tests/rooms.integration.test.ts */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/infra";
import { actRoom, createChallenge, joinRoom, leaveRoom, openRooms, waitRoom } from "../src/modules/arcade/rooms";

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
});
