/**
 * Multiplayer tables. State lives in one JSON row; `version` gives optimistic locking (no lock server).
 * A change reaches the other phones three ways, fastest first: Supabase Realtime (see live.ts), a ring to everybody
 * waiting through this same instance, and the small version query of `waitRoom`, which alone is always enough.
 * Nothing runs in the background: whoever is waiting also plays the overdue step when a deadline passes.
 */
import { createHash, randomBytes } from "node:crypto";
import type { GameRoom, Prisma } from "@prisma/client";
import { after } from "next/server";
import { prisma, logger } from "../../lib/infra";
import { rateLimit } from "../../lib/kv";
import { escapeHtml } from "../mentions/mentions";
import { botInfo, sendHtml, tg } from "../telegram/api";
import { PlayError, type Me } from "./auth";
import { resultHtml } from "./host";
import { broadcast, liveChannel } from "./live";
import type { Outcome } from "../rival/record";
import { HOSTED, roomPoints, soloLeft, tellRival, tellWatcher } from "./scores";
import { checkers } from "./rules/checkers";
import { interview } from "./cases/interview";
import { type DetectiveState, closeTurn, detective, openTurn } from "./rules/detective";
import { type EscapeState, escape, unpackScore } from "./rules/escape";
import { askOrion, closeAsk, openAsk, putQuestion } from "./escape/orion";
import { duel } from "./rules/jump";
import { pongduel } from "./rules/pongduel";
import { mafia } from "./rules/mafia";
import { type RoomGame, type Rules, type Seat, BOT_ID, BOT_NAME, RuleError, withBots } from "./rules/types";
import { type Tape, localRules, replayTape } from "./rules/local";
import { trail } from "./rules/trail";
import { uno } from "./rules/uno";
import { xo } from "./rules/xo";

const RULES: Record<RoomGame, Rules<any>> = { uno, mafia, checkers, duel, trail, xo, detective, escape, pongduel };
export const TITLES: Record<RoomGame, string> = { uno: "UNO", mafia: "Mafiya", checkers: "Shashka", duel: "Sakrash dueli", trail: "Xodilka", xo: "X-O", detective: "Detektiv", escape: "Escape Room", pongduel: "Ping-pong dueli" };

const WAIT_MS = 25_000;
const POLL_MS = 250;
const LIVE_POLL_MS = 2_000; // phones with a live channel only need the poll as a safety net
const IDLE_MS = 20 * 60_000; // a table nobody touched for this long is not offered any more

interface RoomState {
  seats: Seat[];
  round: number;
  game: { deadline: number; seats: Seat[] } | null;
  award: Record<string, number> | null;
  /** the board or mode the host chose */
  option?: string;
  /** an announced duel: only these two may come in, not even to watch, and the table waits for them even when empty */
  pair?: { id: string; name: string }[];
  /** the bot has called this game itself and sits at the table */
  called?: boolean;
  /** who has said they are ready, at games that ask for it */
  ready?: string[];
  /** the last actions and phone-played games already taken in: a phone on a bad line sends again what it got no answer to */
  seen?: string[];
}
const stateOf = (r: GameRoom) => r.state as unknown as RoomState;
/** Notes the key; false = this very thing has already been done. */
function firstTime(st: RoomState, key: string): boolean {
  if (st.seen?.includes(key)) return false;
  st.seen = [...(st.seen ?? []), key].slice(-40);
  return true;
}
const people = (seats: Seat[]) => seats.filter((s) => !s.bot);
/** Six digits to say aloud; worked out from the id, so nothing is stored. */
const codeOf = (id: string) => String(100_000 + (createHash("sha256").update(id).digest().readUInt32BE(0) % 900_000));

// ---- what this instance already knows ----
/** Newest row seen per table. Only a head start: every write still checks the version in the database. */
const rows = new Map<string, GameRoom>();
const bells = new Map<string, Set<() => void>>();

