/**
 * AI client (stateless REST): Gemini for the bot's own lines, Groq for everything else and as its stand-in (both with round-robin keys),
 * Mistral as the alternative provider.
 * - timeout + retry with backoff on 429/5xx
 * - simple circuit breaker so a Mistral outage never blocks the rest of the bot
 */
import { env } from "../../lib/env";
import { logger, sleep } from "../../lib/infra";
import { recordCall, recordTokens } from "./usage";

const BASE = "https://api.mistral.ai/v1";

export type ChatMessage =
  | { role: "system" | "assistant"; content: string }
  | { role: "user"; content: string | Array<{ type: "text"; text: string } | { type: "image_url"; image_url: string }> };

export interface ChatResult {
  text: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
}

export class AiUnavailableError extends Error {
  override name = "AiUnavailableError"; // callers tell it apart by name
  constructor(message: string, readonly retryMs = Infinity) {
    super(message);
  }
}

// ---- providers ----
type Provider = "gemini" | "groq" | "mistral";
/** Which key answered: chatOnce counts the tokens against it (admin panel usage). */
const answeredBy = new WeakMap<Response, { provider: Provider; key: string }>();
const BASES: Record<Provider, string> = { gemini: "https://generativelanguage.googleapis.com/v1beta/openai", groq: "https://api.groq.com/openai/v1", mistral: BASE };

const keyList = (s: string) => s.split(/[,\s]+/).filter(Boolean);
export const groqKeys = () => keyList(env().GROQ_API_KEYS);
export const geminiKeys = () => keyList(env().GEMINI_API_KEYS);
export const useGroq = () => groqKeys().length > 0;
export const useGemini = () => geminiKeys().length > 0;
const isGemini = (model: string) => model.startsWith("gemini");

// round-robin over keys; a key that got 429 rests until its retry-after passes, but only for that model: limits are counted per model
let rr = Math.floor(Math.random() * 1000);
const keyRestUntil = new Map<string, number>();
const restId = (key: string, model: string) => `${model}|${key}`;
export function pickKey(keys = groqKeys(), now = Date.now(), model = ""): string | null {
  for (let i = 0; i < keys.length; i++) {
    const k = keys[(rr + i) % keys.length];
    if ((keyRestUntil.get(restId(k, model)) ?? 0) <= now) {
      rr = (rr + i + 1) % keys.length;
      return k;
    }
  }
  return null;
}
export function restKey(key: string, ms: number, model = "") {
  keyRestUntil.set(restId(key, model), Date.now() + ms);
}
/** How long until some key may be used for this model again. */
const groqWait = (keys: string[], model: string) => Math.min(...keys.map((k) => (keyRestUntil.get(restId(k, model)) ?? 0) - Date.now()));
const MAX_WAIT_MS = 4000; // longer than this another model answers sooner
const LAST_WAIT_MS = 25_000; // every model is busy: a per-minute limit is worth waiting for, a daily one is not

// ---- circuit breaker (per provider) ----
const breaker: Record<Provider, { failures: number; openUntil: number }> = {
  gemini: { failures: 0, openUntil: 0 },
  groq: { failures: 0, openUntil: 0 },
  mistral: { failures: 0, openUntil: 0 },
};
const providerUp = (p: Provider) => Date.now() > breaker[p].openUntil;
export function aiAvailable() {
  return (useGemini() && providerUp("gemini")) || providerUp(useGroq() ? "groq" : "mistral");
}
function recordFailure(p: Provider) {
  const b = breaker[p];
  if (++b.failures >= 5) {
    b.openUntil = Date.now() + 60_000;
    b.failures = 0;
    logger.warn({ provider: p }, "AI circuit opened for 60s");
  }
}

