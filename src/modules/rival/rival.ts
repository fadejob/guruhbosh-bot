/**
 * The bot as the group's rival: reacts to finished games, calls people out, provokes a quiet group, walks out and comes back.
 * Every result comes from the game engine; this file only talks about it.
 */
import { prisma, logger } from "../../lib/infra";
import { kvDel, kvGet, kvSet, kvSetNx, rateLimit } from "../../lib/kv";
import { getSettings } from "../admin/settings";
import { startGroup } from "../arcade/auth";
import { teasable } from "../comedian/jokes";
import { displayName, escapeHtml, mentionHtml, type MemberRef } from "../mentions/mentions";
import { botInfo, sendHtml } from "../telegram/api";
import { BOASTS, CALL_OUTS, COMEBACKS, DEBTS, DRAWS, EXCUSES, LEFT, NO_SHOWS, PROVOKES, RAGES, SULKS, fill } from "./lines";
import { GAME_NAMES, account, tallyHtml, type Account, type Outcome } from "./record";
import { isUnfinished, openDuel, type OpenCall } from "./duel";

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
const again = (userId: bigint, text: string) => ({ text, data: `rv:new:${userId}` });
const later = (groupId: bigint, kind: string, minutes: number) =>
  prisma.scheduledEvent.create({ data: { groupId, kind, runAt: new Date(Date.now() + minutes * 60_000) } });

// ---- sulking: the bot leaves the talk for a while ----
const SULK_MIN = 10;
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
  replyTo?: number;
  /** a duel the bot itself called: always commented; other games only now and then */
  duel?: boolean;
}

/** What to say about a result (pure): the heading tells the truth, the line below is the rival's own opinion. */
export function verdictHtml(f: Pick<Finished, "game" | "outcome">, text: string, person: MemberRef, a: Account): string {
  const name = escapeHtml(displayName(person));
  const head = f.outcome > 0 ? "😈" : f.outcome < 0 ? "😤" : "🤝";
  const what = f.outcome > 0 ? "men yutdim" : f.outcome < 0 ? `${name} yutdi` : "durang";
  return `${head} <b>${GAME_NAMES[f.game] ?? f.game}: ${what}</b>\n${fill(escapeHtml(text), mentionHtml(person), a.streak)}\n\n${tallyHtml(a, name)}`.trim();
}

export async function afterGame(groupId: bigint, f: Finished): Promise<boolean> {
  const { gamesEnabled, timezone } = await getSettings(groupId);
  if (!gamesEnabled) return false;
  if ((await openCall(groupId))?.userId === f.userId.toString()) await kvDel(callKey(groupId)); // they did come
  const person = (await teasable(groupId)).find((p) => p.id === f.userId);
  if (!person || (!f.duel && isNight(new Date(), timezone))) return false;
  // many short games in a row must not flood the chat; the account still counts every one of them
  if (!f.duel && !((await rateLimit(`rival:${groupId}:${f.userId}`, 1, 600)) && (await rateLimit(`rival:${groupId}`, 20, 86400)))) return false;

  const a = await account(groupId, f.userId);
  const raging = f.outcome < 0 && a.streak >= 2;
  const left = f.outcome < 0 && !raging && (await startSulk(groupId, 0.25));
  const [kind, lines] = left ? ["sulk", SULKS] : raging ? ["rage", RAGES] : f.outcome > 0 ? ["boast", BOASTS] : f.outcome < 0 ? ["excuse", EXCUSES] : ["draw", DRAWS];
  await sendHtml(groupId, verdictHtml(f, await line(groupId, kind as string, lines as string[]), person, a), {
    replyTo: f.replyTo,
    keyboard: left ? undefined : [[again(f.userId, f.outcome > 0 ? "Qasos olaman" : "Qabul qilaman, yana!")]],
  });
  // beaten again and again, the bot comes for this person by itself, once a day
  if (raging && !isNight(new Date(Date.now() + 3 * 3600_000), timezone) && (await kvSetNx(`rival:hunt:${groupId}`, f.userId.toString(), 20 * 3600))) await later(groupId, "rival_duel", 45 + Math.random() * 45);
  return true;
}

