/**
 * Postgres-backed KV with TTL, counters, mutex and rate limiting.
 * Replaces Redis so the bot runs fully serverless (Vercel) with only Supabase.
 */
import { prisma, sleep } from "./infra";

const live = () => ({ OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] });
const exp = (ttlSec?: number) => (ttlSec ? new Date(Date.now() + ttlSec * 1000) : null);

export async function kvGet(key: string): Promise<string | null> {
  const r = await prisma.kv.findFirst({ where: { key, ...live() } });
  return r?.value ?? null;
}

export async function kvSet(key: string, value: string, ttlSec?: number) {
  await prisma.kv.upsert({ where: { key }, create: { key, value, expiresAt: exp(ttlSec) }, update: { value, expiresAt: exp(ttlSec) } });
}

/** Set only if absent (or expired). Returns true if this call set it. */
export async function kvSetNx(key: string, value: string, ttlSec?: number): Promise<boolean> {
  const rows = await prisma.$queryRaw<{ key: string }[]>`
    INSERT INTO kv (key, value, "expiresAt") VALUES (${key}, ${value}, ${exp(ttlSec)})
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, "expiresAt" = EXCLUDED."expiresAt"
    WHERE kv."expiresAt" IS NOT NULL AND kv."expiresAt" <= now()
    RETURNING key`;
  return rows.length > 0;
}

export async function kvIncr(key: string, by = 1, ttlSec?: number): Promise<number> {
  const rows = await prisma.$queryRaw<{ value: string }[]>`
    INSERT INTO kv (key, value, "expiresAt") VALUES (${key}, ${String(by)}, ${exp(ttlSec)})
    ON CONFLICT (key) DO UPDATE SET
      value = CASE WHEN kv."expiresAt" IS NOT NULL AND kv."expiresAt" <= now() THEN ${String(by)}
                   ELSE (kv.value::bigint + ${by})::text END,
      "expiresAt" = CASE WHEN kv."expiresAt" IS NOT NULL AND kv."expiresAt" <= now() THEN ${exp(ttlSec)} ELSE kv."expiresAt" END
    RETURNING value`;
  return Number(rows[0]?.value ?? 0);
}

export async function kvDel(key: string, onlyIfValue?: string) {
  await prisma.kv.deleteMany({ where: { key, ...(onlyIfValue ? { value: onlyIfValue } : {}) } });
}

/** Per-key mutex (serialises work per group so replies never come out of order). */
export async function withLock<T>(key: string, fn: () => Promise<T>, opts: { ttlMs?: number; waitMs?: number } = {}): Promise<T> {
  const ttlSec = Math.ceil((opts.ttlMs ?? 120_000) / 1000);
  const deadline = Date.now() + (opts.waitMs ?? 150_000);
  const token = `${process.pid}-${Math.random()}`;
  const k = `lock:${key}`;
  while (!(await kvSetNx(k, token, ttlSec))) {
    if (Date.now() > deadline) throw new Error(`lock timeout ${key}`);
    await sleep(250);
  }
  try {
    return await fn();
  } finally {
    await kvDel(k, token);
  }
}

/** Telegram sends an update only once, so a short database or network fault must not lose it: the same work is tried again. */
export async function again<T>(fn: () => Promise<T>, tries = 3, pauseMs = 400): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= tries) throw e;
      await sleep(pauseMs * i);
    }
  }
}

/** Sliding-window rate limit. Returns true if allowed. */
export async function rateLimit(key: string, max: number, windowSec: number): Promise<boolean> {
  const since = new Date(Date.now() - windowSec * 1000);
  const count = await prisma.rateHit.count({ where: { key, at: { gt: since } } });
  if (count >= max) return false;
  await prisma.rateHit.create({ data: { key } });
  return true;
}

export async function kvCleanup() {
  await prisma.kv.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  await prisma.rateHit.deleteMany({ where: { at: { lt: new Date(Date.now() - 2 * 864e5) } } });
}