function remember(r: GameRoom): GameRoom {
  if (rows.size > 200) rows.clear();
  if ((rows.get(r.id)?.version ?? 0) < r.version) rows.set(r.id, r);
  for (const ring of [...(bells.get(r.id) ?? [])]) ring();
  return r;
}

/** Sleep until the table changes here, the time is up or the phone hangs up. */
function pause(id: string, ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const set = bells.get(id) ?? new Set();
    bells.set(id, set);
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      set.delete(done);
      if (!set.size && bells.get(id) === set) bells.delete(id);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done);
    set.add(done);
  });
}

/** Send every seated person their own view right away. */
function publish(r: GameRoom) {
  const st = stateOf(r);
  const ids = new Set([...people(st.seats), ...people(st.game?.seats ?? [])].map((s) => s.id));
  const messages = [...ids].flatMap((uid) => {
    const topic = liveChannel(r.id, uid);
    return topic ? [{ topic, payload: view(r, uid) }] : [];
  });
  if (messages.length) after(broadcast(messages)); // already on its way; `after` only keeps the function alive for it
}

// ---- reading ----
type Peek = { version: number; deadlineAt: Date | null; status: string } | null;
const peeks = new Map<string, { at: number; p: Promise<Peek> }>();
/** Everybody waiting on one table through this instance shares one tiny query. */
function peek(id: string): Promise<Peek> {
  const hit = peeks.get(id);
  if (hit && Date.now() - hit.at < POLL_MS - 50) return hit.p;
  if (peeks.size > 200) peeks.clear();
  const p = prisma.gameRoom.findUnique({ where: { id }, select: { version: true, deadlineAt: true, status: true } });
  peeks.set(id, { at: Date.now(), p });
  return p;
}

function view(r: GameRoom, uid: string) {
  const st = stateOf(r);
  const rules = RULES[r.type as RoomGame];
  return {
    id: r.id,
    type: r.type,
    status: r.status,
    version: r.version,
    host: r.hostId.toString(),
    seats: st.seats.map((s) => ({ id: s.id, name: s.name, bot: !!s.bot, level: s.level })),
    min: rules.min,
    max: st.pair?.length ?? rules.max,
    bots: rules.bots && !st.pair, // a called duel is between these two
    option: st.option ?? rules.options?.[0] ?? null,
    game: st.game ? rules.view(st.game, uid) : null,
    winners: st.game ? rules.winners(st.game) : null,
    award: st.award,
    ready: rules.ready ? [...(st.ready ?? []), ...st.seats.filter((s) => s.bot).map((s) => s.id)] : null,
    code: codeOf(r.id),
    channel: st.seats.some((s) => s.id === uid) ? liveChannel(r.id, uid) : null,
    /** ping-pong: the channel the two phones share for the rally itself */
    duo: r.type === "pongduel" && st.seats.some((s) => s.id === uid) ? liveChannel(r.id, "duo") : null,
    now: Date.now(),
  };
}
export type RoomView = ReturnType<typeof view>;

/** The row, if this person may see it. */
function allowed(r: GameRoom | null, me?: Me): GameRoom {
  if (!r || (me && (r.groupId !== BigInt(me.gid) || r.status === "closed"))) throw new PlayError("Bu o'yin yopilgan", 404);
  const { pair } = stateOf(r);
  if (me && pair && !pair.some((p) => p.id === me.uid)) throw new PlayError(`Bu duel faqat ${pair.map((p) => p.name).join(" va ")} uchun. Chaqirilmagan odam kira olmaydi`, 403);
  return r;
}
async function load(id: string, me?: Me): Promise<GameRoom> {
  return remember(allowed(await prisma.gameRoom.findUnique({ where: { id } }), me));
}

