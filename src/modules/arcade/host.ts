/** What the duel host says: ready lines, so a duel never waits for the AI (pure). */
import { escapeHtml } from "../mentions/mentions";

/** {A} and {B} are already HTML; `here` = which of the two sit at the table. */
export function startHtml([a, b]: [string, string], [aHere, bHere]: [boolean, boolean]): string {
  const line =
    aHere && bHere
      ? `${a} va ${b} maydonda. Gap tugadi, o'yin boshlansin!`
      : aHere || bHere
        ? `${aHere ? a : b} maydonda turibdi. ${aHere ? b : a}, raqibing seni kutyapti.`
        : `${a} va ${b}, maydon ochiq. Kim birinchi chiqadi?`;
  return `⏰ <b>Vaqt bo'ldi!</b>\n${line}`;
}

export const WIN_LINES = [
  "{W} bugungi duelni oldi. {L}, revansh uchun maydon ochiq.",
  "Bahs tugadi: {W} yutdi. {L} bugun yutqazdi, lekin maydonga chiqqani uchun hurmat.",
  "G'olib {W}! {L}, taslim bo'lma, yana bir marta urinib ko'r.",
  "Maydon javobini berdi: bugun {W} zo'r keldi. {L}, navbat senga ham keladi.",
];
const DRAW = "{W} va {L} teng keldi. Kim zo'rligini revansh hal qiladi.";

export function resultHtml(title: string, first: string, second: string, draw: boolean, rand: () => number = Math.random): string {
  const line = draw ? DRAW : WIN_LINES[Math.floor(rand() * WIN_LINES.length)];
  return `${draw ? "🤝" : "🏆"} <b>Kun dueli tugadi: ${title}</b>\n${line.replaceAll("{W}", () => `<b>${escapeHtml(first)}</b>`).replaceAll("{L}", () => `<b>${escapeHtml(second)}</b>`)}`;
}
