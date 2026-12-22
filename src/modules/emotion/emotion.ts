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
const INSULT = new RegExp(`\\b(?:jinni|tentak|axmoq|ovsar|eshak|mol|kallavaram|foydasiz|bemaza|yoqol|galvars|tupoy|ovozingni ochir|ogzingni yum|jim bol|yomon bot)${END}`);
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
/** One-line hint for the prompt; the AI still decides the final tone. */
export function emotionHint(text: string): string {
  const t = treatment(text);
  if (t === "insult") return "U senga qo'pollik qildi: jahling chiqsin, qattiq va kesib qaytar, bo'sh kelma, uzr ham so'rama. So'kinma.";
  const e = classify(text);
  if (e === "SAD") return "Yozgan odam xafa yoki charchaganga o'xshaydi: ustidan kulma, avval tushun, keyin qisqa dalda yoki motivatsiya ber.";
  if (e === "ANG") return "Yozgan odam asabiylashganga o'xshaydi: yonini ol yoki vaziyatni hazilga bur, o'zini battar qizdirma.";
  if (QUESTION.test(fold(text))) return "Bu savol: avval aynan shu savolga to'g'ri va aniq javobni ayt, keyin xohlasang bir og'iz hazil qo'sh. Javobni bilmasang, bilmasligingni ayt.";
  if (e === "JOY") return "Yozgan odamning kayfiyati zo'r: unga qo'shil, ustidan do'stona kul.";
  return "";
}

const MOODS = [
  "kayfing zo'r, gapga to'lib-toshgansan",
  "zerikib turibsan, janjal emas, qiziq gap qidiryapsan",
  "kinoyachisan, hammaning gapida ilmoq topasan",
  "faylasufsan, oddiy gapni ham hayot haqidagi xulosaga aylantirasan",
  "injiqsan, mayda narsaga ham nolib kulgili qilasan",
  "mehribonsan, lekin baribir tegib qo'yasan",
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
