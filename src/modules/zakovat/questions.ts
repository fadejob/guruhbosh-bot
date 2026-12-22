/**
 * The Sunday questions: three from every two texts of the week, four options each.
 * The dataset's own checked questions come first, and the AI never writes again what is already there: it only writes the
 * ones a text has no ready question for. Every question it writes is answered blind by another model from the texts alone,
 * and only one that it gets right is kept.
 */
import { z } from "zod";
import { env } from "../../lib/env";
import { logger } from "../../lib/infra";
import { aiAvailable, useGemini, useGroq, type ChatMessage } from "../ai/mistral";
import { aiFirstOf, aiStructured } from "../ai/schemas";

export interface SourceText {
  key: string;
  title: string;
  body: string;
  lesson: string | null;
  bank: unknown;
}
/** A question with the right option first. */
export interface Draft {
  question: string;
  options: string[];
  explanation: string;
  textKeys: string[];
}

const Written = z.object({
  questions: z
    .array(z.object({ question: z.string().min(15).max(420), options: z.array(z.string().min(1).max(90)).length(4), explanation: z.string().max(400).default("") }))
    .min(1)
    .max(6),
});
const Pick = z.object({ choice: z.coerce.number().int().min(0).max(3) });

export function bankOf(t: SourceText): Draft[] {
  const items = Array.isArray(t.bank) ? (t.bank as { q?: unknown; o?: unknown }[]) : [];
  return items
    .filter((b) => typeof b.q === "string" && Array.isArray(b.o) && b.o.length === 4 && b.o.every((x) => typeof x === "string"))
    .map((b) => ({ question: b.q as string, options: b.o as string[], explanation: "", textKeys: [t.key] }));
}

/** Plain checks every question must pass, whoever wrote it (pure). */
export function sound(d: Pick<Draft, "question" | "options">): boolean {
  const opts = d.options.map((o) => o.trim().toLowerCase());
  return (
    d.question.trim().length >= 15 &&
    d.options.length === 4 &&
    new Set(opts).size === 4 &&
    opts.every((o) => o.length > 0 && o.length <= 90 && !/^(hammasi|hech biri|barchasi)/.test(o)) &&
    !opts.some((o) => d.question.toLowerCase().includes(o) && o.length > 12) // the answer is not printed in the question
  );
}

const textBlock = (texts: SourceText[]) => texts.map((t, i) => `MATN ${i + 1}: ${t.title}\n${t.body}${t.lesson ? `\nXulosa: ${t.lesson}` : ""}`).join("\n\n");

function writePrompt(texts: SourceText[], count: number): ChatMessage[] {
  const examples = texts.flatMap(bankOf).slice(0, 4).map((d) => JSON.stringify({ question: d.question, options: d.options }));
  return [
    {
      role: "system",
      content: `Sen o'zbek "Zakovat" intellektual o'yini uchun savol tuzuvchisan. Savollar faqat berilgan matnlarga asoslanadi, lekin matndan so'zma-so'z ko'chirilmaydi: o'yinchi matnni o'qigan va o'ylagan bo'lsa topadi, o'qimagan bo'lsa mantiq bilan taxmin qilishi mumkin.
Qoidalar:
- Har savol matndagi boshqa-boshqa faktga tayanadi; to'g'ri javob matndan aniq kelib chiqadi, bahsli emas.
- "Nega?", "Nima uchun?", "Bu nimani ko'rsatadi?" kabi o'ylatadigan savollar yaxshi; quruq sana yoki raqam so'rash kamroq bo'lsin.
- Savol 1-3 gap, 300 belgidan oshmaydi, adabiy va tushunarli o'zbek lotin yozuvida.
- Aniq 4 variant: BIRINCHISI to'g'ri. Qolgan uchtasi bir xil turdagi, uzunligi o'xshash, ishonarli, lekin matnga ko'ra aniq noto'g'ri. "Hammasi", "hech biri" yo'q. Har variant 60 belgigacha.
- To'g'ri javob savol matnida aytilib qo'yilmaydi.
- "explanation": nega to'g'ri ekanini bir gap bilan.
Faqat JSON: {"questions":[{"question":"","options":["to'g'ri","","",""],"explanation":""}]}`,
    },
    { role: "user", content: `${textBlock(texts)}\n\n${examples.length ? `Shu matnlarga tekshirilgan namuna savollar (uslub uchun, ularni takrorlama):\n${examples.join("\n")}\n\n` : ""}Ikkala matndan ham foydalanib, aniq ${count} ta savol tuz.` },
  ];
}

/** Another model answers the question from the texts alone; true when it finds the right option. */
async function solvable(texts: SourceText[], d: Draft): Promise<boolean | null> {
  const order = [0, 1, 2, 3].sort(() => Math.random() - 0.5);
  const messages: ChatMessage[] = [
    { role: "system", content: `Matnlarni o'qib, savolga eng to'g'ri variantni tanla. Faqat JSON: {"choice": 0-3}` },
    { role: "user", content: `${textBlock(texts)}\n\nSavol: ${d.question}\n${order.map((o, i) => `${i}) ${d.options[o]}`).join("\n")}` },
  ];
  const readers = [...(useGemini() ? [{ model: env().GEMINI_FAST_MODEL, timeoutMs: 15_000 }] : []), ...(useGroq() ? [{ model: env().GROQ_SPARE_MODEL, timeoutMs: 20_000 }] : [])];
  try {
    const { data } = await aiFirstOf(readers, Pick, messages, { temperature: 0, maxTokens: 300 });
    return order[data.choice] === 0;
  } catch {
    return null; // nobody could read it
  }
}

/** Ready questions, one from each text first so every text is asked about, then the rest (pure). */
export function fromBank(texts: SourceText[], count: number, rand: () => number = Math.random): Draft[] {
  const per = texts.map((t) => bankOf(t).filter(sound).sort(() => rand() - 0.5));
  const out: Draft[] = [];
  for (let round = 0; out.length < count && per.some((p) => p.length > round); round++)
    for (const p of per) if (out.length < count && p[round] && !out.some((d) => d.question === p[round].question)) out.push(p[round]);
  return out;
}

/** `count` questions from these texts: the ready ones, and only for what is missing, written and checked by the AI. */
export async function questionsFrom(texts: SourceText[], count: number): Promise<Draft[]> {
  const kept = fromBank(texts, count);
  const missing = count - kept.length;
  if (missing <= 0 || !aiAvailable()) return kept;
  const keys = texts.map((t) => t.key);
  try {
    const { data } = await aiStructured(Written, writePrompt(texts, missing + 1), { temperature: 0.5, maxTokens: 2500, timeoutMs: 60_000 });
    const seen = new Set(kept.map((d) => d.question));
    const drafts = data.questions.map((q) => ({ ...q, options: q.options.map((o) => o.trim()), textKeys: keys })).filter((d) => sound(d) && !seen.has(d.question));
    const checks = await Promise.all(drafts.map((d) => solvable(texts, d)));
    const written = drafts.filter((_, i) => checks[i] === true).slice(0, missing);
    logger.info({ texts: keys, missing, written: written.length }, "zakovat questions written for texts without ready ones");
    return [...kept, ...written];
  } catch (e) {
    logger.warn({ e: (e as Error).message, texts: keys }, "zakovat questions not written");
    return kept;
  }
}