async function request(
  path: string,
  init: RequestInit & { timeoutMs?: number; retries?: number; provider?: Provider; model?: string },
): Promise<Response> {
  const provider = init.provider ?? "mistral";
  const model = init.model ?? "";
  if (!providerUp(provider)) throw new AiUnavailableError(`${provider} circuit open`);
  const keys = provider === "groq" ? groqKeys() : [env().MISTRAL_API_KEY];
  // groq: one attempt per key (rotation) + backoff retries; mistral: plain retries
  const attempts = (init.retries ?? 2) + (provider === "groq" ? keys.length : 0);
  let lastErr: unknown;
  for (let attempt = 0; attempt <= attempts; attempt++) {
    const key = provider === "groq" ? pickKey(keys, Date.now(), model) : keys[0];
    if (!key) {
      const wait = groqWait(keys, model);
      if (wait > MAX_WAIT_MS) throw new AiUnavailableError(`groq limit reached for ${model}`, wait); // not an outage: the breaker stays closed
      await sleep(Math.max(wait, 200));
      continue;
    }
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), init.timeoutMs ?? 20_000);
    try {
      const res = await fetch(BASES[provider] + path, {
        ...init,
        signal: ctrl.signal,
        headers: { Authorization: `Bearer ${key}`, ...(init.headers ?? {}) },
      }).catch((e) => {
        recordCall(provider, key, model, 0, null, { error: (e as Error).message });
        throw e;
      });
      clearTimeout(t);
      if (res.ok) {
        breaker[provider].failures = 0;
        recordCall(provider, key, model, res.status, res.headers);
        answeredBy.set(res, { provider, key });
        return res;
      }
      const body = await res.text();
      lastErr = new Error(`${provider} ${path} ${res.status}: ${body.slice(0, 300)}`);
      const ra = Number(res.headers.get("retry-after")) || 0;
      recordCall(provider, key, model, res.status, res.headers, { error: body.slice(0, 200), ...(provider === "groq" && res.status === 429 ? { restMs: Math.max(ra * 1000, 1000) } : {}) });
      if (res.status === 429 || res.status >= 500) {
        if (provider === "groq" && res.status === 429) {
          restKey(key, Math.max(ra * 1000, 1000), model);
          continue; // switch to the next key immediately
        }
        await sleep(Math.max(ra * 1000, 600 * 2 ** Math.min(attempt, 3)));
        continue;
      }
      throw lastErr; // 4xx: do not retry
    } catch (e) {
      clearTimeout(t);
      lastErr = e;
      if (/^(groq|mistral) /.test((e as Error).message ?? "") && !/ (429|5\d\d):/.test((e as Error).message)) break;
      await sleep(500 * 2 ** Math.min(attempt, 3));
    }
  }
  if (/ 429:/.test((lastErr as Error)?.message ?? "")) throw new AiUnavailableError((lastErr as Error).message);
  recordFailure(provider);
  throw lastErr;
}

/**
 * One Gemini call inside one time limit. Its free models are often overloaded, so nothing is waited for:
 * a key without quota is skipped, and after the second "busy" the caller goes on with Groq.
 */
