/**
 * The bot as the group's rival: reacts to finished games, calls people out, provokes a quiet group, walks out and comes back.
 * Every result comes from the game engine; this file only talks about it.
 */
import { prisma, logger } from "../../lib/infra";
import { kvDel, kvGet, kvSet, kvSetNx, rateLimit } from "../../lib/kv";
import { getSettings } from "../admin/settings";
import { startGroup } from "../arcade/auth";
import { GAMES, announceDuel } from "../arcade/challenge";
import { createRivalTable, dropRoom, linkInvite, roomUrl, tableState } from "../arcade/rooms";
import type { RoomGame } from "../arcade/rules/types";
import { teasable } from "../comedian/jokes";
import { displayName, escapeHtml, mentionHtml, type MemberRef } from "../mentions/mentions";
import { botInfo, sendHtml, tg } from "../telegram/api";
import { afraidOf, daresAgain, fears, frighten, isAfraid, markBack } from "./fear";
import { AFRAIDS, AFRAID_LOST, ASKED, BOASTS, CALL_OUTS, COMEBACKS, DEBTS, DRAWS, EXCUSES, FEARS, NOT_YOURS, NO_SHOWS, PROVOKES, RAGES, RECORDS, REFUSED, REVENGES, SULKS, TOO_LATE, WATCHED, WATCHED_DRAWS, fill } from "./lines";
import { GAME_NAMES, account, tallyHtml, type Account, type Outcome } from "./record";
import { spice } from "./rude";

/** Lines come round in order, so one is not heard again until all the others were. */
export async function nextOf(key: string, lines: string[]): Promise<string> {
  const last = await kvGet(key);
  const i = (Number(last ?? Math.floor(Math.random() * lines.length)) + 1) % lines.length;
  await kvSet(key, String(i), 60 * 86400);
  return lines[i];
}
const line = (groupId: bigint, kind: string, lines: string[]) => nextOf(`rival:line:${kind}:${groupId}`, lines);

/** The group sleeps from 23:00 to 8:00 (pure). */
export function isNight(now: Date, timeZone: string): boolean {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(now));
  return hour >= 23 || hour < 8;
}

const appUrl = async (groupId: bigint) => `https://t.me/${(await botInfo()).username}?startapp=${startGroup(groupId)}`;
const appButton = async (groupId: bigint, text: string) => ({ text, url: await appUrl(groupId) });
const noThanks = (userId: bigint) => ({ text: "Istamayman", data: `rv:no:${userId}` });

/** The games of the calls, one after the other; every one is played in the web app. */
const CALL_GAMES = ["xo", "duel", "checkers", "uno", "pong", "trail", "mafia"];
/** Opens the game with the bot already sitting there; ping-pong needs no table. A game against the phone's own opponent goes on at a table. */
async function arena(groupId: bigint, game: string, person: MemberRef, level: number): Promise<{ url: string; room?: string }> {
  const type = game.replace("_ai", "");
  if (type === "pong" || !CALL_GAMES.includes(type)) return { url: await appUrl(groupId) };
  const room = await createRivalTable(groupId, type as RoomGame, { id: person.id.toString(), name: displayName(person) }, level);
  return { url: await roomUrl(room), room };
}
const later = (groupId: bigint, kind: string, minutes: number) =>
  prisma.scheduledEvent.create({ data: { groupId, kind, runAt: new Date(Date.now() + minutes * 60_000) } });

// ---- sulking: the bot leaves the talk for a while ----
export const SULK_MIN = 4;
const sulkKey = (groupId: bigint) => `rival:sulk:${groupId}`;
export const isSulking = async (groupId: bigint) => !!(await kvGet(sulkKey(groupId)));
export const endSulk = (groupId: bigint) => kvDel(sulkKey(groupId));
/** At most once a day; true when the bot has really left. */
export async function startSulk(groupId: bigint, chance: number): Promise<boolean> {
  const { timezone } = await getSettings(groupId);
  if (Math.random() >= chance || isNight(new Date(Date.now() + 30 * 60_000), timezone)) return false;
  if (!(await kvSetNx(`rival:sulked:${groupId}`, "1", 20 * 3600))) return false;
  await kvSet(sulkKey(groupId), "1", (SULK_MIN + 5) * 60); // ends by itself even if the return is lost
  await later(groupId, "rival_back", SULK_MIN);
  return true;
}
export async function comeBack(groupId: bigint): Promise<boolean> {
  if (!(await isSulking(groupId))) return false; // somebody has already made peace
  await endSulk(groupId);
  await sendHtml(groupId, `😤 ${escapeHtml(await line(groupId, "back", COMEBACKS))}`, { keyboard: [[await appButton(groupId, "Raqib bo'laman")]] });
  return true;
}

