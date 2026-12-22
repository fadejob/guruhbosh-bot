/** Twice a day two random members are called out to a duel; the bot hosts it: announcement, call at the start time, result (see settle in rooms.ts). */
import { prisma, logger } from "../../lib/infra";
import { kvGet, kvSet } from "../../lib/kv";
import { getSettings } from "../admin/settings";
import { teasable } from "../comedian/jokes";
import { displayName, escapeHtml, mentionHtml, type MemberRef } from "../mentions/mentions";
import { duelStart } from "../scheduler/plan";
import { sendHtml } from "../telegram/api";
import { startHtml } from "./host";
import { challengeAt, createChallenge, dropRoom, linkInvite, roomUrl } from "./rooms";

type DuelGame = "duel" | "checkers";
const GAMES: Record<DuelGame, { title: string; rule: string }> = {
  duel: { title: "Sakrash dueli", rule: "Yo'l bir xil, vaqt 60 soniya. Kim ko'p ball yig'sa, o'sha haq." },
  checkers: { title: "Shashka", rule: "Urish majburiy, o'ylashga 1 daqiqa. Bahona qabul qilinmaydi." },
};

/** {A} and {B} are the two rivals; no ending may touch them. */
export const CALLS = [
  "{A} va {B}: bu ikki qarama-qarshilik haqida nima deysiz? Bugun qattiq jang bo'ladimi yoki birinchi daqiqadayoq hammasi hal bo'ladimi?",
  "Bugun {A} raqibining telpagini uchiradimi yoki {B} o'zi telpaksiz qaytaradimi? Telpaklarni mahkam ushlang.",
  "Bir burchakda {A}, ikkinchi burchakda {B}. O'rtada esa faqat haqiqat. Guruh, kimga ishonasiz?",
  "{A} ertalabdan jim. {B} ham jim. Bunaqa jimlik faqat bo'rondan oldin bo'ladi.",
  "Tarix bugunni eslab qoladi: {A} maydonga chiqyapti, qarshisida {B}. Biri qahramon bo'ladi, ikkinchisi \"internet yomon edi\" deydi.",
  "Do'stlik do'stlik bilan, lekin bugun {A} va {B} o'rtasida yarim yo'l yo'q. Kim yutsa, bir hafta burni ko'tarilib yuradi.",
  "Tog' tog' bilan uchrashmaydi, {A} va {B} esa bugun uchrashadi. Qaysi biri tog', qaysi biri tosh ekan, ko'ramiz.",
  "{A}, seni kutishyapti. {B}, senga ham joy tayyor. Ikkovingizdan bittasi bugun yaxshi uxlaydi.",
  "Savol oddiy: kim zo'r, {A} yoki {B}? Gap bilan emas, maydonda javob beramiz.",
  "Bugungi jang afishasi: {A} qarshi {B}. Choy damlang, pista oling, tomoshabinlar joyi bepul.",
  "G'alaba jasurni sevadi. {A} jasurmi, {B} jasurmi, bugun bilib olamiz. Qochgan odam ertagacha eslanadi.",
  "{A} \"men tayyorman\" deydi deb umid qilamiz. {B} \"men undan ham tayyorman\" desin. Qolganini maydon aytadi.",
  "Katta gaplar tugadi, endi katta o'yin. {A} va {B}, barmoqlarni qizitib oling, butun guruh qarab turibdi.",
  "Bu ikki pahlavondan bittasi bugun yutqazadi, va u kimligini hozircha o'zi ham bilmaydi: {A} yoki {B}?",
];

/** Two different people; the pair of the last duel rests when others are available (pure). */
export function pickPair<T extends { id: bigint }>(people: T[], last: string[], rand: () => number = Math.random): [T, T] | null {
  const rested = people.filter((p) => !last.includes(p.id.toString()));
  const pool = [...(rested.length >= 2 ? rested : people)];
  if (pool.length < 2) return null;
  const take = () => pool.splice(Math.floor(rand() * pool.length), 1)[0];
  return [take(), take()];
}

export function duelHtml(call: string, game: DuelGame, pair: [MemberRef, MemberRef], at: string, wins: [number, number]): string {
  const [a, b] = pair;
  const text = escapeHtml(call).replaceAll("{A}", mentionHtml(a)).replaceAll("{B}", mentionHtml(b));
  const score = wins[0] + wins[1] ? `\n📊 Shu paytgacha g'alabalar: ${escapeHtml(a.firstName)} ${wins[0]}, ${escapeHtml(b.firstName)} ${wins[1]}` : "";
  return `⚔️ <b>Kun dueli: ${GAMES[game].title}</b>\n\n${text}\n\n🕒 Bugun soat <b>${at}</b> da${score}\n${GAMES[game].rule}`;
}

export async function announceDuel(groupId: bigint): Promise<boolean> {
  const [settings, people, last, lastCall] = await Promise.all([getSettings(groupId), teasable(groupId), kvGet(`duel:pair:${groupId}`), kvGet(`duel:call:${groupId}`)]);
  const pair = settings.gamesEnabled ? pickPair(people, last?.split(",") ?? []) : null;
  if (!pair) return false;
  const game: DuelGame = Math.random() < 0.6 ? "duel" : "checkers";
  const call = (Number(lastCall ?? Math.floor(Math.random() * CALLS.length)) + 1) % CALLS.length;
  const won = await prisma.gameResult.groupBy({ by: ["userId"], where: { groupId, userId: { in: pair.map((p) => p.id) }, won: true, solo: false }, _count: { _all: true } });
  const wins = pair.map((p) => won.find((w) => w.userId === p.id)?._count._all ?? 0) as [number, number];
  const start = duelStart(new Date());
  const at = new Intl.DateTimeFormat("en-GB", { timeZone: settings.timezone, hour: "2-digit", minute: "2-digit" }).format(start);

  const room = await createChallenge(groupId, game, pair.map((p) => ({ id: p.id.toString(), name: displayName(p) })));
  try {
    const m = await sendHtml(groupId, duelHtml(CALLS[call], game, pair, at, wins), { keyboard: [[{ text: "Maydonga chiqish", url: await roomUrl(room) }]] });
    await linkInvite(room, m.message_id);
  } catch (e) {
    await dropRoom(room); // nobody was called, so nobody will come
    throw e;
  }
  await kvSet(`duel:room:${groupId}`, room, 86400);
  await prisma.scheduledEvent.create({ data: { groupId, kind: "duel_start", runAt: start } });
  await kvSet(`duel:pair:${groupId}`, pair.map((p) => p.id).join(","), 7 * 86400);
  await kvSet(`duel:call:${groupId}`, String(call), 30 * 86400);
  logger.info({ groupId: groupId.toString(), game }, "duel announced");
  return true;
}

/** The announced time has come: call whoever is still missing. Silent when the duel has already been played. */
export async function callDuel(groupId: bigint): Promise<boolean> {
  const id = await kvGet(`duel:room:${groupId}`);
  const table = id ? await challengeAt(id) : null;
  if (!id || !table) return false;
  const users = await prisma.user.findMany({ where: { id: { in: table.pair.map(BigInt) } } });
  const [a, b] = table.pair.map((p) => users.find((u) => u.id.toString() === p));
  if (!a || !b) return false;
  const html = startHtml([mentionHtml(a), mentionHtml(b)], [table.here.includes(table.pair[0]), table.here.includes(table.pair[1])]);
  await sendHtml(groupId, html, { replyTo: table.inviteMsgId ?? undefined, keyboard: [[{ text: "Maydonga chiqish", url: await roomUrl(id) }]] });
  return true;
}