export async function waitRoom(id: string, me: Me, known: number, live: boolean, signal: AbortSignal): Promise<RoomView | null> {
  const until = Date.now() + WAIT_MS;
  let first = true;
  while (!signal.aborted) {
    const near = rows.get(id);
    if (near && near.version > known) return view(allowed(near, me), me.uid);
    const p = await peek(id);
    if (!p) throw new PlayError("Bu o'yin yopilgan", 404);
    const due = p.status === "playing" && p.deadlineAt ? p.deadlineAt.getTime() - Date.now() : Infinity;
    // the group is checked once per request even when nothing is new
    const r = due <= 0 ? await runOverdue(id) : p.version !== known || first ? await load(id, me) : null;
    if (r && r.version !== known) return view(allowed(r, me), me.uid);
    first = false;
    const left = until - Date.now();
    if (left <= 0) return null;
    await pause(id, Math.min(live ? LIVE_POLL_MS : POLL_MS, due > 0 ? due : POLL_MS, left), signal);
  }
  return null;
}

// ---- writing ----
type Change = { status?: string; hostId?: bigint };

/** Read, change a copy, write if nobody was faster; otherwise start over. `fn` returns false when there is nothing to do. */
async function mutate(id: string, fn: (st: RoomState, r: GameRoom) => Change | false | void, me?: Me): Promise<GameRoom> {
  for (let i = 0; i < 8; i++) {
    // The first try trusts the remembered row and saves a query; only a fresh row may say no.
    const known = i === 0 ? rows.get(id) : undefined;
    const r = known ? allowed(known, me) : await load(id, me);
    const st = structuredClone(stateOf(r));
    let change: Change | false | void;
    try {
      change = fn(st, r);
    } catch (e) {
      if (!known) throw e;
      change = false;
    }
    if (change === false) {
      if (!known) return r;
      rows.delete(id);
      continue;
    }
    const next = { ...r, ...change } as GameRoom;
    const winners = next.status === "playing" && st.game ? RULES[r.type as RoomGame].winners(st.game) : null;
    if (winners) {
      next.status = "finished";
      st.award = await awards(r, st, winners);
    }
    next.deadlineAt = next.status === "playing" && st.game?.deadline ? new Date(st.game.deadline) : null;
    next.version = r.version + 1;
    next.state = st as unknown as Prisma.JsonValue;
    const done = await prisma.gameRoom.updateMany({
      where: { id, version: r.version },
      data: { status: next.status, hostId: next.hostId, deadlineAt: next.deadlineAt, version: next.version, state: st as unknown as Prisma.InputJsonValue },
    });
    peeks.delete(id);
    if (!done.count) {
      rows.delete(id);
      continue;
    }
    remember(next);
    publish(next);
    if (winners) await settle(next, st, winners);
    return next;
  }
  throw new PlayError("Band, yana bir bor bosing", 409);
}

const steps = new Map<string, Promise<GameRoom | null>>();
/** Everybody waiting here notices the deadline at the same moment; one of them is enough. */
function runOverdue(id: string): Promise<GameRoom | null> {
  const running = steps.get(id);
  if (running) return running;
  const p = overdue(id).finally(() => steps.delete(id));
  steps.set(id, p);
  return p;
}
const overdue = (id: string) =>
  mutate(id, (st, r) => {
    const now = Date.now();
    if (r.status !== "playing" || !st.game?.deadline || st.game.deadline > now) return false;
    RULES[r.type as RoomGame].tick(st.game, now);
  }).catch((e) => {
    logger.warn({ e: (e as Error).message, room: id }, "room step failed");
    return null;
  });

async function awards(r: GameRoom, st: RoomState, winners: string[]): Promise<Record<string, number>> {
  const players = people(st.game!.seats);
  const out: Record<string, number> = {};
  for (const p of players) {
    const pts = roomPoints(r.type as RoomGame, winners.includes(p.id), !winners.length, st.game!.seats.length, players.length);
    out[p.id] = players.length > 1 ? pts : Math.min(pts, await soloLeft(r.groupId, BigInt(p.id)));
  }
  return out;
}

/** How a table with the bot at it ended between the bot and each person; people who neither beat it nor lost to it are left out (pure). */
export function rivals(seats: Seat[], winners: string[]): Record<string, Outcome> {
  if (!seats.some((s) => s.id === BOT_ID)) return {};
  const botWon = winners.includes(BOT_ID);
  const list = people(seats).flatMap((p): [string, Outcome][] => (!winners.length ? [[p.id, 0]] : winners.includes(p.id) === botWon ? [] : [[p.id, botWon ? 1 : -1]]));
  return Object.fromEntries(list);
}

