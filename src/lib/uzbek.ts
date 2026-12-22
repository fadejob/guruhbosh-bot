/** AI-free Uzbek text helpers: Latin/Cyrillic conversion, spelling folding, light stemming. */

const TO_LATIN: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "yo", ж: "j", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o",
  п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "x", ц: "s", ч: "ch", ш: "sh", щ: "sh", ъ: "", ы: "i", ь: "", э: "e", ю: "yu",
  я: "ya", ў: "o", қ: "q", ғ: "g", ҳ: "x",
};
const PAIRS: [RegExp, string][] = [
  [/o'/g, "ў"], [/g'/g, "ғ"], [/sh/g, "ш"], [/ch/g, "ч"], [/yo/g, "ё"], [/yu/g, "ю"], [/ya/g, "я"], [/ye/g, "е"], [/(^|\s)e/g, "$1э"],
];
const SINGLE: Record<string, string> = {
  a: "а", b: "б", v: "в", g: "г", d: "д", e: "е", j: "ж", z: "з", i: "и", y: "й", k: "к", l: "л", m: "м", n: "н", o: "о", p: "п",
  r: "р", s: "с", t: "т", u: "у", f: "ф", x: "х", h: "ҳ", q: "қ", "'": "ъ",
};

export const plainApostrophe = (s: string) => s.replace(/[‘’ʻʼ`´]/g, "'");

export function toCyrillic(latin: string): string {
  let s = plainApostrophe(latin.toLowerCase());
  for (const [re, to] of PAIRS) s = s.replace(re, to);
  return [...s].map((c) => SINGLE[c] ?? c).join("");
}

/** One canonical spelling for both alphabets and sloppy typing. Must stay identical to fold() in scripts/build-datasets.py. */
export function fold(text: string): string {
  return [...text.toLowerCase()]
    .map((c) => TO_LATIN[c] ?? c)
    .join("")
    .replace(/[‘’ʻʼ`'´]/g, "")
    .replace(/(?<![cs])h/g, "x")
    .replace(/(.)\1{2,}/g, "$1");
}

export const foldedWords = (text: string): string[] => fold(text).match(/[a-z]{2,}/g) ?? [];

/** Does a folded word start with this folded key? Short keys only accept a grammatical ending ("toy" → "toyga", not "toyota"). */
export function wordMatches(word: string, key: string): boolean {
  if (key.length > 3) return word.startsWith(key);
  return word.startsWith(key) && /^(|ga|ka|qa|ni|da|dan|ning|im|ing|i|si|lar\w*)$/.test(word.slice(key.length));
}

const SUFFIX = /(larimizni|larimiz|laringni|laring|larini|lari|larga|larni|larda|lardan|lar|ning|imiz|ingiz|gacha|dagi|dan|ni|ga|ka|qa|da|im|ing|si|i)$/;

/** Strip Uzbek case/possessive endings ("darslarimizni" → "dars") while keeping at least 4 letters. */
export function stem(word: string): string {
  let w = plainApostrophe(word.toLowerCase());
  for (let i = 0; i < 3; i++) {
    const cut = w.replace(SUFFIX, "");
    if (cut === w || cut.replace(/'/g, "").length < 4) break;
    w = cut;
  }
  return w;
}

const CUT_SHORT = /^(?!.*mas$|nafas$|xullas$|palas$|atlas$|bexavas$|xavas$)\w{3,}as$/; // "qilas", "kechiras" for "qilasan", "kechirasan"
const FORMAL = /^siz(?:ni|ga|ning|dan|da)?$|mang$|(?<!de)ngiz$|gansiz$|[ae]ysiz$|(?:kel|qil|bor|ol|yoz|ber|tur|kor|ayt|yur|chiq|bol|ot|ich|tush|kut)asiz$/; // "so'ramang", "keldingiz", "kelasiz"; not "foydasiz"
/** Slips the AI makes when it talks to one friend: words cut short and "siz" forms (pure). */
export const slipsIn = (text: string): string[] => foldedWords(text).filter((w) => CUT_SHORT.test(w) || FORMAL.test(w));
