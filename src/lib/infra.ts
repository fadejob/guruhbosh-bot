import pino from "pino";
import { PrismaClient } from "@prisma/client";
import { Redis } from "ioredis";
import * as Sentry from "@sentry/node";
import { env } from "./env";

// ---- structured logging ----
export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  base: { app: "guruhbosh" },
  transport:
    process.env.NODE_ENV !== "production"
      ? { target: "pino-pretty", options: { colorize: true, translateTime: "HH:MM:ss" } }
      : undefined,
});

// ---- Sentry (optional) ----
let sentryOn = false;
export function initSentry() {
  const dsn = process.env.SENTRY_DSN;
  if (dsn && !sentryOn) {
    Sentry.init({ dsn, tracesSampleRate: 0.1 });
    sentryOn = true;
  }
}
export function captureError(err: unknown, ctx?: Record<string, unknown>) {
  logger.error({ err, ...ctx }, "error");
  if (sentryOn) Sentry.captureException(err, { extra: ctx });
}

// ---- Prisma singleton ----
const g = globalThis as unknown as { prisma?: PrismaClient; redis?: Redis };
export const prisma: PrismaClient = g.prisma ?? new PrismaClient({ log: ["warn", "error"] });
if (process.env.NODE_ENV !== "production") g.prisma = prisma;

// ---- Redis ----
export function redis(): Redis {
  if (!g.redis) {
    g.redis = new Redis(env().REDIS_URL, { maxRetriesPerRequest: null });
    g.redis.on("error", (e) => logger.warn({ e: e.message }, "redis error"));
  }
  return g.redis;
}

/** BigInt-safe JSON for logs / API responses */
export function jsonSafe<T>(v: T): unknown {
  return JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x)));
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export { withLock } from "./kv";
