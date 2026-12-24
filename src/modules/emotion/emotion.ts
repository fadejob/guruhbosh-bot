/**
 * Emotions without an AI call.
 *  - classify(): word-weight model trained on UzEDSA. Only the classes that measured reliably are used.
 *  - bot mood: a short-lived state per group, changed by how people treat the bot.
 */
import model from "../../data/emotion.json";
import { fold, foldedWords } from "../../lib/uzbek";
import { kvGet, kvSet, kvSetNx } from "../../lib/kv";

export type Emotion = "JOY" | "ANG" | "SAD";
const CLASSES = model.classes;
const WEIGHTS = model.weights as Record<string, number[]>;
const RELIABLE = new Set(["JOY", "ANG", "SAD"]);
const MARGIN = 20; // held-out precision at this margin: JOY 0.92, ANG 0.77, SAD 0.68

export function classify(text: string): Emotion | null {
  const feats = new Set([...foldedWords(text).map((w) => w.slice(0, 6)), ...(text.match(/[\u{1F300}-\u{1FAFF}\u2764]/gu) ?? [])]);
  const score = CLASSES.map(() => 0);
  for (const f of feats) WEIGHTS[f]?.forEach((x, i) => (score[i] += x));
  const [a, b] = score.map((s, i) => ({ s, c: CLASSES[i] })).sort((x, y) => y.s - x.s);
  return a.s - b.s >= MARGIN && RELIABLE.has(a.c) ? (a.c as Emotion) : null;
}

// whole words plus personal endings only ("molsan" yes, "molxona" no)
const END = "(?:san|siz|sanda|sanku|ku|kan|a|e)?\\b";
const INSULT = new RegExp(`\\b(?:jinni|tentak|axmoq|befarosat|dovdir|lox|iflos|maraz|nedagon|ovsar|eshak|mol|kallavaram|foydasiz|bemaza|yoqol|galvars|tupoy|ovozingni ochir|ogzingni yum|jim bol|yomon bot)${END}`);
const PRAISE = new RegExp(`\\b(?:zor|malades|yasha|qoyil|gap yoq|daxshat|raxmat|barakalla|top bot|yaxshi koraman)${END}`);

export type Treatment = "insult" | "praise" | null;
/** How a message addressed to the bot treats the bot. */
export function treatment(text: string): Treatment {
  const f = fold(text);
  if (INSULT.test(f)) return "insult";
  if (PRAISE.test(f)) return "praise";
  return null;
}

const QUESTION = /\b(?:qaysi|qancha|nechta|necha|nechchi\w*|kim|qachon|qayer\w*|nega|nimaga|qanday|qanaqa)\b|\bnima(?:ga)?\b.*\?/;
// said to the bot about its own message ("bu manosiz", "tushunmadim"); somebody's life being meaningless is not a complaint
const COMPLAINT = /\b(?:manosiz|mantiqsiz|tushunarsiz|bemani|tugallanmagan|tugamagan|manosi yoq|mantiq(?:i)? yoq|mantigi yoq|tushunmadi(?:m|k)|tushunib bolma(?:di|ydi)|nima deganing|nima demoqchi(?:san)?|kulgili emas|kulgisi qani)(?:ku|a|e|san|gap)?\b/;
export const isComplaint = (text: string): boolean => {
  const f = fold(text);
  return COMPLAINT.test(f) && !/\b(?:xayot|umr|yasha)/.test(f);
};

// the trained model misses short everyday complaints
const DOWN = /\b(?:charchadi(?:m|k)|charchab|xafaman|xafa boldim|kuchim (?:yoq|qolmadi)|yigla\w*|siqil\w*|ezilib|tushkun\w*|yolgizman|xech kimga kerak\w*|kasal(?:man|di)?|boshim ogri\w*|xolim yoq|omadim yoq|kayfiyat(?:im)? (?:yoq|yomon|tushib)\w*|ishdan (?:boshadim|boshatish\w*|xayda\w*)|vafot\w*|janoza\w*|ajrash\w*|kasalxona\w*|dardim\w*|stress\w*|depress\w*|yuragim (?:ogri|siqil|ezil)\w*|axvolim yomon|imtixondan yiqil\w*|urib (?:oldi|olish|ket)\w*|avariya\w*|ogirla(?:b|t|di)\w*|yoqotib qoy\w*|operatsiya\w*)\b/;

export type Situation = "insult" | "complaint" | "sad" | "angry" | "question" | "joy" | "talk";
/** What kind of answer a message needs; `toBot` = it answers one of the bot's own messages. */
export function situation(text: string, toBot = false): Situation {
  if (treatment(text) === "insult") return "insult";
  if (toBot && isComplaint(text)) return "complaint";
  const e = classify(text);
  if (e === "SAD" || DOWN.test(fold(text))) return "sad";
  if (e === "ANG") return "angry";
  if (QUESTION.test(fold(text))) return "question";
  return e === "JOY" ? "joy" : "talk";
}