async function settle(r: GameRoom, st: RoomState, winners: string[]) {
  const award = st.award!;
  const ids = Object.keys(award);
  const against = r.type === "escape" ? {} : rivals(st.game!.seats, winners); // in there the bot is a teammate
  const hosted = !!st.pair && !st.called && st.round === 1;
  await prisma.gameResult
    .createMany({
      data: ids.map((id) => ({ groupId: r.groupId, userId: BigInt(id), game: r.type, points: award[id], score: RULES[r.type as RoomGame].score?.(st.game, id) ?? 0, won: winners.includes(id), solo: ids.length < 2, rival: against[id] ?? null, runKey: `${r.id}:${st.round}${hosted ? HOSTED : ""}` })),
      skipDuplicates: true,
    })
    .catch((e) => logger.error({ e: (e as Error).message, room: r.id }, "game result not saved"));
  const met = Object.entries(against);
  const called = !!st.called && st.round === 1; // the bot itself has asked for this game
  if (met.length) {
    const [uid, outcome] = met[Math.floor(Math.random() * met.length)]; // one person is enough to tease
    tellRival(r.groupId, BigInt(uid), r.type, outcome, `${r.id}-${st.round}`, called);
  } else if (!hosted && ids.length > 1 && r.type !== "escape") tellWatcher(r.groupId, r.type, winners, ids.filter((id) => !winners.includes(id)), `${r.id}-${st.round}`); // the host has its own word on an announced duel
  const names = winners.map((id) => st.game!.seats.find((s) => s.id === id)?.name ?? "?");
  const text = names.length && r.type === "escape"
    ? `🔓 <b>${TITLES.escape}</b>: ${escapeHtml(names.join(", "))} ${unpackScore(RULES.escape.score!(st.game, winners[0])).total} ball bilan chiqib ketdi`
    : names.length
    ? `🏆 <b>${TITLES[r.type as RoomGame]}</b>: ${escapeHtml(names.join(", "))} yutdi`
    : r.type === "detective"
      ? `🔍 <b>${TITLES.detective}</b>: ish ochilmay qoldi`
      : r.type === "escape"
        ? `🔒 <b>${TITLES.escape}</b>: jamoa vaqtida chiqolmadi`
        : `🤝 <b>${TITLES[r.type as RoomGame]}</b>: durang`;
  inBackground(async () => {
    const msg = await inviteOf(r.id);
    if (msg) await editInvite(r, msg, text, "Yana o'ynash");
    if (!hosted) return; // the host closes the announced duel once; rematches only change the message above
    const [first, second] = [...st.pair!].sort((a, b) => Number(winners.includes(b.id)) - Number(winners.includes(a.id)));
    await sendHtml(r.groupId, resultHtml(TITLES[r.type as RoomGame], first.name, second.name, winners.length !== 1), { replyTo: msg ?? undefined });
  });
}

// ---- the message in the group ----
const inBackground = (fn: () => Promise<unknown>) => after(() => fn().catch((e) => logger.warn({ e: (e as Error).message }, "invite message failed")));
export const roomUrl = async (id: string) => `https://t.me/${(await botInfo()).username}?startapp=r_${id}`;
const roomButton = async (id: string, text: string) => ({ inline_keyboard: [[{ text, url: await roomUrl(id) }]] });

async function postInvite(r: GameRoom, name: string) {
  if (!(await rateLimit(`invite:${r.groupId}:${r.hostId}`, 5, 900))) return;
  const m = await tg().sendMessage(r.groupId.toString(), `🎮 <b>${escapeHtml(name)}</b> ${TITLES[r.type as RoomGame]} ochdi, kim qo'shiladi?`, {
    parse_mode: "HTML",
    disable_notification: true,
    reply_markup: await roomButton(r.id, "Qo'shilish"),
  });
  await prisma.gameRoom.update({ where: { id: r.id }, data: { inviteMsgId: m.message_id } });
}
/** Read fresh: the message is posted after the table is made, so a remembered row may not know it. */
const inviteOf = async (id: string) => (await prisma.gameRoom.findUnique({ where: { id }, select: { inviteMsgId: true } }))?.inviteMsgId ?? null;
async function editInvite(r: GameRoom, msg: number, html: string, button: string) {
  await tg().editMessageText(r.groupId.toString(), msg, html, { parse_mode: "HTML", reply_markup: await roomButton(r.id, button) });
}

