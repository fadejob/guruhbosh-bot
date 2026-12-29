/** The words that call people out to a duel, written by the AI for this very game; the ready lines only stand in when it does not answer. */
import { env } from "../../lib/env";
import { logger } from "../../lib/infra";
import { kvGet, kvSet } from "../../lib/kv";
import { foldedWords, stem } from "../../lib/uzbek";
import { chatJson, useGemini, type ChatMessage } from "../ai/mistral";
import { roughEnough, groupWords } from "../rival/rude";

/** pair = two members, the bot is the host; the others are the bot's own challenge to one person and why it comes. */
export type CallKind = "pair" | "call" | "asked" | "debt" | "revenge";
export interface CallFor {
  kind: CallKind;
  title: string;
  rule: string;
}
const KEEP = 12;

/** One of these a time, so that two calls in a row do not even begin alike. */
export const PAIR_ANGLES = [
  "yilning markaziy jangi e'lon qilinyapti, savol bilan guruhni qizdir", "qadimiy doston: ikki pahlavon maydonga chiqyapti", "final oldidan raqiblarga ilhom beruvchi murabbiy nutqi", "bo'ron oldidagi sukunat, taranglik asta kuchayadi", "tarix yozilayotgan kun, bugungi nom eslab qolinadi",
  "ikki teng kuch: olov va po'lat to'qnashuvi", "taxt bitta, da'vogar ikkita", "jasorat haqida: maydonga chiqqanning o'zi mard", "stadion chiroqlari yonyapti, jarchi raqiblarni birma-bir chaqiryapti", "ikki sher bitta maydonda, hech biri yo'l bermaydi",
];
export const OWN_ANGLES = [
  "o'ziga haddan tashqari ishongan chempiondek", "sovuqqon va qisqa, har so'zi og'ir", "teatrdagidek jahl bilan", "raqibni kinoyali maqtab, keyin maydonga chorlab", "qadimgi sarkarda elchi yuborgandek",
  "uzoq kutib sabri tugagandek", "raqibning mardligiga savol tashlab", "g'alabasini oldindan nishonlayotgandek",
];

/** How a good call sounds; the wording is refused if it comes back (see writeCall). */
const PAIR_SHOTS: [ask: string, text: string][] = [
  ["O'yin: Shashka. Ohang: taxt bitta, da'vogar ikkita.", "Bugun markaziy qarshilikni ko'ramiz! Taxt bitta, da'vogar esa ikkita: {A} toj uchun keldi, {B} uni hech kimga bermoqchi emas. Damkalar uchadi, asablar taranglashadi. Mardlar, taxta sizniki!"],
  ["O'yin: X-O. Ohang: bo'ron oldidagi sukunat.", "Eshityapsizmi, qanday jimlik? Bo'ron oldidan shunday bo'ladi. Bir tomonda {A}, bir tomonda {B}, o'rtada to'qqizta katak va bitta haqiqat. Bugun taxtada qon to'kiladimi yoki aql g'olib keladimi? Yuragingizga ishoning, olg'a!"],
];
const OWN_SHOTS: [ask: string, text: string][] = [
  ["O'yin: Shashka. Sabab: o'zing chaqiryapsan. Ohang: sovuqqon va qisqa.", "{A}, taxtani terib qo'ydim, oq donalar senga. Bu mendan oxirgi yaxshilik."],
  ["O'yin: UNO. Sabab: u oxirgi o'yinda seni yutgan. Ohang: teatrdagidek jahl bilan.", "O'sha kundan beri kartalarga qarasam, faqat sening tirjayganingni ko'raman. {A}, bugun o'sha kulgini qaytarib olaman, kartangni ol!"],
];
const WHY: Record<Exclude<CallKind, "pair">, string> = {
  call: "o'zing uni tanlab, chaqiryapsan",
  asked: "u o'zi sendan duel so'radi, sen qabul qilyapsan",
  debt: "u oxirgi o'yinda seni yutgan, sen qarzingni olgani kelyapsan",
  revenge: "u seni ketma-ket bir necha marta yutgan, sen baribir chekinmaysan",
};

const COMMON = `Jonli, to'g'ri va tushunarli o'zbekcha, lotin yozuvi. Har gapi tugal va mantiqli bo'lsin, so'zma-so'z tarjimaga o'xshamasin.
Qoidani takrorlama: u matn ostida bor. Bilmagan narsangni to'qima: soat, natija, odamning ishi yoki fe'li haqida gapirma. Raqamni son bilan yozma. Tashqi ko'rinish, millat, din, sog'liq, oila va pul haqida gap yo'q, haqorat va tahdid yo'q. Emoji, sarlavha va qo'shtirnoq yo'q.
Faqat JSON: {"text":"..."}`;
const PAIR_SYSTEM = `Sen ZARDA: Telegram'dagi do'stlar guruhida katta janglarni e'lon qiladigan jarchisan. Ikki a'zoni duelga chorlaysan, o'zing o'ynamaysan.
Matn tantanali, go'zal va ruhlantiruvchi: o'qigan odamning eti jimirlasin, raqiblarning esa o'ynagisi kelsin. 3-4 ta qisqa, ohangdor gap, hammasi 330 belgidan oshmasin. Katta kirish, keskin savol yoki qarama-qarshilik, oxirida ikkalasini ruhlantiradigan bitta kuchli gap.
Dramatik ibora mumkin ("bugun taxtada qon to'kiladimi"), lekin u o'yin haqidagi ko'chma ma'no bo'lsin. Shu o'yinning bitta narsasini (katak, damka, karta, zar, sakrash) go'zal tasvirga aylantir. Masxara va mayda hazil emas, ulug'vorlik.
Raqiblar ismi o'rniga aynan {A} va {B} yoz: har biri bir marta, qo'shimchasiz ({A}ning, {B}ga kabi yozma). Ikkalasiga teng hurmat, kim yutishini aytma. Guruhni tomoshaga chaqirma: maydonga faqat shu ikkovi kiradi.
${COMMON}`;
const OWN_SYSTEM = `Sen ZARDA: Telegram'dagi do'stlar guruhining asabiy, maqtanchoq va yengilmasman deb yuradigan raqibisan. Bir a'zoni o'zingga qarshi duelga chaqirasan.
1-3 ta qisqa gap, 220 belgidan oshmasin. O'qigan odam kulib yuborsin va "hozir ko'rsatib qo'yaman" deb tugmani bossin. O'zingga ortiqcha ishonganing kulgili bo'lsin. Shu o'yinning bitta narsasini (katak, damka, karta, zar, to'p) ishlat.
Raqib ismi o'rniga aynan {A} yoz: bir marta, qo'shimchasiz ({A}ning, {A}ga kabi yozma), "sen" deb gapir.
${COMMON}`;

