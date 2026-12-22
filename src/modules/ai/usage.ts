/**
 * Usage of every AI key, for the admin panel: today's requests, tokens, errors and 429s per key and model,
 * plus the last limits the provider reported in its headers (Groq sends them on every answer).
 * Keys are never stored: only a short fingerprint and their last four characters.
 * Recording is best effort and never slows down or breaks an AI call.
 */
import { createHash } from "node:crypto";
import { prisma, logger } from "../../lib/infra";
import { kvIncr, kvSet } from "../../lib/kv";

export type Provider = "gemini" | "groq" | "mistral";
const KEEP_SEC = 3 * 86_400;
const TZ = "Asia/Tashkent";

/** Stable id of a key without the key itself (pure). */
export const keyId = (key: string) => `${createHash("sha256").update(key).digest("hex").slice(0, 10)}-${key.slice(-4)}`;
/** Today's date in Tashkent, e.g. 2026-12-23 (pure). */
export const usageDay = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);

const counter = (day: string, provider: Provider, key: string, model: string, what: string) => `aiuse:${day}:${provider}:${keyId(key)}:${model || "-"}:${what}`;
const limitsKey = (provider: Provider, key: string, model: string) => `ailimit:${provider}:${keyId(key)}:${model || "-"}`;

export interface Limits {
  at: string;
  status: number;
  /** requests per day (Groq) */
  reqLimit?: number;
  reqLeft?: number;
  reqReset?: string;
  /** tokens per minute (Groq) */
  tokLimit?: number;
  tokLeft?: number;
  tokReset?: string;
  /** resting after a 429 until this moment */
  restUntil?: string;
  error?: string;
}

const num = (v: string | null) => (v != null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined);

/** The limits a response tells about (pure). */
export function readLimits(status: number, headers: Headers | null, now = new Date()): Limits {
  const h = (n: string) => headers?.get(n) ?? null;
  const out: Limits = { at: now.toISOString(), status };
  const set = <K extends keyof Limits>(k: K, v: Limits[K] | undefined) => {
    if (v !== undefined) out[k] = v;
  };
  set("reqLimit", num(h("x-ratelimit-limit-requests")));
  set("reqLeft", num(h("x-ratelimit-remaining-requests")));
  set("reqReset", h("x-ratelimit-reset-requests") ?? undefined);
  set("tokLimit", num(h("x-ratelimit-limit-tokens")));
  set("tokLeft", num(h("x-ratelimit-remaining-tokens")));
  set("tokReset", h("x-ratelimit-reset-tokens") ?? undefined);
  return out;
}

const quietly = (p: Promise<unknown>) => void p.catch((e) => logger.debug({ e: (e as Error).message }, "ai usage not recorded"));

/** One answer of the provider (or a failed fetch: status 0). */
export function recordCall(provider: Provider, key: string, model: string, status: number, headers: Headers | null, o: { restMs?: number; error?: string } = {}) {
  if (!key) return;
  const day = usageDay();
  const c = (what: string) => kvIncr(counter(day, provider, key, model, what), 1, KEEP_SEC);
  quietly(
    (async () => {
      await c("req");
      if (status === 429) await c("429");
      else if (status < 200 || status >= 300) await c("err");
      const limits = readLimits(status, headers);
      if (o.restMs) limits.restUntil = new Date(Date.now() + o.restMs).toISOString();
      if (o.error) limits.error = o.error.slice(0, 200);
      const old = await prisma.kv.findUnique({ where: { key: limitsKey(provider, key, model) } }).catch(() => null);
      // a failed answer carries no limits: keep the last known ones
      const prev = old ? (JSON.parse(old.value) as Limits) : null;
      const merged = status >= 200 && status < 300 ? limits : { ...(prev ?? {}), ...limits };
      await kvSet(limitsKey(provider, key, model), JSON.stringify(merged), KEEP_SEC);
    })(),
  );
}

/** Tokens of one successful chat answer. */
export function recordTokens(provider: Provider, key: string, model: string, tokens: number) {
  if (!key || !tokens) return;
  quietly(kvIncr(counter(usageDay(), provider, key, model, "tok"), tokens, KEEP_SEC));
}

export interface UsageRow {
  provider: Provider;
  key: string; // fingerprint
  label: string;
  configured: boolean;
  model: string;
  requests: number;
  tokens: number;
  errors: number;
  limited: number;
  limits: Limits | null;
}

/** Today's usage per key and model; keys from the environment are listed even when unused. */
export async function usageReport(configured: { provider: Provider; keys: string[] }[], day = usageDay()): Promise<UsageRow[]> {
  const [counts, limits] = await Promise.all([
    prisma.kv.findMany({ where: { key: { startsWith: `aiuse:${day}:` } } }),
    prisma.kv.findMany({ where: { key: { startsWith: "ailimit:" }, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] } }),
  ]);
  const rows = new Map<string, UsageRow>();
  const labels = new Map<string, { label: string; configured: boolean }>();
  for (const { provider, keys } of configured) keys.forEach((k, i) => labels.set(`${provider}:${keyId(k)}`, { label: `${NAMES[provider]} #${i + 1} …${k.slice(-4)}`, configured: true }));
  const row = (provider: Provider, id: string, model: string) => {
    const k = `${provider}:${id}:${model}`;
    let r = rows.get(k);
    if (!r) {
      const l = labels.get(`${provider}:${id}`) ?? { label: `${NAMES[provider]} …${id.slice(-4)}`, configured: false };
      r = { provider, key: id, label: l.label, configured: l.configured, model, requests: 0, tokens: 0, errors: 0, limited: 0, limits: null };
      rows.set(k, r);
    }
    return r;
  };
  for (const c of counts) {
    const [, , provider, id, model, what] = c.key.split(":");
    if (!(provider in NAMES)) continue;
    const r = row(provider as Provider, id, model);
    const n = Number(c.value) || 0;
    if (what === "req") r.requests += n;
    else if (what === "tok") r.tokens += n;
    else if (what === "err") r.errors += n;
    else if (what === "429") r.limited += n;
  }
  for (const l of limits) {
    const [, provider, id, model] = l.key.split(":");
    if (!(provider in NAMES)) continue;
    try {
      row(provider as Provider, id, model).limits = JSON.parse(l.value) as Limits;
    } catch {
      /* a broken row is skipped */
    }
  }
  // configured keys that did nothing today still get a line
  for (const { provider, keys } of configured) for (const k of keys) if (![...rows.values()].some((r) => r.provider === provider && r.key === keyId(k))) row(provider, keyId(k), "-");
  const order = (r: UsageRow) => `${Object.keys(NAMES).indexOf(r.provider)}|${r.label}|${r.model}`;
  return [...rows.values()].sort((a, b) => order(a).localeCompare(order(b)));
}

const NAMES: Record<Provider, string> = { groq: "Groq", gemini: "Gemini", mistral: "Mistral" };