// ---- what a player can do ----
const optionOf = (rules: Rules<any>, x: unknown) => rules.options?.find((o) => o === x);
export async function createRoom(me: Me, type: string, option?: string, rival = false): Promise<RoomView> {
  if (!(type in RULES)) throw new PlayError("Bunday o'yin yo'q");
  const uid = BigInt(me.uid);
  const old = await prisma.gameRoom.findMany({ where: { groupId: BigInt(me.gid), hostId: uid, status: "waiting" } });
  await Promise.all(old.map((r) => leaveRoom(me, r.id)));
  const seats: Seat[] = [{ id: me.uid, name: me.name }];
  const state: RoomState = { seats: rival && RULES[type as RoomGame].bots ? withBots(seats, 1, RULES[type as RoomGame].max) : seats, round: 0, game: null, award: null, option: optionOf(RULES[type as RoomGame], option) };
  const r = await prisma.gameRoom.create({
    data: { id: randomBytes(8).toString("base64url"), groupId: BigInt(me.gid), type, hostId: uid, state: state as unknown as Prisma.InputJsonValue },
  });
  inBackground(() => postInvite(r, me.name));
  return view(remember(r), me.uid);
}

/** A table for two chosen people; the caller posts the announcement and then links it with `linkInvite`. */
export async function createChallenge(groupId: bigint, type: RoomGame, pair: { id: string; name: string }[]): Promise<string> {
  return newTable(groupId, type, pair[0].id, { seats: [], round: 0, game: null, award: null, pair });
}
/** The bot sits down and waits for one person; at a game for many the other seats stay open for everybody. */
export async function createRivalTable(groupId: bigint, type: RoomGame, person: { id: string; name: string }, level: number): Promise<string> {
  const bot: Seat = { id: BOT_ID, name: BOT_NAME, bot: true, level };
  const pair = RULES[type].min > 2 ? undefined : [person, { id: BOT_ID, name: BOT_NAME }];
  return newTable(groupId, type, person.id, { seats: [bot], round: 0, game: null, award: null, pair, called: true });
}
/** A table somebody has asked for in the chat: anybody of the group may sit down, the bot already has where it can play. */
export const createOpenTable = (groupId: bigint, type: RoomGame, host: bigint): Promise<string> =>
  newTable(groupId, type, host.toString(), { seats: RULES[type].bots ? [{ id: BOT_ID, name: BOT_NAME, bot: true, level: 1 }] : [], round: 0, game: null, award: null });
export const takesBots = (type: RoomGame): boolean => !!RULES[type].bots;
export const seatsOf = (type: RoomGame): string => `${RULES[type].min}-${RULES[type].max} kishi`;
async function newTable(groupId: bigint, type: RoomGame, host: string, state: RoomState): Promise<string> {
  const r = await prisma.gameRoom.create({
    data: { id: randomBytes(8).toString("base64url"), groupId, type, hostId: BigInt(host), state: state as unknown as Prisma.InputJsonValue },
  });
  return r.id;
}
/** Who has come to an announced table; null = it has already been played or is gone. */
export async function challengeAt(id: string): Promise<{ pair: string[]; here: string[]; inviteMsgId: number | null } | null> {
  const r = await prisma.gameRoom.findUnique({ where: { id } });
  const st = r && stateOf(r);
  return r?.status === "waiting" && st?.pair && !st.round ? { pair: st.pair.map((p) => p.id), here: st.seats.map((s) => s.id), inviteMsgId: r.inviteMsgId } : null;
}
/** Whether anybody came to a table the bot had called to. */
export async function tableState(id: string): Promise<"empty" | "playing" | "over"> {
  const r = await prisma.gameRoom.findUnique({ where: { id } });
  if (!r || r.status === "closed") return "over";
  const st = stateOf(r);
  if (r.status === "waiting" && !st.round) return people(st.seats).length ? "playing" : "empty"; // sitting there already is coming
  return r.status === "playing" ? "playing" : "over";
}
export const linkInvite = (id: string, inviteMsgId: number) => prisma.gameRoom.update({ where: { id }, data: { inviteMsgId } });
export const dropRoom = (id: string) => prisma.gameRoom.deleteMany({ where: { id } });