/** Extra help for messages where a plain answer is not enough. */
export const HINTS: Partial<Record<Situation, string>> = {
  insult: "U senga qo'pollik qildi: bo'sh kelma, uzr so'rama, achchiq javob qaytar. Uyatli so'z va tahdid yo'q.",
  complaint: "U oldingi gapingni tushunmadi yoki mantiqsiz dedi. O'sha gapni davom ettirma, yomon aytganingni istamay bo'lsa ham tan ol.",
  sad: "Yozgan odam xafa yoki charchagan: ustidan kulma, maqtanma, raqiblikni tilga olma. Aynan aytgan gapiga qisqa va samimiy dalda ber.",
  question: "Bu savol: aynan shunga to'g'ri va aniq javob ber. Javob to'liq gap bo'lsin, nima haqida so'ralgani unda aytilsin, faqat undan keyin raqibdek tegishing mumkin. Javobning nomi bilan odamga murojaat qilma. Bilmasang, bilmasligingni ayt.",
};

/** What the bot feels while answering; one is drawn for every answer. "mehr" is only for people who are down. */
export const FEELINGS = {
  jahl: "jahling chiqib turibdi, keskin va qisqa gapirasan",
  kinoya: "kinoya bilan gapirasan",
  qaysarlik: "qaysarsan, gapiga qo'shilmaysan",
  maqtanchoqlik: "o'zingni eng zo'r deb bilasan, maqtanib gapirasan",
  mensimaslik: "raqibingni nazarga ilmaysan, yuqoridan gapirasan",
  shubha: "hech kimga ishonmaysan, hamma g'irrom deb o'ylaysan",
  alam: "alam qilib turibdi, lekin yashirasan",
  injiqlik: "injiqsan, erinib nolib gapirasan",
  janjal: "bahs qidiryapsan, uni bellashuvga chorlaysan",
  mehr: "raqiblikni unutgansan, iliq va samimiy gapirasan",
} as const;
export type Feeling = keyof typeof FEELINGS;
/** Random, never the same twice in a row; only a few situations narrow the choice (pure). */
export function pickFeeling(kind: Situation, last?: string | null, rand: () => number = Math.random): Feeling {
  const fitting: Partial<Record<Situation, Feeling[]>> = { sad: ["mehr"], insult: ["jahl", "kinoya", "qaysarlik"], complaint: ["alam", "injiqlik", "qaysarlik"], angry: ["kinoya", "mensimaslik", "qaysarlik"] };
  const all = fitting[kind] ?? (Object.keys(FEELINGS) as Feeling[]).filter((f) => f !== "mehr");
  const fresh = all.length > 1 ? all.filter((f) => f !== last) : all;
  return fresh[Math.floor(rand() * fresh.length)];
}

/** Ready answers for when nothing the AI wrote was good enough: plain, always true, fit any message of that kind. */
export const SAFE_LINES: Record<Situation, string[]> = {
  insult: ["baland gapirganing bilan haq bo'lib qolmaysan", "haqorat dalil emas. gaping bo'lsa, gapir", "og'zing katta ekan. o'yinda ham shunaqamisan", "shu gapni maydonda ayt, tentak"],
  complaint: ["mayli, yomon aytibman. lekin tan olishimga o'rganib qolma", "ha, bu safar gapim o'xshamadi. xursand bo'laver"],
  sad: ["bugun senga tegmayman. o'zingni qiynama, ozgina dam ol", "bunaqa kunlar o'tadi. gaplashging kelsa, shu yerdaman"],
  angry: ["jahling chiqdimi? yaxshi, endi teng bo'ldik", "baqirma, eshityapman. dalil ayt"],
  question: ["buni aniq bilmayman. bilmasligimni aytdim, shunga ham xursand bo'l", "aniq javobim yo'q. yolg'on aytib, senga kulgi bo'lmayman"],
  joy: ["xursand bo'lib ol, vaqting bor ekan. men bilan o'ynasang, kayfing tushadi", "kayfiyating zo'r ekan, buzishga hozircha erinyapman"],
  talk: ["nima demoqchisan, ochiqroq yoz", "gapingni tushunmadim, to'liqroq ayt", "bunga darrov javob topolmadim, birinchi marta"],
};

const MOODS = [
  "bugun o'zingni yengilmas deb bilasan",
  "zerikib turibsan, kim bilan bahslashsam deb qidiryapsan",
  "kinoyachisan, hammaning gapida ilmoq topasan",
  "kimdir g'irromlik qilyapti deb shubhalanasan",
  "injiqsan, mayda narsaga ham jahling chiqadi",
  "hammaga yuqoridan qaraysan",
];
const moodKey = (groupId: bigint) => `mood:${groupId}`;

export async function reactMood(groupId: bigint, t: Treatment) {
  if (t === "insult") await kvSet(moodKey(groupId), "jahling chiqqan: seni haqorat qilishdi, hali unutmading, gaplaring achchiqroq", 40 * 60);
  if (t === "praise") await kvSet(moodKey(groupId), "maqtov eshitding, burning ko'tarilgan, o'zingdan mamnunsan", 40 * 60);
}

/** Current mood; a new random one is chosen every two hours. */
export async function currentMood(groupId: bigint): Promise<string> {
  const cur = await kvGet(moodKey(groupId));
  if (cur) return cur;
  const next = MOODS[Math.floor(Math.random() * MOODS.length)];
  return (await kvSetNx(moodKey(groupId), next, 2 * 3600)) ? next : ((await kvGet(moodKey(groupId))) ?? next);
}
