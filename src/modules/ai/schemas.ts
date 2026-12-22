/** Strict JSON contracts for every AI response. Anything that fails validation is discarded. */
import { z } from "zod";
import { chatJson, useGroq, type ChatMessage } from "./mistral";
import { env } from "../../lib/env";
import { logger } from "../../lib/infra";

/** One possible line: what it is meant to say, and how it is said. */
const LineOption = z.object({ idea: z.string().optional().nullable(), text: z.string().max(800).default("") });
export const LineOptions = z.object({ options: z.array(LineOption).min(1).max(6) });

export const ComedianDecision = z.object({
  options: z.array(LineOption).max(6).default([]), // several answers, the judges choose
  action: z.enum(["none", "text", "meme", "voice", "video"]).default("text"), // missing = plain text; an unknown action is still rejected
  text: z.string().max(600).default(""),
  meme_idea: z.string().max(400).optional().nullable(),
  video_topic: z.string().max(100).optional().nullable(),
  clip_id: z.union([z.string(), z.number()]).optional().nullable(),
  reason: z.string().max(200).optional().nullable(),
});
export type ComedianDecision = z.infer<typeof ComedianDecision>;

export const ShortText = z.object({ text: z.string().min(1).max(800) });

/** Second look at lines before one is posted: would the group understand them, is everything in them real? */
export const LineScores = z.object({ lines: z.array(z.object({ gap: z.string().default(""), score: z.coerce.number().min(0).max(10) })).min(1) });

export const MemePlan = z.object({
  skip: z.boolean().optional(),
  image_prompt: z.string().max(800).default(""),
  top_text: z.string().max(80).default(""),
  caption: z.string().max(120).default(""),
});

export const VideoPick = z.object({ index: z.coerce.number().int().min(1).max(5).nullable(), text: z.string().max(400).nullable().default("") });

export const MemoryExtraction = z.object({
  summary: z.string().max(1200),
  topic: z.string().max(120),
  group_memories: z
    .array(z.object({ type: z.enum(["event", "inside_joke", "topic", "style", "fact"]), content: z.string().min(3).max(300) }))
    .max(10)
    .default([]),
  user_memories: z
    .array(
      z.object({
        user_id: z.string().regex(/^-?\d+$/),
        type: z.enum(["interest", "habit", "relation", "stated_fact", "trait_guess"]),
        content: z.string().min(3).max(300),
        source: z.enum(["stated", "inferred"]),
      }),
    )
    .max(15)
    .default([]),
  humor_style: z.string().max(200).optional().nullable(),
});

export const QuizItem = z.object({ question: z.string().min(3), answer: z.string().min(1), aliases: z.array(z.string()).default([]) });
export const EmojiMovie = z.object({ emojis: z.string().min(2), title: z.string().min(1), aliases: z.array(z.string()).default([]) });
export const WhoAmI = z.object({ character: z.string().min(2), aliases: z.array(z.string()).default([]), hint: z.string() });
export const YesNoAnswer = z.object({ answer: z.enum(["ha", "yo'q", "bilmadim"]), comment: z.string().max(150).default("") });
export const WordList = z.object({ items: z.array(z.string().min(2)).min(1).max(20) });

/** Call the model and validate against a schema; retries once with the validation error. */
export async function aiStructured<T extends z.ZodTypeAny>(
  schema: T,
  messages: ChatMessage[],
  opts: { model?: string; temperature?: number; maxTokens?: number; timeoutMs?: number } = {},
): Promise<{ data: z.infer<T>; meta: Awaited<ReturnType<typeof chatJson>>["meta"] }> {
  let lastErr: unknown;
  let msgs = messages;
  for (let i = 0; i < 2; i++) {
    try {
      const { data, meta } = await chatJson<unknown>(msgs, opts);
      const parsed = schema.safeParse(data);
      if (parsed.success) return { data: parsed.data, meta };
      lastErr = parsed.error;
      msgs = [
        ...messages,
        { role: "user", content: `Javobing JSON sxemaga mos emas: ${parsed.error.message.slice(0, 400)}. Faqat to'g'ri JSON qaytar.` },
      ];
    } catch (e) {
      lastErr = e;
      if ((e as Error).name === "AiUnavailableError") break;
    }
  }
  throw lastErr;
}

/** aiStructured for the bot's own voice: the banter model first, the main chat model when it fails or is out of quota. */
export async function aiBanter<T extends z.ZodTypeAny>(schema: T, messages: ChatMessage[], opts: Parameters<typeof aiStructured>[2] = {}) {
  const model = env().GROQ_BANTER_MODEL;
  if (!useGroq() || model === env().GROQ_CHAT_MODEL) return aiStructured(schema, messages, opts);
  try {
    return await aiStructured(schema, messages, { ...opts, model, maxTokens: Math.min(opts.maxTokens ?? 250, 500) });
  } catch (e) {
    logger.warn({ e: (e as Error).message, model }, "banter model failed, using the main model");
    return aiStructured(schema, messages, opts);
  }
}
