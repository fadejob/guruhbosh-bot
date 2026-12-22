/** The rival's whole day against the real database in a throwaway group; Telegram is replaced. The parts are independent, PART=1|2|3 with `-t` runs them side by side: RUN_INTEGRATION=1 npx vitest run tests/rival.integration.test.ts */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AiJob } from "../src/queue/queues";

const jobs: AiJob[] = [];
vi.mock("next/server", () => ({ after: (fn: () => unknown) => void pending.push(Promise.resolve().then(fn)) }));
vi.mock("../src/queue/queues", () => ({ enqueueAi: async (j: AiJob) => void jobs.push(j) }));
const pending: Promise<unknown>[] = [];
const settled = async () => {
  while (pending.length) await pending.shift();
};

import { prisma } from "../src/lib/infra";
import { actRoom, joinRoom, tableState } from "../src/modules/arcade/rooms";
import { announceDuel } from "../src/modules/arcade/challenge";
import { closePolls, onPollAnswer, postContest, postPoll } from "../src/modules/polls/polls";
import { isAfraid } from "../src/modules/rival/fear";
import { afterGame, callOut, closeCall, refuse, watched } from "../src/modules/rival/rival";
import { tg } from "../src/modules/telegram/api";

const part = BigInt(process.env.PART ?? 0);
const G = -999000010n - part;
const [ali, vali] = [999000100n + part, 999000200n + part];
const clean = async () => {
  await prisma.group.deleteMany({ where: { id: G } });
  await prisma.user.deleteMany({ where: { id: { in: [ali, vali] } } });
  await prisma.kv.deleteMany({ where: { key: { contains: `:${G}` } } });
};