// ---- after a game ----
export interface Finished {
  userId: bigint;
  game: string;
  outcome: Outcome;
  /** a duel the bot itself called: always commented; of many quick games in a row not every one */
  duel?: boolean;
}

/** What to say about a result (pure): the heading tells the truth, the line below is the rival's own opinion. */
export function verdictHtml(f: Pick<Finished, "game" | "outcome">, text: string, person: MemberRef, a: Account, n = a.streak): string {
  const name = escapeHtml(displayName(person));
  const head = f.outcome > 0 ? "😈" : f.outcome < 0 ? "😤" : "🤝";
  const what = f.outcome > 0 ? "men yutdim" : f.outcome < 0 ? `${name} yutdi` : "durang";
  return `${head} <b>${GAME_NAMES[f.game] ?? f.game}: ${what}</b>\n${fill(escapeHtml(text), mentionHtml(person), n)}\n\n${tallyHtml(a, name)}`.trim();
}

export async function afterGame(groupId: bigint, f: Finished): Promise<boolean> {
  const { gamesEnabled, timezone } = await getSettings(groupId);
  if (!gamesEnabled) return false;
  if ((await openCall(groupId))?.userId === f.userId.toString()) await kvDel(callKey(groupId)); // they did come
  const wasAfraid = await isAfraid(groupId, f.userId);
  const until = fearEnds(new Date(), timezone);
  const beaten = f.outcome < 0 ? await frighten(groupId, f.userId, until) : 0;
  if (beaten) await prisma.scheduledEvent.create({ data: { groupId, kind: "rival_duel", runAt: new Date(until.getTime() + 5 * 60_000) } }); // then it wants its revenge
  const person = (await teasable(groupId)).find((p) => p.id === f.userId);
  if (!person || (!f.duel && isNight(new Date(), timezone))) return false;
  // many short games in a row must not flood the chat; the account still counts every one of them
  if (!f.duel && !beaten && !((await rateLimit(`rival:${groupId}:${f.userId}`, 1, 60)) && (await rateLimit(`rival:${groupId}`, 80, 86400)))) return false;

  const a = await account(groupId, f.userId);
  const scared = f.outcome < 0 && (wasAfraid || beaten > 0);
  const raging = f.outcome < 0 && !scared && a.streak >= 2;
  const left = f.outcome < 0 && !scared && !raging && (await startSulk(groupId, 0.25));
  const [kind, lines] = beaten ? ["fear", FEARS] : scared ? ["afraidlost", AFRAID_LOST] : left ? ["sulk", SULKS] : raging ? ["rage", RAGES] : f.outcome > 0 ? ["boast", BOASTS] : f.outcome < 0 ? ["excuse", EXCUSES] : ["draw", DRAWS];
  const said = await line(groupId, kind as string, lines as string[]);
  await sendHtml(groupId, verdictHtml(f, raging || kind === "excuse" ? await spice(said, 0.5) : said, person, a, beaten || a.streak), {
    keyboard: left || scared ? undefined : [[{ text: f.outcome > 0 ? "Qasos olaman" : "Qabul qilaman, yana!", url: (await arena(groupId, f.game, person, a.streak >= 2 ? 2 : 1)).url }]],
  });
  // beaten twice in a row, the bot comes for this person by itself, once a day
  if (raging && !isNight(new Date(Date.now() + 3 * 3600_000), timezone) && (await kvSetNx(`rival:hunt:${groupId}`, f.userId.toString(), 20 * 3600))) await later(groupId, "rival_duel", 45 + Math.random() * 45);
  return true;
}

/** The bot hides for two to three days and comes out by day (pure). */
export function fearEnds(now: Date, timeZone: string, rand: () => number = Math.random): Date {
  const end = new Date(now.getTime() + (2 + rand()) * 864e5);
  return isNight(end, timeZone) ? new Date(end.getTime() + 10 * 3600_000) : end;
}

