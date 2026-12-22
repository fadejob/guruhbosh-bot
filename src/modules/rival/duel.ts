/**
 * X-O against the bot in one group message: the board is the message's buttons. The bot announces the rules and rounds
 * and says every move it makes; the shared X-O rules decide who has won.
 */
import { prisma, logger } from "../../lib/infra";
import { kvDel, kvGet, kvSet, rateLimit, withLock } from "../../lib/kv";
import { chooseCell, free, marks, result } from "../arcade/rules/xo";
import { soloLeft } from "../arcade/scores";
import { displayName, escapeHtml, mentionHtml, type MemberRef } from "../mentions/mentions";
import { sendHtml, tg } from "../telegram/api";
import { isAfraid } from "./fear";
import { NOT_FREE, NOT_NOW, NOT_YOURS, TOO_LATE } from "./lines";
import { account, tallyHtml, type Outcome } from "./record";

export interface OpenCall {
  userId: string;
  game: string;
  msg: number;
  /** the table in the web app, when the game is played there */
  room?: string;
  /** ms; an earlier timer must not close a later call */
  at: number;
}
export interface Duel {
  uid: string;
  /** how the person is called and tagged, both already HTML */
  name: string;
  tag: string;
  level: number;
  round: number;
  /** boards won by the bot and by the person */
  wins: [number, number];
  moves: number[];
  begun: boolean;
}
export const ROUNDS = 3;
const KEEP_SEC = 86400;
const POINTS = { "-1": 10, "0": 5, "1": 2 } as const; // by the bot's outcome, as in the web app at the middle level
const SPOTS = ["chap tepa burchakka", "tepa o'rtaga", "o'ng tepa burchakka", "chap yonga", "markazga", "o'ng yonga", "chap past burchakka", "past o'rtaga", "o'ng past burchakka"];
const key = (groupId: bigint, msg: number) => `rival:duel:${groupId}:${msg}`;

type Button = { text: string; data: string };
/** The person plays X in rounds 1 and 3, the bot in round 2; X moves first. */
const mySide = (d: Duel) => (d.round % 2 ? 1 : 0);
const boardWinner = (d: Duel) => result("klassik", d.moves);
/** Nobody can catch up any more, or all rounds were played (pure). */
export const isDecided = (d: Duel) => boardWinner(d) !== null && (Math.max(...d.wins) > ROUNDS / 2 || d.round === ROUNDS);
export const outcomeOf = (d: Duel): Outcome => Math.sign(d.wins[0] - d.wins[1]) as Outcome;

/** Play the bot's move when it is its turn; returns the square (pure except for the choice). */
function reply(d: Duel): number | null {
  if (boardWinner(d) !== null || d.moves.length % 2 !== mySide(d)) return null;
  const cell = chooseCell("klassik", d.moves, d.level);
  d.moves.push(cell);
  return cell;
}
function count(d: Duel) {
  const r = boardWinner(d);
  if (r !== null && r >= 0) d.wins[r === mySide(d) ? 0 : 1]++;
}

export type Press = { type: "go" } | { type: "next" } | { type: "put"; cell: number };
/** One press of a button; null = it changes nothing. Returns the bot's own square, if it moved (pure except for the bot's choice). */
export function press(d: Duel, p: Press): { mine: number | null } | null {
  if (p.type === "go") {
    if (d.begun) return null;
    d.begun = true;
    return { mine: reply(d) };
  }
  if (!d.begun) return null;
  if (p.type === "next") {
    if (boardWinner(d) === null || isDecided(d)) return null;
    d.round++;
    d.moves = [];
    return { mine: reply(d) };
  }
  if (boardWinner(d) !== null || !free("klassik", d.moves).includes(p.cell)) return null;
  d.moves.push(p.cell);
  const mine = reply(d);
  count(d);
  return { mine };
}

/** The message as it looks now (pure). */
export function duelView(d: Duel, mine: number | null): { html: string; keyboard: Button[][] } {
  const r = boardWinner(d);
  const [x, o] = marks("klassik", d.moves);
  const grid = [0, 3, 6].map((row) => [0, 1, 2].map((c) => ({ text: x.includes(row + c) ? "❌" : o.includes(row + c) ? "⭕" : "·", data: `rv:c:${row + c}` })));
  const moved = mine === null ? "" : `Men ${SPOTS[mine]} qo'ydim. `;
  const now =
    r === null
      ? `${moved}Navbat senda, ${d.tag}. Belging ${mySide(d) ? "❌" : "⭕"}`
      : `${moved}${r < 0 ? "Raund durang." : r === mySide(d) ? "Bu raund meniki 😈" : `Bu raund ${d.name} hisobiga. Hali tugagani yo'q!`}`;
  const over = isDecided(d);
  const html = `⚔️ <b>X-O dueli: men va ${d.name}</b>\n${over ? "Duel tugadi" : `Raund ${d.round}/${ROUNDS}`}, hisob: men ${d.wins[0]}, ${d.name} ${d.wins[1]}\n\n${now}`;
  return { html, keyboard: r !== null && !over ? [...grid, [{ text: "Keyingi raund", data: "rv:next" }]] : grid };
}

