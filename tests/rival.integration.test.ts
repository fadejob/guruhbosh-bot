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
import { afterGame, callOut, closeCall, openTable, refuse, watched } from "../src/modules/rival/rival";
import { tg } from "../src/modules/telegram/api";
import { ingestGroupMessage } from "../src/modules/telegram/ingest";

const part = BigInt(process.env.PART ?? 0);
const G = -999000010n - part;
const [ali, vali] = [999000100n + part, 999000200n + part];
const clean = async () => {
  await prisma.group.deleteMany({ where: { id: G } });
  await prisma.user.deleteMany({ where: { id: { in: [ali, vali] } } });
  await prisma.kv.deleteMany({ where: { key: { contains: `:${G}` } } });
  await prisma.rateHit.deleteMany({ where: { key: { contains: `:${G}` } } });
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
    const games = ["xo", "duel", "checkers", "uno", "pong", "trail", "mafia"];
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

    for (const [game, seats] of [["detective", 1], ["escape", 1], ["mafia", 2], ["uno", 2]] as const) {
      expect(await openTable(G, { game, userId: ali, others: [vali], replyTo: 7 })).toBe(true);
      expect(last().text).toContain("chorlayapti");
      expect((await joinRoom({ ...me, uid: vali.toString(), name: "Vali" }, last().url!.split("r_")[1])).seats.length).toBe(seats);
    }

    expect(await callOut(G)).toBe(true); // its own idea
    expect(await closeCall(G)).toBe(false); // too early
    const call = JSON.parse((await prisma.kv.findUnique({ where: { key: `rival:call:${G}` } }))!.value as string);
    const uid = BigInt(call.userId);
    const person = { id: uid, firstName: "X", username: null };
    expect(await refuse(G, 5n, call.msg, `rv:no:${uid}`, person)).not.toBe("");
    expect(await refuse(G, uid, call.msg, `rv:no:${uid}`, person)).toBe("");
    expect(sent.some((s) => s.method === "editMessageReplyMarkup")).toBe(true);
  });

  it("never backs out, however often it loses", { timeout: 60_000 }, async () => {
    for (let i = 0; i < 5; i++) {
      await prisma.gameResult.create({ data: { groupId: G, userId: ali, game: "pong", points: 5, won: true, solo: true, rival: -1, runKey: `t:${ali}:${i}` } });
      await afterGame(G, { userId: ali, game: "pong", outcome: -1, duel: true });
      expect(last().text).toContain("Ping-pong: Ali yutdi");
      expect(last().url).toBeTruthy(); // the next game is always offered
    }
    for (const self of [true, false]) {
      await callOut(G, { userId: ali, game: "xo", self, replyTo: 9 });
      expect(last().text).toContain("Duelga chaqiraman: X-O");
    }
    expect(await announceDuel(G, { pair: [ali, vali], game: "xo" })).toBe(true);
    expect(last().text).toContain("Duel: X-O");
  });

  it("gives what the chat asks for", { timeout: 60_000 }, async () => {
    await prisma.groupSettings.update({ where: { groupId: G }, data: { chatStart: 0, chatEnd: 1440, userPerMinute: 30, groupPerMinute: 60 } });
    let n = 5000;
    const say = async (text: string, reply?: object) => {
      jobs.length = 0;
      const chat = { id: Number(G), type: "supergroup", title: "test" };
      await ingestGroupMessage({ message_id: ++n, date: 0, chat, from: { id: Number(ali), is_bot: false, first_name: "Ali" }, text, ...reply } as never, { id: 1, username: "bot" });
      return jobs.filter((j) => j.type !== "summarize")[0] as Record<string, unknown> | undefined;
    };
    const [a, v] = [ali.toString(), vali.toString()];
    expect(await say("Zarda, uno och")).toMatchObject({ type: "rival_duel", game: "uno", userId: a, self: true });
    expect(await say("Zarda detektiv o'ynaymiz")).toMatchObject({ type: "table", game: "detective", userId: a });
    expect(await say("Vali, shashka o'ynaymizmi?")).toMatchObject({ type: "duel", game: "checkers", pair: [a, v] });
    expect(await say("x-o o'ynaymizmi", { reply_to_message: { message_id: 1, from: { id: Number(vali), is_bot: false } } })).toMatchObject({ type: "duel", game: "xo", pair: [a, v] });
    expect(await say("kim uno o'ynaydi?")).toMatchObject({ type: "table", game: "uno" });
    expect(await say("latifa ayt")).toMatchObject({ type: "joke" });
    expect(await say("Zarda bitta video")).toMatchObject({ type: "video" });
    expect(await say("Vali video tashla")).toBeUndefined();
    expect(await say("kecha uno o'ynadik")).toBeUndefined();
    await prisma.sentVideo.create({ data: { groupId: G, channel: "c", postId: 1, tgMessageId: 77, topics: [] } });
    expect(await say("yana bitta", { reply_to_message: { message_id: 77, from: { id: 1, is_bot: true } } })).toMatchObject({ type: "video" });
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
