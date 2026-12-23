/** Two members are called out to a duel, once a day or when somebody asks; the bot hosts it: announcement, call at the start time, result (see settle in rooms.ts). */
import { prisma, logger } from "../../lib/infra";
import { kvGet, kvSet } from "../../lib/kv";
import { getSettings } from "../admin/settings";
import { teasable } from "../comedian/jokes";
import { displayName, escapeHtml, mentionHtml, type MemberRef } from "../mentions/mentions";
import { duelStart } from "../scheduler/plan";
import type { RoomGame } from "./rules/types";
import { sendHtml } from "../telegram/api";
import { writeCall } from "./callLine";
import { startHtml } from "./host";
import { challengeAt, createChallenge, dropRoom, linkInvite, roomUrl } from "./rooms";

type DuelGame = Exclude<RoomGame, "mafia" | "detective" | "escape">;
export const GAMES: Record<DuelGame, { title: string; rule: string }> = {
  duel: { title: "Sakrash dueli", rule: "Yo'l bir xil, vaqt 60 soniya. Kim ko'p ball yig'sa, o'sha haq." },
  checkers: { title: "Shashka", rule: "Urish majburiy, o'ylashga 1 daqiqa. Bahona qabul qilinmaydi." },
  xo: { title: "X-O", rule: "Ikki g'alabagacha, har yurishga 20 soniya." },
  uno: { title: "UNO", rule: "Kartasi birinchi tugagan yutadi. Oxirgi kartada UNO tugmasini unutmang." },
  trail: { title: "Xodilka", rule: "Marraga birinchi yetgan yutadi. Taxtani stol egasi tanlaydi." },
};

/** Ready lines for when the AI does not answer. {A} and {B} are the two rivals; no ending may touch them. */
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
  "Bugungi jang afishasi: {A} qarshi {B}. Choy damlang, pista oling, natijani shu yerda kutamiz.",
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

/** `at` = the announced time, empty when the table is open at once. */
export function duelHtml(call: string, game: DuelGame, pair: [MemberRef, MemberRef], at: string, wins: [number, number]): string {
  const [a, b] = pair;
  const text = escapeHtml(call).replaceAll("{A}", mentionHtml(a)).replaceAll("{B}", mentionHtml(b));
  const score = wins[0] + wins[1] ? `\n📊 Shu paytgacha g'alabalar: ${escapeHtml(a.firstName)} ${wins[0]}, ${escapeHtml(b.firstName)} ${wins[1]}` : "";
  return `⚔️ <b>${at ? "Kun dueli" : "Duel"}: ${GAMES[game].title}</b>\n\n${text}\n\n🕒 ${at ? `Bugun soat <b>${at}</b> da` : "Maydon hozir ochiq"}${score}\n${GAMES[game].rule}`;
}

/** `pair` = the two somebody has asked for: their table is open at once. Without it two people are chosen for the duel of the day. */
export async function announceDuel(groupId: bigint, o: { pair?: bigint[]; game?: string; replyTo?: number } = {}): Promise<boolean> {
  const [settings, people, last, lastCall] = await Promise.all([getSettings(groupId), teasable(groupId), kvGet(`duel:pair:${groupId}`), kvGet(`duel:call:${groupId}`)]);
  const wanted = o.pair?.flatMap((id) => people.filter((p) => p.id === id));
  const pair = !settings.gamesEnabled ? null : !wanted ? pickPair(people, last?.split(",") ?? []) : wanted.length === 2 ? (wanted as [MemberRef, MemberRef]) : null;
  if (!pair) return false;
  const names = Object.keys(GAMES) as DuelGame[];
  const turn = (Number((await kvGet(`duel:game:${groupId}`)) ?? Math.floor(Math.random() * names.length)) + 1) % names.length; // every game has its turn
  const game = names.find((n) => n === o.game) ?? names[turn];
  if (game === names[turn]) await kvSet(`duel:game:${groupId}`, String(turn), 60 * 86400);
  const call = (Number(lastCall ?? Math.floor(Math.random() * CALLS.length)) + 1) % CALLS.length;
  const won = await prisma.gameResult.groupBy({ by: ["userId"], where: { groupId, userId: { in: pair.map((p) => p.id) }, won: true, solo: false }, _count: { _all: true } });
  const wins = pair.map((p) => won.find((w) => w.userId === p.id)?._count._all ?? 0) as [number, number];
  const start = duelStart(new Date());
  const at = wanted ? "" : new Intl.DateTimeFormat("en-GB", { timeZone: settings.timezone, hour: "2-digit", minute: "2-digit" }).format(start);

  const text = (await writeCall(groupId, { ...GAMES[game], now: !!wanted, wins })) ?? CALLS[call];
  const room = await createChallenge(groupId, game, pair.map((p) => ({ id: p.id.toString(), name: displayName(p) })));
  try {
    const m = await sendHtml(groupId, duelHtml(text, game, pair, at, wins), { replyTo: o.replyTo, keyboard: [[{ text: "Maydonga chiqish", url: await roomUrl(room) }]] });
    await linkInvite(room, m.message_id);
  } catch (e) {
    await dropRoom(room); // nobody was called, so nobody will come
    throw e;
  }
  if (text === CALLS[call]) await kvSet(`duel:call:${groupId}`, String(call), 30 * 86400);
  logger.info({ groupId: groupId.toString(), game }, "duel announced");
  if (wanted) return true;
  await kvSet(`duel:room:${groupId}`, room, 86400);
  await prisma.scheduledEvent.create({ data: { groupId, kind: "duel_start", runAt: start } });
  await kvSet(`duel:pair:${groupId}`, pair.map((p) => p.id).join(","), 7 * 86400);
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