const RULE = `Qoida: X-O, ${ROUNDS} raund, uchta belgini bir qatorga qo'ygan raundni oladi. Birinchi yurish galma-gal, boshida senda.`;

/** Post the challenge with its rules; the duel begins when the person accepts. Returns the message id. */
export async function openDuel(groupId: bigint, p: MemberRef, o: { intro?: string; tally: string; level: number; replyTo?: number }): Promise<number> {
  const d: Duel = { uid: p.id.toString(), name: escapeHtml(displayName(p)), tag: mentionHtml(p), level: o.level, round: 1, wins: [0, 0], moves: [], begun: !o.intro };
  if (!o.intro) {
    const v = duelView(d, null); // a rematch the person asked for starts at once
    const m = await sendHtml(groupId, v.html, { keyboard: v.keyboard, plainForLog: `[X-O dueli: men va ${displayName(p)}]` });
    await kvSet(key(groupId, m.message_id), JSON.stringify(d), KEEP_SEC);
    return m.message_id;
  }
  const m = await sendHtml(groupId, `😈 <b>Duelga chaqiraman: X-O</b>\n\n${o.intro}\n\n${RULE}${o.replyTo ? "" : " Ikki soat kutaman."}${o.tally ? `\n${o.tally}` : ""}`, { replyTo: o.replyTo, keyboard: [[{ text: "Qabul qildim", data: "rv:go" }, noThanks(p.id)]] });
  await kvSet(key(groupId, m.message_id), JSON.stringify(d), KEEP_SEC);
  return m.message_id;
}

export const noThanks = (userId: bigint): Button => ({ text: "Istamayman", data: `rv:no:${userId}` });
export const dropDuel = (groupId: bigint, msg: number) => kvDel(key(groupId, msg));

/** Accepted, but never played to its end. */
export async function isUnfinished(groupId: bigint, msg: number): Promise<boolean> {
  const raw = await kvGet(key(groupId, msg));
  return !!raw && (JSON.parse(raw) as Duel).begun;
}

/** Write the finished duel down; the points obey the daily limit of games against the bot. */
async function save(groupId: bigint, d: Duel, msg: number): Promise<Outcome> {
  const outcome = outcomeOf(d);
  const points = Math.min(POINTS[`${outcome}`], await soloLeft(groupId, BigInt(d.uid)));
  await prisma.gameResult.createMany({ data: { groupId, userId: BigInt(d.uid), game: "xo_duel", points, won: outcome < 0, solo: true, rival: outcome, runKey: `v:${groupId}:${msg}` }, skipDuplicates: true });
  return outcome;
}

export interface Pressed {
  /** pop-up text; empty = nothing to say */
  text: string;
  finished?: { userId: bigint; outcome: Outcome };
}
/** A button under a duel message was pressed. `data`: rv:go | rv:next | rv:c:<cell> | rv:new:<user id>. */
export async function onPress(groupId: bigint, userId: bigint, msg: number, data: string, person: MemberRef): Promise<Pressed> {
  if (data.startsWith("rv:new:")) {
    if (data.slice(7) !== userId.toString()) return { text: NOT_YOURS };
    if (await isAfraid(groupId, userId)) return { text: NOT_NOW };
    if (!(await rateLimit(`rival:new:${groupId}:${userId}`, 6, 3600))) return { text: "Bir soatga yetarli. Nafas ol, keyin kelasan" };
    const a = await account(groupId, userId);
    await openDuel(groupId, person, { tally: tallyHtml(a, escapeHtml(displayName(person))), level: a.streak >= 2 ? 2 : 1 });
    return { text: "" };
  }
  return withLock(
    `duel:${groupId}:${msg}`,
    async () => {
      const raw = await kvGet(key(groupId, msg));
      if (!raw) return { text: TOO_LATE };
      const d = JSON.parse(raw) as Duel;
      if (d.uid !== userId.toString()) return { text: NOT_YOURS };
      const p: Press = data === "rv:go" ? { type: "go" } : data === "rv:next" ? { type: "next" } : { type: "put", cell: Number(data.slice(5)) };
      const done = press(d, p);
      if (!done) return { text: p.type === "put" && boardWinner(d) === null ? NOT_FREE : "" };
      const v = duelView(d, done.mine);
      const over = isDecided(d);
      const finished = over ? { userId, outcome: await save(groupId, d, msg) } : undefined;
      await (over ? kvDel(key(groupId, msg)) : kvSet(key(groupId, msg), JSON.stringify(d), KEEP_SEC));
      await tg()
        .editMessageText(groupId.toString(), msg, v.html, { parse_mode: "HTML", reply_markup: { inline_keyboard: v.keyboard.map((row) => row.map((b) => ({ text: b.text, callback_data: b.data }))) } })
        .catch((e) => logger.warn({ e: (e as Error).message }, "duel board not updated"));
      return { text: "", finished };
    },
    { ttlMs: 20_000, waitMs: 8_000 },
  );
}
