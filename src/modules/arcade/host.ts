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
  "{W} bugungi duelni oldi. {L}, revansh uchun maydon ochiq. G'olib esa endi menga chiqsin.",
  "Bahs tugadi: {W} yutdi. {L} yutqazdi, lekin hech bo'lmasa qochmadi.",
  "G'olib {W}! {L}, bahona kerak bo'lsa, menda ko'p, qarzga beraman.",
  "Bugun {W} zo'r keldi. {L}, xafa bo'lma, zo'rning ham zo'ri bor, u ham bo'lsa men.",
];
const DRAW = "{W} va {L} teng keldi. Kim zo'rligini revansh hal qiladi.";

export function resultHtml(title: string, first: string, second: string, draw: boolean, rand: () => number = Math.random): string {
  const line = draw ? DRAW : WIN_LINES[Math.floor(rand() * WIN_LINES.length)];
  return `${draw ? "🤝" : "🏆"} <b>Kun dueli tugadi: ${title}</b>\n${line.replaceAll("{W}", () => `<b>${escapeHtml(first)}</b>`).replaceAll("{L}", () => `<b>${escapeHtml(second)}</b>`)}`;
}