export async function joinRoom(me: Me, id: string): Promise<RoomView> {
  const r = await mutate(id, (st, room) => {
    if (st.seats.some((s) => s.id === me.uid)) return false;
    if (room.status === "playing") return false; // watches until the round ends
    const max = st.pair?.length ?? RULES[room.type as RoomGame].max;
    if (st.seats.length >= max) {
      const bot = st.seats.findLastIndex((s) => s.bot);
      if (bot < 0) throw new PlayError("Joy qolmagan");
      st.seats.splice(bot, 1);
    }
    st.seats.push({ id: me.uid, name: me.name });
    const host = st.seats.some((s) => s.id === room.hostId.toString()) ? {} : { hostId: BigInt(me.uid) }; // the announced host is not here yet
    // live ping-pong begins the moment the second player sits down: nobody has to press anything
    if (room.type === "pongduel" && people(st.seats).length === 2) {
      st.round++;
      st.award = null;
      st.ready = [];
      st.game = pongduel.start(st.seats.map((s) => ({ id: s.id, name: s.name })), Date.now());
      return { ...host, status: "playing" };
    }
    if (host.hostId) return host;
  }, me);
  return view(r, me.uid);
}

export async function leaveRoom(me: Me, id: string): Promise<void> {
  const r = await mutate(id, (st, room) => {
    if (!st.seats.some((s) => s.id === me.uid)) return false;
    st.seats = st.seats.filter((s) => s.id !== me.uid);
    st.ready = st.ready?.filter((id) => id !== me.uid);
    if (room.status === "playing" && st.game) {
      if (room.type === "checkers" || room.type === "xo" || room.type === "pongduel") RULES[room.type].act(st.game, me.uid, { type: "resign" }, Date.now());
      else if (room.type === "duel") duel.act(st.game as never, me.uid, { type: "run", holds: [], done: true }, Date.now());
      else {
        const seat = st.game.seats.find((s) => s.id === me.uid);
        if (seat) seat.missed = 99; // the computer plays on
      }
    }
    const next = people(st.seats)[0];
    return next ? (room.hostId === BigInt(me.uid) ? { hostId: BigInt(next.id) } : {}) : (st.pair || st.called) && room.status !== "playing" ? {} : { status: "closed" };
  }, me);
  if (r.status !== "closed" || stateOf(r).round) return;
  inBackground(async () => {
    const msg = await inviteOf(r.id);
    if (msg) await tg().deleteMessage(r.groupId.toString(), msg);
  });
}