describe.skipIf(process.env.RUN_INTEGRATION !== "1")("the rival's day (db)", () => {
  const sent: { method: string; text: string; url?: string }[] = [];
  beforeAll(async () => {
    let id = 100;
    tg().config.use(async (_prev, method, payload) => {
      const p = payload as Record<string, any>;
      sent.push({ method, text: p.text ?? p.question ?? "", url: p.reply_markup?.inline_keyboard?.[0]?.[0]?.url });
      const result = method === "getMe" ? { id: 1, is_bot: true, username: "bot" } : method === "stopPoll" ? { options: [{ text: "Ali", voter_count: 2 }, { text: "Vali", voter_count: 0 }] } : { message_id: ++id, poll: { id: `p${id}` } };
      return { ok: true, result } as never;
    });
    await clean();
    await prisma.group.create({ data: { id: G, title: "test", isActive: false, settings: { create: {} } } });
    for (const [id2, firstName] of [[ali, "Ali"], [vali, "Vali"]] as const) await prisma.user.create({ data: { id: id2, firstName, memberships: { create: { groupId: G } } } });
  }, 30_000);
  afterAll(async () => {
    await clean();
    await prisma.$disconnect();
  }, 30_000);
  const last = () => sent.filter((s) => s.method === "sendMessage").at(-1)!;

  it("calls to every game, takes a no, plays at its own table", { timeout: 60_000 }, async () => {
    const games = ["xo_duel", "duel", "checkers", "uno", "pong", "trail", "mafia"];
    expect(await Promise.all(games.map((game) => callOut(G, { userId: ali, game, self: true, replyTo: 5 })))).toEqual(games.map(() => true));
    expect(sent.filter((s) => s.text.includes("Duelga chaqiraman")).length).toBe(7);
    await callOut(G, { userId: ali, game: "checkers" });
    const id = last().url!.split("r_")[1];
    expect(await tableState(id)).toBe("empty");
    const me = { uid: ali.toString(), gid: G.toString(), name: "Ali" };
    await expect(joinRoom({ ...me, uid: vali.toString() }, id)).rejects.toThrow("Zarda");
    expect((await joinRoom(me, id)).seats.length).toBe(2);
    expect((await actRoom(me, id, { type: "start" })).status).toBe("playing");
    await actRoom(me, id, { type: "resign" });
    await settled();
    expect(jobs.at(-1)).toMatchObject({ type: "rival_result", outcome: 1, called: true, game: "checkers" });

    expect(await callOut(G)).toBe(true); // its own idea
    expect(await closeCall(G)).toBe(false); // too early
    const call = JSON.parse((await prisma.kv.findUnique({ where: { key: `rival:call:${G}` } }))!.value as string);
    const uid = BigInt(call.userId);
    const person = { id: uid, firstName: "X", username: null };
    expect(await refuse(G, 5n, call.msg, `rv:no:${uid}`, person)).not.toBe("");
    expect(await refuse(G, uid, call.msg, `rv:no:${uid}`, person)).toBe("");
    expect(sent.some((s) => s.method === "editMessageReplyMarkup")).toBe(true);
  });

  it("hides from whoever has beaten it three times and lets two others play", { timeout: 60_000 }, async () => {
    const beat = async (userId: bigint, n: number) => {
      for (let i = 0; i < n; i++) {
        await prisma.gameResult.create({ data: { groupId: G, userId, game: "pong", points: 5, won: true, solo: true, rival: -1, runKey: `t:${userId}:${i}` } });
        await afterGame(G, { userId, game: "pong", outcome: -1, duel: true });
      }
    };
    await beat(ali, 2);
    expect(await isAfraid(G, ali)).toBe(false);
    await prisma.gameResult.create({ data: { groupId: G, userId: ali, game: "pong", points: 5, won: true, solo: true, rival: -1, runKey: "t:last" } });
    await afterGame(G, { userId: ali, game: "pong", outcome: -1, duel: true });
    expect(await isAfraid(G, ali)).toBe(true);
    expect(last().text).toContain("Ping-pong: Ali yutdi");
    expect(await prisma.scheduledEvent.count({ where: { groupId: G, kind: "rival_duel", runAt: { gt: new Date(Date.now() + 2 * 864e5) } } })).toBe(1);
    await callOut(G, { userId: ali, self: true, replyTo: 9 });
    expect(last().text).toContain("😬");
    await callOut(G, { game: "uno" });
    expect(last().text).toContain("Vali"); // only the other one is left
    await beat(vali, 3);
    await callOut(G);
    expect(last().text).toContain("⚔️ <b>Duel:");
    expect(await announceDuel(G, { pair: [ali, vali], game: "xo_duel" })).toBe(true);
    expect(last().text).toContain("Duel: X-O");
  });

  it("watches, polls and holds a contest", { timeout: 60_000 }, async () => {
    const day = new Date().getUTCHours() >= 3 && new Date().getUTCHours() < 18;
    expect(await watched(G, { game: "uno", winners: [ali.toString()], losers: [vali.toString()] })).toBe(day);
    expect(await watched(G, { game: "uno", winners: [ali.toString()], losers: [vali.toString()] })).toBe(false); // not again so soon
    await postPoll(G);
    await postContest(G);
    expect(await closePolls(G)).toBe(false);
    const q = await prisma.quizQuestion.findFirstOrThrow({ where: { groupId: G } });
    const poll = await prisma.kv.findFirstOrThrow({ where: { key: { startsWith: "poll:p" }, value: q.id.toString() } });
    expect(await onPollAnswer(poll.key.slice(5), ali, q.correct)).toBe(true);
    expect(await onPollAnswer(poll.key.slice(5), ali, 0)).toBe(false);
    const open = await prisma.kv.findUniqueOrThrow({ where: { key: `polls:open:${G}` } });
    await prisma.kv.update({ where: { key: open.key }, data: { value: JSON.stringify(JSON.parse(open.value as string).map((p: object) => ({ ...p, until: 0 }))) } });
    const before = sent.length;
    expect(await closePolls(G)).toBe(true);
    const said = sent.slice(before).filter((s) => s.method === "sendMessage").map((s) => s.text);
    expect(said[0]).toContain("So'rovnoma yopildi");
    expect(said[1]).toContain("Topganlar: ");
    await prisma.kv.delete({ where: { key: poll.key } });
    console.log(sent.filter((s) => s.text).map((s) => s.text).join("\n----\n"));
  });
});