/** People have played without the bot, or somebody has set a record alone. The heading is the engine's result, the line is the bot's opinion. */
export async function watched(groupId: bigint, w: { game: string; winners: string[]; losers: string[]; score?: number }): Promise<boolean> {
  const { gamesEnabled, timezone } = await getSettings(groupId);
  if (!gamesEnabled || isNight(new Date(), timezone) || (await isSulking(groupId))) return false;
  const people = await teasable(groupId);
  const known = (ids: string[]) => ids.flatMap((id) => people.filter((p) => p.id.toString() === id));
  const draw = !w.winners.length;
  const [first, second] = draw ? known(w.losers) : [known(w.winners)[0], known(w.losers)[0]];
  if (!first || (!second && w.score === undefined)) return false;
  if (!((await rateLimit(`rival:watch:${groupId}`, 1, 60)) && (await rateLimit(`rival:watched:${groupId}`, 60, 86400)))) return false;
  const [kind, lines] = w.score !== undefined ? ["record", RECORDS] : draw ? ["watcheddraw", WATCHED_DRAWS] : ["watched", WATCHED];
  const names = known(w.winners).map((p) => escapeHtml(displayName(p))).join(", ");
  const what = w.score !== undefined ? `${names} ${w.score} ball, yangi rekord` : draw ? "durang" : `${names} yutdi`;
  const text = await spice(await line(groupId, kind as string, lines as string[]), 0.25);
  await sendHtml(groupId, `👀 <b>${GAME_NAMES[w.game] ?? w.game}: ${what}</b>\n${fill(escapeHtml(text), mentionHtml(first), 0, second ? mentionHtml(second) : "")}`, { keyboard: [[await appButton(groupId, "Zardaga chiqaman")]] });
  return true;
}

// ---- the challenge of the day ----
const WAIT_MIN = 120;
interface OpenCall {
  userId: string;
  game: string;
  msg: number;
  /** the table, unless the game needs none */
  room?: string;
  /** ms; an earlier timer must not close a later call */
  at: number;
}
const callKey = (groupId: bigint) => `rival:call:${groupId}`;
async function openCall(groupId: bigint): Promise<OpenCall | null> {
  const raw = await kvGet(callKey(groupId));
  return raw ? (JSON.parse(raw) as OpenCall) : null;
}

/** Whom to call: the person just hunted, then somebody the bot still owes a defeat, then anybody but the last one (pure). */
export function pickTarget<T extends { id: bigint }>(people: T[], hunted: string | null, last: string | null, beatMe: bigint[], rand: () => number = Math.random): T | null {
  const hit = people.find((p) => p.id.toString() === hunted);
  if (hit) return hit;
  const rested = people.length > 1 ? people.filter((p) => p.id.toString() !== last) : people;
  const owed = rested.filter((p) => beatMe.includes(p.id));
  const pool = owed.length && rand() < 0.6 ? owed : rested;
  return pool[Math.floor(rand() * pool.length)] ?? null;
}

const RULE_OF: Record<string, string> = {
  pong: "11 ochkogacha, yutgan sari qattiqroq o'ynayman.",
  mafia: "Bo'sh joylarni men va sheriklarim to'ldiramiz, boshqalar ham qo'shilsin.",
};
export interface Wish {
  /** whom to call; without it the bot chooses */
  userId?: bigint;
  game?: string;
  replyTo?: number;
  /** this person has asked for it themself */
  self?: boolean;
}

