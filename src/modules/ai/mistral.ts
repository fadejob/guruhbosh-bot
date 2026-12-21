/**
 * Mistral AI client (stateless REST). All context is assembled by the backend.
 * - timeout + retry with backoff on 429/5xx
 * - simple circuit breaker so a Mistral outage never blocks the rest of the bot
 */
import { env } from "../../lib/env";
import { logger, sleep } from "../../lib/infra";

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

export class AiUnavailableError extends Error {}

// ---- circuit breaker ----
let failures = 0;
let openUntil = 0;
export function aiAvailable() {
  return Date.now() > openUntil;
}
function recordFailure() {
  failures++;
  if (failures >= 5) {
    openUntil = Date.now() + 60_000;
    failures = 0;
    logger.warn("mistral circuit opened for 60s");
  }
}
function recordSuccess() {
  failures = 0;
}

async function request(
  path: string,
  init: RequestInit & { timeoutMs?: number; retries?: number; raw?: boolean },
): Promise<Response> {
  if (!aiAvailable()) throw new AiUnavailableError("mistral circuit open");
  const retries = init.retries ?? 2;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), init.timeoutMs ?? 20_000);
    try {
      const res = await fetch(BASE + path, {
        ...init,
        signal: ctrl.signal,
        headers: { Authorization: `Bearer ${env().MISTRAL_API_KEY}`, ...(init.headers ?? {}) },
      });
      clearTimeout(t);
      if (res.ok) {
        recordSuccess();
        return res;
      }
      const body = await res.text();
      lastErr = new Error(`mistral ${path} ${res.status}: ${body.slice(0, 300)}`);
      if (res.status === 429 || res.status >= 500) {
        const ra = Number(res.headers.get("retry-after")) || 0;
        await sleep(Math.max(ra * 1000, 600 * 2 ** attempt));
        continue;
      }
      throw lastErr; // 4xx: do not retry
    } catch (e) {
      clearTimeout(t);
      lastErr = e;
      if ((e as Error).message?.startsWith("mistral ") && !/ (429|5\d\d):/.test((e as Error).message)) break;
      await sleep(500 * 2 ** attempt);
    }
  }
  recordFailure();
  throw lastErr;
}

export async function chat(
  messages: ChatMessage[],
  opts: { model?: string; temperature?: number; maxTokens?: number; json?: boolean; timeoutMs?: number } = {},
): Promise<ChatResult> {
  const model = opts.model ?? env().MISTRAL_CHAT_MODEL;
  const started = Date.now();
  const res = await request("/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    timeoutMs: opts.timeoutMs ?? 20_000,
    body: JSON.stringify({
      model,
      messages,
      temperature: opts.temperature ?? 0.8,
      max_tokens: opts.maxTokens ?? 600,
      ...(opts.json ? { response_format: { type: "json_object" } } : {}),
    }),
  });
  const j = (await res.json()) as {
    model: string;
    choices: { message: { content: string | Array<{ type: string; text?: string }> } }[];
    usage?: { prompt_tokens: number; completion_tokens: number };
  };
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

export async function embed(texts: string[]): Promise<number[][]> {
  if (!texts.length) return [];
  const res = await request("/embeddings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    timeoutMs: 15_000,
    body: JSON.stringify({ model: env().MISTRAL_EMBED_MODEL, input: texts.map((t) => t.slice(0, 4000)) }),
  });
  const j = (await res.json()) as { data: { embedding: number[]; index: number }[] };
  return j.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
}

/** Voxtral transcription. Accepts audio bytes (mp3/wav/ogg...). */
export async function transcribe(audio: Buffer, filename: string, language?: string): Promise<string> {
  const form = new FormData();
  form.append("model", env().MISTRAL_TRANSCRIBE_MODEL);
  form.append("file", new Blob([new Uint8Array(audio)]), filename);
  if (language) form.append("language", language);
  const res = await request("/audio/transcriptions", { method: "POST", body: form, timeoutMs: 45_000, retries: 1 });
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
    { model: env().MISTRAL_VISION_MODEL, maxTokens: 150, temperature: 0.3 },
  );
  return r.text.trim();
}

export async function moderate(text: string): Promise<{ flagged: boolean; categories: string[] }> {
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