// ---- the challenge of the day ----
const WAIT_MIN = 120;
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

/** The bot calls somebody out: mostly to a duel right here in the chat, sometimes to a game of the web app. */
export async function callOut(groupId: bigint): Promise<boolean> {
  const { gamesEnabled } = await getSettings(groupId);
  const people = gamesEnabled ? await teasable(groupId) : [];
  const [hunted, last, latest] = await Promise.all([
    kvGet(`rival:hunt:${groupId}`),
    kvGet(`rival:last:${groupId}`),
    prisma.gameResult.findMany({ where: { groupId, rival: { not: null } }, distinct: ["userId"], orderBy: [{ userId: "asc" }, { id: "desc" }], select: { userId: true, rival: true } }),
  ]);
  const person = pickTarget(people, hunted, last, latest.filter((r) => r.rival === -1).map((r) => r.userId));
  if (!person) return false;
  const a = await account(groupId, person.id);
  const owes = a.last?.outcome === -1;
  const text = fill(escapeHtml(await line(groupId, owes ? "debt" : "call", owes ? DEBTS : CALL_OUTS)), mentionHtml(person));
  const game = Math.random() < 0.7 ? "xo_duel" : Math.random() < 0.5 ? "checkers_ai" : "pong";
  const tally = tallyHtml(a, escapeHtml(displayName(person)));
  let msg: number;
  if (game === "xo_duel") msg = await openDuel(groupId, person, { intro: text, tally, level: a.streak >= 2 ? 2 : 1 });
  else {
    const rule = game === "pong" ? "Qoida: 11 ochkogacha, darajani o'zing tanla." : "Qoida: bitta o'yin, urish majburiy, darajani o'zing tanla.";
    msg = (await sendHtml(groupId, `😈 <b>Duelga chaqiraman: ${GAME_NAMES[game]}</b>\n\n${text}\n\n${rule} Ikki soat kutaman.${tally ? `\n${tally}` : ""}`, { keyboard: [[await appButton(groupId, "Maydonga chiqaman")]] })).message_id;
  }
  await kvSet(callKey(groupId), JSON.stringify({ userId: person.id.toString(), game, msg } satisfies OpenCall), 6 * 3600);
  await kvSet(`rival:last:${groupId}`, person.id.toString(), 7 * 86400);
  if (person.id.toString() === hunted) await kvSet(`rival:hunt:${groupId}`, "", 20 * 3600);
  await later(groupId, "rival_wait", WAIT_MIN);
  logger.info({ groupId: groupId.toString(), game }, "rival called somebody out");
  return true;
}

/** Two hours later: say so when nobody came. No result is written, because there was no game. */
export async function closeCall(groupId: bigint): Promise<boolean> {
  const call = await openCall(groupId);
  if (!call) return false;
  await kvDel(callKey(groupId));
  const person = (await teasable(groupId)).find((p) => p.id.toString() === call.userId);
  if (!person) return false;
  const begun = call.game === "xo_duel" && (await isUnfinished(groupId, call.msg));
  const text = await line(groupId, begun ? "left" : "noshow", begun ? LEFT : NO_SHOWS);
  await sendHtml(groupId, `😏 ${fill(escapeHtml(text), mentionHtml(person))}`, { replyTo: call.msg });
  return true;
}

/** The group is quiet: stir it up. */
export async function provoke(groupId: bigint): Promise<boolean> {
  const people = await teasable(groupId);
  const who = people[Math.floor(Math.random() * people.length)];
  if (!who) return false;
  await sendHtml(groupId, `😈 ${fill(escapeHtml(await line(groupId, "provoke", PROVOKES)), mentionHtml(who))}`, { keyboard: [[await appButton(groupId, "Men chiqaman")]] });
  return true;
}