async function askGemini(model: string, body: object, timeoutMs: number): Promise<Response> {
  if (!providerUp("gemini")) throw new AiUnavailableError("gemini circuit open");
  const keys = geminiKeys();
  const signal = AbortSignal.timeout(timeoutMs);
  let last = "no key is free";
  for (let i = 0, busy = 0; i <= keys.length && busy < 2; i++) {
    const key = pickKey(keys, Date.now(), model);
    if (!key) throw new AiUnavailableError(`gemini limit reached for ${model}: ${last}`);
    let res: Response;
    try {
      res = await fetch(`${BASES.gemini}/chat/completions`, { method: "POST", signal, headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    } catch (e) {
      last = (e as Error).message;
      recordCall("gemini", key, model, 0, null, { error: last });
      break;
    }
    if (res.ok) {
      breaker.gemini.failures = 0;
      recordCall("gemini", key, model, res.status, res.headers);
      answeredBy.set(res, { provider: "gemini", key });
      return res;
    }
    last = `${res.status}: ${(await res.text().catch(() => "")).slice(0, 200)}`;
    recordCall("gemini", key, model, res.status, res.headers, { error: last, ...(res.status === 429 ? { restMs: 60_000 } : res.status === 401 || res.status === 403 ? { restMs: 12 * 60 * 60_000 } : {}) });
    if (res.status >= 500) busy++;
    else if (res.status === 429) restKey(key, 60_000, model);
    else if (res.status === 401 || res.status === 403) restKey(key, 12 * 60 * 60_000, model); // this key has no free tier
    else break;
  }
  recordFailure("gemini");
  throw new AiUnavailableError(`gemini ${model} ${last}`);
}

type ChatOpts = { model?: string; temperature?: number; maxTokens?: number; json?: boolean; timeoutMs?: number; /** no stand-in: this model or nothing */ only?: boolean };

/** When a model's free quota is used up, the next one answers; each has its own daily limit. */
export async function chat(messages: ChatMessage[], opts: ChatOpts = {}): Promise<ChatResult> {
  const first = opts.model ?? (useGroq() ? env().GROQ_CHAT_MODEL : env().MISTRAL_CHAT_MODEL);
  const spare = useGroq() && !messages.some((m) => Array.isArray(m.content)) ? [env().GROQ_CHAT_MODEL, env().GROQ_SPARE_MODEL, env().GROQ_BANTER_MODEL] : [];
  if (isGemini(first) || opts.only) return chatOnce(messages, opts); // the caller has its own second choice
  let lastErr: unknown;
  let soonest = { model: first, ms: Infinity };
  for (const model of new Set([first, ...spare])) {
    try {
      return await chatFitting(messages, { ...opts, model });
    } catch (e) {
      if (!(e instanceof AiUnavailableError)) throw e;
      lastErr = e;
      if (e.retryMs < soonest.ms) soonest = { model, ms: e.retryMs };
    }
  }
  if (soonest.ms > LAST_WAIT_MS) throw lastErr;
  await sleep(soonest.ms + 200);
  return chatFitting(messages, { ...opts, model: soonest.model });
}

async function chatFitting(messages: ChatMessage[], opts: ChatOpts): Promise<ChatResult> {
  try {
    return await chatOnce(messages, opts);
  } catch (e) {
    // Groq free tier: a request bigger than the per-minute token budget fails with 413 → shrink context once
    if (!/ 413:/.test((e as Error).message ?? "")) throw e;
    logger.warn("AI request too large, retrying with trimmed context");
    return chatOnce(shrinkMessages(messages), { ...opts, maxTokens: Math.min(opts.maxTokens ?? 600, 600) });
  }
}

/** Cut the longest text message to its last 45% (recent context matters most). */
export function shrinkMessages(messages: ChatMessage[]): ChatMessage[] {
  let idx = -1;
  messages.forEach((m, i) => {
    if (typeof m.content === "string" && (idx < 0 || m.content.length > (messages[idx].content as string).length)) idx = i;
  });
  if (idx < 0) return messages;
  const c = messages[idx].content as string;
  return messages.map((m, i) => (i === idx ? ({ ...m, content: "…" + c.slice(Math.floor(c.length * 0.55)) } as ChatMessage) : m));
}

async function chatOnce(messages: ChatMessage[], opts: ChatOpts): Promise<ChatResult> {
  const gemini = isGemini(opts.model ?? "");
  const groq = !gemini && useGroq();
  const model = opts.model ?? (groq ? env().GROQ_CHAT_MODEL : env().MISTRAL_CHAT_MODEL);
  const hasImage = messages.some((m) => Array.isArray(m.content));
  const reasoning = groq && model.startsWith("openai/gpt-oss");
  const started = Date.now();
  const body = {
    model,
    messages: gemini || groq ? messages.map((m) => toOpenAiMessage(m)) : messages,
    temperature: opts.temperature ?? 0.8,
    ...(groq
      ? { max_completion_tokens: (opts.maxTokens ?? 600) + (reasoning ? (env().GROQ_REASONING === "high" ? 1500 : 700) : 0) } // reasoning tokens count too
      : { max_tokens: (opts.maxTokens ?? 600) + (gemini ? 1200 : 0) }),
    ...(reasoning ? { reasoning_effort: env().GROQ_REASONING, include_reasoning: false } : {}),
    ...(gemini ? { reasoning_effort: "low" } : {}),
    ...(groq && !reasoning && !hasImage ? { reasoning_effort: "none" } : {}),
    ...(opts.json ? { response_format: { type: "json_object" } } : {}),
  };
  const res = gemini
    ? await askGemini(model, body, opts.timeoutMs ?? 14_000)
    : await request("/chat/completions", {
        provider: groq ? "groq" : "mistral",
        model,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        timeoutMs: opts.timeoutMs ?? 25_000,
        body: JSON.stringify(body),
      });
  const j = (await res.json()) as {
    model: string;
    choices: { message: { content: string | Array<{ type: string; text?: string }> } }[];
    usage?: { prompt_tokens: number; completion_tokens: number };
  };
  const by = answeredBy.get(res);
  if (by) recordTokens(by.provider, by.key, model, (j.usage?.prompt_tokens ?? 0) + (j.usage?.completion_tokens ?? 0));
  const c = j.choices[0]?.message?.content;
  const text = typeof c === "string" ? c : (c ?? []).map((p) => p.text ?? "").join("");
  return {
    text,
    model: j.model ?? model,
    promptTokens: j.usage?.prompt_tokens ?? 0,
    completionTokens: j.usage?.completion_tokens ?? 0,
    latencyMs: Date.now() - started,
  };
}

/** OpenAI wire format: image_url is an object there (Mistral accepts a plain string). */
function toOpenAiMessage(m: ChatMessage) {
  if (!Array.isArray(m.content)) return m;
  return { ...m, content: m.content.map((p) => (p.type === "image_url" ? { type: "image_url", image_url: { url: p.image_url } } : p)) };
}

/** Chat that must return JSON; tolerant parser (strips ``` fences). */
export async function chatJson<T>(
  messages: ChatMessage[],
  opts: Parameters<typeof chat>[1] = {},
): Promise<{ data: T; meta: ChatResult }> {
  const meta = await chat(messages, { ...opts, json: true });
  return { data: parseJsonLoose<T>(meta.text), meta };
}

export function parseJsonLoose<T>(s: string): T {
  const cleaned = s.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const m = cleaned.match(/\{[\s\S]*\}/);
    if (m) return JSON.parse(m[0]) as T;
    throw new Error("AI returned invalid JSON");
  }
}

export const EMBED_DIM = 1024;

/**
 * API-free embedding: hashed word unigrams + character trigrams, L2-normalised.
 * Captures lexical overlap (names, nicknames, topics) which is what group memory lookups need.
 */
export function localEmbed(text: string, dim = EMBED_DIM): number[] {
  const v = new Array<number>(dim).fill(0);
  const norm = text.toLowerCase().replace(/[‘’ʻʼ`']/g, "'").replace(/[^\p{L}\p{N}' ]+/gu, " ");
  const add = (tok: string, w: number) => {
    let h = 2166136261;
    for (let i = 0; i < tok.length; i++) h = Math.imul(h ^ tok.charCodeAt(i), 16777619);
    v[(h >>> 0) % dim] += w;
  };
  for (const word of norm.split(/\s+/).filter((x) => x.length > 1)) {
    add(`w:${word}`, 2);
    const p = ` ${word} `;
    for (let i = 0; i + 3 <= p.length; i++) add(`c:${p.slice(i, i + 3)}`, 1);
  }
  const n = Math.sqrt(v.reduce((a, x) => a + x * x, 0)) || 1;
  return v.map((x) => x / n);
}

/** Minimum cosine for a memory to count as relevant (lexical vectors score lower than semantic ones). */
export const embedMinScore = () => (env().EMBED_PROVIDER === "local" ? 0.12 : 0.55);

export async function embed(texts: string[]): Promise<number[][]> {
  if (!texts.length) return [];
  if (env().EMBED_PROVIDER === "local") return texts.map((t) => localEmbed(t.slice(-4000)));
  const res = await request("/embeddings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    timeoutMs: 15_000,
    body: JSON.stringify({ model: env().MISTRAL_EMBED_MODEL, input: texts.map((t) => t.slice(0, 4000)) }),
  });
  const j = (await res.json()) as { data: { embedding: number[]; index: number }[] };
  return j.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
}

/** Speech-to-text (Groq Whisper, or Mistral Voxtral). Accepts audio bytes (ogg/mp3/wav...). */
export async function transcribe(audio: Buffer, filename: string, language?: string): Promise<string> {
  const groq = useGroq();
  const form = new FormData();
  form.append("model", groq ? env().GROQ_TRANSCRIBE_MODEL : env().MISTRAL_TRANSCRIBE_MODEL);
  form.append("file", new Blob([new Uint8Array(audio)]), filename.endsWith(".oga") ? filename.replace(/\.oga$/, ".ogg") : filename);
  if (language) form.append("language", language);
  const res = await request("/audio/transcriptions", { provider: groq ? "groq" : "mistral", model: groq ? env().GROQ_TRANSCRIBE_MODEL : env().MISTRAL_TRANSCRIBE_MODEL, method: "POST", body: form, timeoutMs: 45_000, retries: 1 });
  const j = (await res.json()) as { text?: string };
  return (j.text ?? "").trim();
}

/** Describe an image (vision) briefly so the comedian can react to it. */
export async function describeImage(jpeg: Buffer, hint?: string): Promise<string> {
  const r = await chat(
    [
      {
        role: "user",
        content: [
          {
            type: "text",
            text:
              "Rasmda nima borligini o'zbek tilida 1-2 gapda qisqa tasvirla (odamlarni taniy olmasang ham holatini, kulgili jihatini ayt). " +
              (hint ? `Izoh: ${hint}` : ""),
          },
          { type: "image_url", image_url: `data:image/jpeg;base64,${jpeg.toString("base64")}` },
        ],
      },
    ],
    { model: useGroq() ? env().GROQ_VISION_MODEL : env().MISTRAL_VISION_MODEL, maxTokens: 200, temperature: 0.3 },
  );
  return r.text.trim();
}

export async function moderate(text: string): Promise<{ flagged: boolean; categories: string[] }> {
  if (!env().MISTRAL_API_KEY || useGroq()) return { flagged: false, categories: [] }; // local rules in moderation.ts apply
  try {
    const res = await request("/moderations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      timeoutMs: 8000,
      retries: 0,
      body: JSON.stringify({ model: "mistral-moderation-latest", input: [text] }),
    });
    const j = (await res.json()) as { results: { categories: Record<string, boolean> }[] };
    const cats = Object.entries(j.results[0]?.categories ?? {})
      .filter(([, v]) => v)
      .map(([k]) => k);
    return { flagged: cats.length > 0, categories: cats };
  } catch {
    return { flagged: false, categories: [] };
  }
}

// ---- Image generation via Agents API built-in `image_generation` tool ----
let imageAgentId: string | null = null;

async function ensureImageAgent(): Promise<string> {
  if (imageAgentId) return imageAgentId;
  const { kvGet } = await import("../../lib/kv");
  const cached = await kvGet("mistral:image_agent_id");
  if (cached) return (imageAgentId = cached);
  const res = await request("/agents", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: env().MISTRAL_IMAGE_MODEL,
      name: "guruhbosh-meme-artist",
      description: "Generates funny meme illustrations",
      instructions:
        "You are a meme illustrator. Always call the image generation tool exactly once with a vivid, cartoon-style prompt. Never put text inside the image.",
      tools: [{ type: "image_generation" }],
      completion_args: { temperature: 0.7 },
    }),
  });
  const j = (await res.json()) as { id: string };
  imageAgentId = j.id;
  const { kvSet } = await import("../../lib/kv");
  await kvSet("mistral:image_agent_id", j.id);
  return j.id;
}

export async function generateImage(prompt: string): Promise<Buffer> {
  if (useGroq()) return pollinationsImage(prompt); // Groq has no image model
  try {
    return await mistralImage(prompt);
  } catch (e) {
    logger.warn({ e: (e as Error).message }, "mistral image failed, using pollinations");
    return pollinationsImage(prompt);
  }
}

/** Free, key-less image generation (pollinations.ai). */
export async function pollinationsImage(prompt: string): Promise<Buffer> {
  const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(`${prompt}, cartoon meme style, no text`.slice(0, 800))}?width=1024&height=1024&nologo=true&seed=${Math.floor(Math.random() * 1e6)}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 75_000);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (res.ok && (res.headers.get("content-type") ?? "").startsWith("image/")) return Buffer.from(await res.arrayBuffer());
      const body = await res.text();
      logger.warn({ status: res.status, body: body.slice(0, 160) }, "pollinations bad response");
      // free tier: 1 image / 45 s per network → wait as told, once
      const wait = Number(body.match(/Retry after (\d+)s/i)?.[1] ?? res.headers.get("retry-after") ?? 0);
      if (attempt === 0 && wait > 0 && wait <= 50) await sleep(wait * 1000 + 500);
    } catch (e) {
      logger.warn({ e: (e as Error).message }, "pollinations failed");
    } finally {
      clearTimeout(t);
    }
  }
  throw new Error("image generation failed");
}

async function mistralImage(prompt: string): Promise<Buffer> {
  const agentId = await ensureImageAgent();
  const res = await request("/conversations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    timeoutMs: 90_000,
    retries: 1,
    body: JSON.stringify({ agent_id: agentId, inputs: `Generate this image: ${prompt}`, stream: false, store: false }),
  });
  const j = (await res.json()) as {
    outputs: { type: string; content?: Array<{ type: string; file_id?: string }> | string }[];
  };
  let fileId: string | undefined;
  for (const o of j.outputs ?? []) {
    if (Array.isArray(o.content)) {
      const f = o.content.find((c) => c.type === "tool_file" && c.file_id);
      if (f) fileId = f.file_id;
    }
  }
  if (!fileId) throw new Error("image generation returned no file");
  const file = await request(`/files/${fileId}/content`, {
    method: "GET",
    headers: { Accept: "application/octet-stream" },
    timeoutMs: 30_000,
  });
  return Buffer.from(await file.arrayBuffer());
}