/** `key` names this one tap: when it comes again after a lost answer, nothing happens twice. */
export async function actRoom(me: Me, id: string, action: Record<string, unknown>, key?: string): Promise<RoomView> {
  const r = await mutate(id, (st, room) => {
    if (key && !firstTime(st, `${me.uid}:${key}`)) return false;
    const rules = RULES[room.type as RoomGame];
    const host = room.hostId === BigInt(me.uid);
    if (action.type === "ready" && rules.ready) {
      if (room.status === "playing" || !st.seats.some((s) => s.id === me.uid)) return false;
      st.ready = [...(st.ready ?? []).filter((x) => x !== me.uid), ...(action.on === true ? [me.uid] : [])];
      return;
    }
    if (action.type === "start" || action.type === "bots" || action.type === "setup") {
      if (!host) throw new PlayError("Buni o'yinni ochgan odam qiladi");
      if (room.status === "playing") return false;
      st.option = optionOf(rules, action.option) ?? st.option;
      if (action.type === "setup") return;
      if (rules.bots && !st.pair) {
        const now = st.seats.length - people(st.seats).length;
        const least = action.type === "start" ? rules.min - people(st.seats).length : 0;
        st.seats = withBots(st.seats, Math.max(least, typeof action.bots === "number" ? action.bots : now), rules.max);
      }
      if (action.type === "bots") return;
      if (st.seats.length < rules.min) throw new PlayError("Yana o'yinchi kerak");
      if (rules.ready && st.seats.some((s) => !s.bot && s.id !== me.uid && !st.ready?.includes(s.id))) throw new PlayError("Hamma tayyor bo'lishini kuting");
      st.ready = [];
      st.round++;
      st.award = null;
      st.game = rules.start(st.seats.map((s) => ({ id: s.id, name: s.name, ...(s.bot ? { bot: true, level: s.level } : {}) })), Date.now(), st.option);
      return { status: "playing" };
    }
    if (room.status !== "playing" || !st.game) throw new PlayError("O'yin hali boshlanmagan");
    rules.act(st.game, me.uid, action, Date.now());
  }, me);
  return view(r, me.uid);
}

/**
 * A game against the computer that was played on the phone alone (see rules/local.ts). The server plays it again from its steps,
 * then closes it at the person's own table like any other; where that table is gone or has other people by now, only the result is kept.
 */
export async function playedAlone(me: Me, id: string, run: string, tape: Tape): Promise<{ points: number; room: RoomView | null }> {
  if (!/^[\w-]{8,40}$/.test(run) || !tape || !localRules(tape.type)) throw new PlayError("Noto'g'ri natija");
  const seats = (Array.isArray(tape.seats) ? tape.seats : []).map((s) => (s?.id === me.uid ? { ...s, name: me.name } : s));
  let game: { deadline: number; seats: Seat[] };
  try {
    game = replayTape({ ...tape, seats }, me.uid).state;
  } catch {
    throw new PlayError("Noto'g'ri natija"); // whatever a made-up tape breaks
  }
  const winners = RULES[tape.type].winners(game);
  if (!winners) throw new PlayError("O'yin tugamagan");
  const key = `run:${run}`;
  const at = id ? await prisma.gameRoom.findUnique({ where: { id } }) : null;
  if (at && stateOf(at).seen?.includes(key)) return { points: stateOf(at).award?.[me.uid] ?? 0, room: at.status === "closed" ? null : view(at, me.uid) };
  if (at && at.type === tape.type && at.groupId === BigInt(me.gid) && at.status !== "closed") {
    let sat = false;
    const r = await mutate(id, (st, room) => {
      sat = room.status !== "playing" && people(st.seats).every((s) => s.id === me.uid);
      if (!sat || !firstTime(st, key)) return false;
      st.seats = game.seats.map(({ id, name, bot, level }) => ({ id, name, ...(bot ? { bot, level } : {}) }));
      st.option = tape.option ?? st.option;
      st.round++;
      st.game = game;
      return { status: "playing" }; // it is over already, so `mutate` settles it
    }, me).catch((e) => {
      if (e instanceof PlayError) return null; // closed at this very moment: the result still counts
      throw e;
    });
    if (sat && r) return { points: stateOf(r).award?.[me.uid] ?? 0, room: view(r, me.uid) };
  }
  const uid = BigInt(me.uid);
  const gid = BigInt(me.gid);
  const won = winners.includes(me.uid);
  const points = Math.min(roomPoints(tape.type, won, !winners.length, game.seats.length, 1), await soloLeft(gid, uid));
  const rival = rivals(game.seats, winners)[me.uid] ?? null;
  const saved = await prisma.gameResult.createMany({ data: { groupId: gid, userId: uid, game: tape.type, points, won, solo: true, rival, runKey: `s:${run}` }, skipDuplicates: true });
  if (saved.count && rival !== null) tellRival(gid, uid, tape.type, rival, run);
  return { points, room: null };
}

