/** What an answer may be about, decided without an AI: a score nobody asked for and a line said a minute ago are what make the bot sound senseless. */
import { fold, foldedWords, stem } from "../../lib/uzbek";
import { aboutScore, gameWordIn } from "../rival/results";

/** Is the talk really about the games of the bot and this person? "Biz hamisha g'alaba qilamiz" under a New Year greeting is not (pure). */
export function scoreMatters(text: string, under: string): boolean {
  if (!aboutScore(text)) return false;
  if (!under || gameWordIn(text) || /\b(?:sen|seni|senga|sendan|sani|sanga|sandan|zarda\w*)\b/.test(fold(text))) return true;
  return aboutScore(under) || !!gameWordIn(under);
}
const TALLY = /\b(?:xisob|umumiyda|umumiy|oldinda|oxirgi|oxirgisi\w*|yutding\w*|yutgan\w*|yutqazding\w*|yutqazgan\w*)\w*/;
/** The line drags in who beat whom (pure). */
export const bringsScore = (line: string): boolean => TALLY.test(fold(line));

/** Has the bot just said nearly the same? (pure) */
export function saidAlready(line: string, before: string[]): boolean {
  const of = (t: string) => new Set(foldedWords(t).filter((w) => w.length > 2).map(stem));
  const now = of(line);
  if (now.size < 3) return before.some((b) => fold(b).trim() === fold(line).trim());
  return before.some((b) => {
    const old = of(b);
    const same = [...now].filter((w) => old.has(w)).length;
    return old.size > 2 && same / Math.min(now.size, old.size) >= 0.6;
  });
}

const HOW: Record<string, string> = {
  uno: "navbating kelganda rangi yoki belgisi mos karta tashlaysan, kartasi birinchi tugagan yutadi",
  mafia: "tunda mafiya bir kishini tanlaydi, kunduzi hamma muhokama qilib ovoz beradi, mafiyani topgan shahar yutadi",
  checkers: "oddiy shashka: urish majburiy, damka uzoqqa yuradi, har yurishga 1 daqiqa",
  duel: "hammaga bir xil yo'l, 60 soniya ichida kim sakrab ko'p ball yig'sa, o'sha yutadi",
  jump: "to'siqlardan sakrab, iloji boricha ko'p ball yig'asan",
  pong: "to'pni qaytarasan, 11 ochkoga birinchi yetgan yutadi",
  trail: "tosh tashlab yurasan, marraga birinchi yetgan yutadi, ? katagida nima qilishni o'zing tanlaysan",
  xo: "navbat bilan belgi qo'yasan, uchtasini bir qatorga tergan yutadi, o'yin ikki g'alabagacha",
  detective: "joyni ko'rasan, gumondorlarni so'roq qilasan, dalillarni bog'laysan, eng aniq xulosa bergan yutadi",
  escape: "hamma bir jamoa: xonalarni birga tekshirib, jumboqlarni yechib, 22 daqiqada chiqasizlar",
  zakovat: "yakshanba kuni hafta matnlaridan savollar tushadi: 20 soniya o'qiysan, 25 soniyada javob tanlaysan",
};
const ASKS_HOW = /\b(?:qanday|qanaqa|qandey)\s+(?:oyna\w*|qilib)|\b(?:tushuntir|orgat|qoida)\w*/;
/** The rules of the game somebody asks about, so that the answer explains instead of teasing (pure). */
export function howToPlay(text: string, under: string): string | null {
  if (!ASKS_HOW.test(fold(text))) return null;
  const game = (gameWordIn(text) ?? gameWordIn(under))?.game;
  return game ? (HOW[game] ?? null) : null;
}