/** The bot calls somebody out to one of all the games. It keeps away from whoever it is afraid of; when that is everybody, two members play each other. */
export async function callOut(groupId: bigint, o: Wish = {}): Promise<boolean> {
  const { gamesEnabled } = await getSettings(groupId);
  const people = gamesEnabled ? await teasable(groupId) : [];
  const [scary, hunted, last, latest] = await Promise.all([
    fears(groupId),
    kvGet(`rival:hunt:${groupId}`),
    kvGet(`rival:last:${groupId}`),
    prisma.gameResult.findMany({ where: { groupId, rival: { not: null } }, distinct: ["userId"], orderBy: [{ userId: "asc" }, { id: "desc" }], select: { userId: true, rival: true } }),
  ]);
  const wanted = o.userId ? people.find((p) => p.id === o.userId) : null;
  if (o.userId && !wanted) return false;
  if (wanted && afraidOf(scary, wanted.id)) {
    await sendHtml(groupId, `😬 ${fill(escapeHtml(await line(groupId, "afraid", AFRAIDS)), mentionHtml(wanted))}`, { replyTo: o.replyTo });
    return true;
  }
  const brave = people.filter((p) => !afraidOf(scary, p.id));
  if (!brave.length) return people.length > 1 && announceDuel(groupId, { pair: people.slice(0, 2).map((p) => p.id) });
  const person = wanted ?? brave.find((p) => daresAgain(scary, p.id)) ?? pickTarget(brave, hunted, last, latest.filter((r) => r.rival === -1).map((r) => r.userId));
  if (!person) return false;

  const a = await account(groupId, person.id);
  const back = daresAgain(scary, person.id);
  const [kind, lines] = o.self ? ["asked", ASKED] : back ? ["revenge", REVENGES] : a.last?.outcome === -1 ? ["debt", DEBTS] : ["call", CALL_OUTS];
  const intro = fill(escapeHtml(await line(groupId, kind as string, lines as string[])), mentionHtml(person));
  const game = CALL_GAMES.find((g) => g === o.game) ?? (await nextOf(`rival:game:${groupId}`, CALL_GAMES));
  const tally = tallyHtml(a, escapeHtml(displayName(person)));
  const level = back || a.streak >= 2 ? 2 : 1;
  const { url, room } = await arena(groupId, game, person, level);
  const html = `😈 <b>Duelga chaqiraman: ${GAME_NAMES[game]}</b>\n\n${intro}\n\nQoida: ${RULE_OF[game] ?? GAMES[game as keyof typeof GAMES].rule}${o.replyTo ? "" : " Ikki soat kutaman."}${tally ? `\n${tally}` : ""}`;
  let msg: number;
  try {
    msg = (await sendHtml(groupId, html, { replyTo: o.replyTo, keyboard: [[{ text: "Maydonga chiqaman", url }, noThanks(person.id)]] })).message_id;
    if (room) await linkInvite(room, msg);
  } catch (e) {
    if (room) await dropRoom(room); // nobody was called, so nobody will come
    throw e;
  }
  if (back) await markBack(groupId, person.id);
  logger.info({ groupId: groupId.toString(), game, asked: !!wanted }, "rival called somebody out");
  if (wanted) return true; // they have asked for it: nobody has to be waited for
  await kvSet(callKey(groupId), JSON.stringify({ userId: person.id.toString(), game, msg, room, at: Date.now() } satisfies OpenCall), 6 * 3600);
  await kvSet(`rival:last:${groupId}`, person.id.toString(), 7 * 86400);
  if (person.id.toString() === hunted) await kvSet(`rival:hunt:${groupId}`, "", 20 * 3600);
  await later(groupId, "rival_wait", WAIT_MIN);
  return true;
}

/** Two hours later: say so when nobody came. No result is written, because there was no game. */
export async function closeCall(groupId: bigint): Promise<boolean> {
  const call = await openCall(groupId);
  if (!call || Date.now() - call.at < (WAIT_MIN - 2) * 60_000) return false; // this timer belongs to an earlier call
  await kvDel(callKey(groupId));
  if (call.room) {
    if ((await tableState(call.room)) !== "empty") return false;
    await dropRoom(call.room);
  }
  const person = (await teasable(groupId)).find((p) => p.id.toString() === call.userId);
  if (!person) return false;
  const text = await spice(await line(groupId, "noshow", NO_SHOWS), 0.3);
  await sendHtml(groupId, `😏 ${fill(escapeHtml(text), mentionHtml(person))}`, { replyTo: call.msg });
  return true;
}

/** "Istamayman" under a challenge: nobody has to play, but the bot has its word. Returns the pop-up text. */
export async function refuse(groupId: bigint, userId: bigint, msg: number, data: string, person: MemberRef): Promise<string> {
  if (data !== noThanks(userId).data) return NOT_YOURS;
  const call = await openCall(groupId);
  const room = call?.msg === msg ? call.room : undefined;
  if (room && (await tableState(room)) !== "empty") return TOO_LATE;
  if (!(await kvSetNx(`rival:no:${groupId}:${msg}`, "1", 86400))) return "";
  if (call?.msg === msg) await kvDel(callKey(groupId));
  if (room) await dropRoom(room);
  await tg()
    .editMessageReplyMarkup(groupId.toString(), msg)
    .catch((e) => logger.warn({ e: (e as Error).message }, "challenge not closed"));
  await sendHtml(groupId, `😏 ${fill(escapeHtml(await line(groupId, "refused", REFUSED)), mentionHtml(person))}`, { replyTo: msg });
  return "";
}

/** The group is quiet: stir it up. */
export async function provoke(groupId: bigint): Promise<boolean> {
  const people = await teasable(groupId);
  const who = people[Math.floor(Math.random() * people.length)];
  if (!who) return false;
  await sendHtml(groupId, `😈 ${fill(escapeHtml(await spice(await line(groupId, "provoke", PROVOKES), 0.35)), mentionHtml(who))}`, { keyboard: [[await appButton(groupId, "Men chiqaman")]] });
  return true;
}