/** A typed question to a suspect. The answer is waited for outside `mutate`, which may run its step more than once. */
export async function questionSuspect(me: Me, id: string, b: { who: string; text: string; show?: string }): Promise<RoomView> {
  const gameOf = (st: RoomState, r: GameRoom) => {
    if (r.type !== "detective" || r.status !== "playing" || !st.game) throw new PlayError("Tergov tugagan");
    return st.game as unknown as DetectiveState;
  };
  const before = await load(id, me);
  const game = gameOf(stateOf(before), before);
  const turn = openTurn(game, me.uid, b, Date.now());
  if (!(await rateLimit(`suspect:${id}:${me.uid}`, 10, 60))) throw new PlayError("Shoshilmang, javobni eshiting");
  const reply = await interview(turn);
  const r = await mutate(id, (st, room) => {
    const now = gameOf(st, room);
    if (now.startAt !== game.startAt) throw new PlayError("Tergov tugagan");
    closeTurn(now, me.uid, turn, reply, Date.now());
  }, me);
  return view(r, me.uid);
}

/** A message to ORION. The question is shown to the whole team first, then the answer is waited for outside `mutate`. */
export async function talkToOrion(me: Me, id: string, text: string): Promise<RoomView> {
  const gameOf = (st: RoomState, r: GameRoom) => {
    if (r.type !== "escape" || r.status !== "playing" || !st.game) throw new PlayError("O'yin tugagan");
    return st.game as unknown as EscapeState;
  };
  const before = await load(id, me);
  openAsk(gameOf(stateOf(before), before), me.uid, text, Date.now());
  if (!(await rateLimit(`orion:${id}:${me.uid}`, 8, 60))) throw new PlayError("Shoshilmang, ORION o'ylayapti");
  let ask!: ReturnType<typeof openAsk>;
  let start = 0;
  await mutate(id, (st, room) => {
    const g = gameOf(st, room);
    ask = openAsk(g, me.uid, text, Date.now());
    start = g.startAt;
    putQuestion(g, me.uid, ask, Date.now());
  }, me);
  const answer = await askOrion(ask);
  const r = await mutate(id, (st, room) => {
    if (room.status !== "playing" || !st.game || (st.game as unknown as EscapeState).startAt !== start) return false; // they got out while it was thinking
    closeAsk(gameOf(st, room), ask, answer);
  }, me);
  return view(r, me.uid);
}

/** The table of this group with that code, while people may still sit down. */
export async function roomByCode(me: Me, code: string): Promise<{ room: string }> {
  const open = await prisma.gameRoom.findMany({ where: { groupId: BigInt(me.gid), status: "waiting", updatedAt: { gt: new Date(Date.now() - IDLE_MS) } }, select: { id: true } });
  const hit = open.find((r) => codeOf(r.id) === code);
  if (!hit) throw new PlayError("Bunday kodli ochiq xona yo'q", 404);
  return { room: hit.id };
}

/** Tables this person can open; a duel is shown only to the two who were called. */
export async function openRooms(gid: string, uid: string) {
  const open = await prisma.gameRoom.findMany({
    where: { groupId: BigInt(gid), status: { in: ["waiting", "playing"] }, updatedAt: { gt: new Date(Date.now() - IDLE_MS) } },
    orderBy: { createdAt: "desc" },
    take: 30,
  });
  const mine = (st: RoomState) => people(st.seats).length > 0 && (!st.pair || st.pair.some((p) => p.id === uid));
  return open.filter((r) => mine(stateOf(r))).slice(0, 6).map((r) => {
    const seats = stateOf(r).seats;
    return { id: r.id, type: r.type, status: r.status, host: seats.find((s) => s.id === r.hostId.toString())?.name ?? "?", players: seats.map((s) => ({ id: s.id, name: s.name, bot: !!s.bot })), max: stateOf(r).pair?.length ?? RULES[r.type as RoomGame].max };
  });
}

export { RuleError };
