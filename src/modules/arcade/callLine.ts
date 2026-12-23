/** The words that call two people out to a duel: written by the AI for this very duel; the ready lines (CALLS) only stand in when it does not answer. */
import { env } from "../../lib/env";
import { logger } from "../../lib/infra";
import { kvGet, kvSet } from "../../lib/kv";
import { foldedWords, stem } from "../../lib/uzbek";
import { chatJson, useGemini, type ChatMessage } from "../ai/mistral";
import { roughIn, rudeWords } from "../rival/rude";

const KEEP = 12;
/** One of these a time, so that two calls in a row do not even begin alike. */
export const ANGLES = [
  "sport sharhlovchisi jang oldidan gapirayotgandek", "eski dostondagi pahlavonlar uchrashuvidek", "ob-havo ma'lumoti o'qilayotgandek", "sud majlisi ochilayotgandek", "to'y boshlovchisi mehmonlarni sahnaga chorlayotgandek",
  "bozorda savdo qizigandek", "hakam ikkalasini qattiq ogohlantirayotgandek: girromlik o'tmaydi", "maktab doskasiga ikki o'quvchi chaqirilgandek", "kechki yangiliklarda shoshilinch xabar berilayotgandek", "mahalla choyxonasida gurung bo'layotgandek",
  "ikkovi ham jim yurganidan shubhalangandek", "guruhdan kimga ishonishini so'rab, bahsni qizitayotgandek",
];

/** How a good call sounds; the wording is refused if it comes back (see writeCall). */
const SHOTS: [ask: string, text: string][] = [
  ["O'yin: Shashka. Ohang: sud majlisi ochilayotgandek.", "Sud boshlandi: {A} damkani o'ziniki deyapti, {B} esa hujjat so'rayapti. Hukmni taxta o'qiydi."],
  ["O'yin: X-O. Ohang: mahalla choyxonasida gurung bo'layotgandek.", "To'qqizta katakka ikki kishi sig'may qoldi. {A}, choyni qo'yib tur, {B} o'rtadagi katakka allaqachon ko'z tikib o'tiribdi."],
  ["O'yin: UNO. Ohang: kechki yangiliklarda shoshilinch xabar berilayotgandek.", "Shoshilinch xabar: {A} qo'lidagi kartalarni yashiryapti, {B} esa to'rttalik kartani silab o'tiribdi. Do'stlik vaqtincha to'xtatildi."],
];

export function callPrompt(o: { title: string; rule: string; now: boolean; wins: [number, number]; angle: string; recent: string[] }): ChatMessage[] {
  const score = o.wins[0] + o.wins[1] ? `Shu paytgacha g'alabalar: {A} ${o.wins[0]}, {B} ${o.wins[1]}.` : "";
  return [
    {
      role: "system",
      content: `Sen ZARDA: Telegram'dagi do'stlar guruhining maqtanchoq, qiziqqon boshlovchisisan. Ikki a'zoni duelga chorlaydigan e'lon yozasan. Bu duelda o'zing o'ynamaysan, hakamsan.
Jonli, to'g'ri va tushunarli o'zbekcha, lotin yozuvi. 1-2 ta qisqa gap, hammasi 200 belgidan oshmasin. O'qigan odam kulsin va o'yinni ko'rgisi kelsin.
Raqiblar ismi o'rniga aynan {A} va {B} yoz: har biri bir marta, qo'shimchasiz ({A}ning, {B}ga kabi yozma) va gapda ega yoki murojaat bo'lib tursin.
Ikkalasiga teng munosabatda bo'l, kim yutishini aytma. Shu o'yinning o'ziga xos bitta narsasiga (katak, damka, karta, zar) kulgili o'xshatish qur, qoidani esa takrorlama: u e'lon ostida bor. Boshqa odamlar, tomosha va "qolganlar" haqida yozma, "maydonga marhamat", "jang boshlanadi" kabi siyqa gap ham kerak emas.
Bilmagan narsangni to'qima: soat, natija, ularning ishi yoki fe'li haqida gapirma. Raqam yozma. Tashqi ko'rinish, millat, din, sog'liq, oila va pul haqida hazil yo'q, haqorat yo'q. Emoji, sarlavha va qo'shtirnoq yo'q.
Faqat JSON: {"text":"..."}`,
    },
    ...SHOTS.flatMap(([ask, text]): ChatMessage[] => [{ role: "user", content: ask }, { role: "assistant", content: JSON.stringify({ text }) }]),
    {
      role: "user",
      content: `O'yin: ${o.title}. ${o.rule}\n${o.now ? "Maydon hozir ochiq." : "Duel bugun, soati alohida yoziladi."} ${score}\nOhang: ${o.angle}.${o.recent.length ? `\nBular yaqinda aytilgan, na gapini, na o'xshatishini takrorla:\n${o.recent.map((x) => `- ${x}`).join("\n")}` : ""}`,
    },
  ];
}

/** Said almost the same not long ago? (pure) */
export function saidBefore(text: string, recent: string[]): boolean {
  const key = (t: string) => new Set(foldedWords(t.replace(/\{[AB]\}/g, " ")).filter((w) => w.length > 3).map(stem));
  const mine = key(text);
  return recent.some((r) => {
    const old = key(r);
    const same = [...mine].filter((w) => old.has(w)).length;
    return same >= 3 && same / Math.min(mine.size, old.size) >= 0.5;
  });
}

/** The AI's line, or null when it cannot be posted as it is (pure). */
export function readCall(raw: unknown, recent: string[]): string | null {
  const said = (raw as { text?: unknown } | null)?.text;
  const text = typeof said === "string" ? said.trim().replace(/\s+/g, " ") : "";
  if (text.length < 40 || text.length > 280) return null;
  if (text.split("{A}").length !== 2 || text.split("{B}").length !== 2) return null;
  if (/\{[AB]\}(?:['‘’ʻʼ\p{L}-]|\s+(?:ga|ni|ning|da|dan)(?![\p{L}'‘’ʻʼ]))/u.test(text)) return null; // an ending would break the mention
  if (/[{}<>@\d]|https?:|t\.me/.test(text.replace(/\{[AB]\}/g, ""))) return null;
  return saidBefore(text, recent) ? null : text;
}

/** A new line for this duel; null = nobody could write one. */
export async function writeCall(groupId: bigint, o: { title: string; rule: string; now: boolean; wins: [number, number] }): Promise<string | null> {
  const key = `duel:said:${groupId}`;
  const recent = ((await kvGet(key)) ?? "").split("\n").filter(Boolean);
  const words = await rudeWords();
  // Groq is left out on purpose: its Uzbek is worse than the ready lines
  const models = useGemini() ? [{ model: env().GEMINI_CHAT_MODEL, timeoutMs: 14_000 }, { model: env().GEMINI_FAST_MODEL, timeoutMs: 8_000 }] : [];
  for (const m of models) {
    const messages = callPrompt({ ...o, angle: ANGLES[Math.floor(Math.random() * ANGLES.length)], recent });
    try {
      const { data } = await chatJson(messages, { ...m, only: true, temperature: 1, maxTokens: 1200 });
      const text = readCall(data, [...recent, ...SHOTS.map(([, t]) => t)]);
      if (text && !roughIn(text, [...words.allowed, ...words.blocked]).length) {
        await kvSet(key, [text, ...recent].slice(0, KEEP).join("\n"), 60 * 86400);
        return text;
      }
      logger.info({ model: m.model }, "duel call not usable");
    } catch (e) {
      logger.warn({ e: (e as Error).message, model: m.model }, "duel call not written");
    }
  }
  return null;
}