export function callPrompt(o: CallFor & { angle: string; recent: string[] }): ChatMessage[] {
  const pair = o.kind === "pair";
  return [
    { role: "system", content: pair ? PAIR_SYSTEM : OWN_SYSTEM },
    ...(pair ? PAIR_SHOTS : OWN_SHOTS).flatMap(([ask, text]): ChatMessage[] => [{ role: "user", content: ask }, { role: "assistant", content: JSON.stringify({ text }) }]),
    {
      role: "user",
      content: `O'yin: ${o.title}. ${o.rule}\n${o.kind === "pair" ? "" : `Sabab: ${WHY[o.kind]}. `}Ohang: ${o.angle}.${o.recent.length ? `\nBular yaqinda aytilgan, na gapini, na o'xshatishini takrorla:\n${o.recent.map((x) => `- ${x}`).join("\n")}` : ""}`,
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
export function readCall(raw: unknown, recent: string[], kind: CallKind = "pair"): string | null {
  const said = (raw as { text?: unknown } | null)?.text;
  const text = typeof said === "string" ? said.trim().replace(/\s+/g, " ") : "";
  const count = (who: string) => text.split(who).length - 1;
  if (text.length < 40 || text.length > (kind === "pair" ? 420 : 280)) return null;
  if (count("{A}") !== 1 || count("{B}") !== (kind === "pair" ? 1 : 0)) return null;
  if (/\{[AB]\}(?:['‘’ʻʼ\p{L}-]|\s+(?:ga|ni|ning|da|dan)(?![\p{L}'‘’ʻʼ]))/u.test(text)) return null; // an ending would break the mention
  if (/[{}<>@\d]|https?:|t\.me/.test(text.replace(/\{[AB]\}/g, ""))) return null;
  return saidBefore(text, recent) ? null : text;
}

/** The group waits no longer than this for the AI; then a ready line goes out. */
export const WAIT_MS = 10_000;
const SPARE_AFTER_MS = 5_000;

/** The best writer's line if it comes in time; the quick one starts when the first fails or is slow, and stands in at the end. Both return null instead of failing. */
export async function inTime(best: () => Promise<string | null>, quick: () => Promise<string | null>, wait = WAIT_MS, spareAfter = SPARE_AFTER_MS): Promise<string | null> {
  const timers: NodeJS.Timeout[] = [];
  const after = (ms: number) => new Promise<null>((r) => void timers.push(setTimeout(() => r(null), ms)));
  let second: string | null = null;
  const first = best();
  const spare = Promise.race([first, after(spareAfter)]).then(async (t) => t ?? (second = await quick()));
  const end = after(wait);
  try {
    return (await Promise.race([first, end])) ?? (await Promise.race([spare, end])) ?? second;
  } finally {
    timers.forEach(clearTimeout);
  }
}

/** A new line for this duel; null = nobody could write one in time. */
export async function writeCall(groupId: bigint, o: CallFor): Promise<string | null> {
  if (!useGemini()) return null; // Groq is left out on purpose: its Uzbek is worse than the ready lines
  const pair = o.kind === "pair";
  const key = `${pair ? "duel" : "rival"}:said:${groupId}`;
  const [said, words] = await Promise.all([kvGet(key), groupWords(groupId)]);
  const recent = (said ?? "").split("\n").filter(Boolean);
  const angles = pair ? PAIR_ANGLES : OWN_ANGLES;
  const messages = callPrompt({ ...o, angle: angles[Math.floor(Math.random() * angles.length)], recent });
  const by = (model: string) => async () => {
    try {
      const { data } = await chatJson(messages, { model, timeoutMs: WAIT_MS, only: true, temperature: 1, maxTokens: 1500 });
      const text = readCall(data, [...recent, ...(pair ? PAIR_SHOTS : OWN_SHOTS).map(([, t]) => t)], o.kind);
      if (text && roughEnough(text, pair ? { allowed: [], blocked: [...words.allowed, ...words.blocked] } : words)) return text;
      logger.info({ model, kind: o.kind }, "duel call not usable");
    } catch (e) {
      logger.warn({ e: (e as Error).message, model }, "duel call not written");
    }
    return null;
  };
  const text = await inTime(by(env().GEMINI_CHAT_MODEL), by(env().GEMINI_FAST_MODEL));
  if (text) await kvSet(key, [text, ...recent].slice(0, KEEP).join("\n"), 60 * 86400);
  return text;
}
