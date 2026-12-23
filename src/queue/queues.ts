/**
 * BullMQ queues (Redis-backed → jobs survive restarts).
 *  - "updates": raw Telegram updates from the webhook (ack fast, process in worker)
 *  - "ai":      comedian / meme / game AI jobs, serialised per group with a Redis lock
 */
import { Queue } from "bullmq";
import { createHmac } from "node:crypto";
import { redis } from "../lib/infra";
import { again, kvDel, kvSetNx } from "../lib/kv";
import { env } from "../lib/env";

export type AiJob =
  | {
      type: "reply";
      groupId: string;
      tgMessageId: number;
      reason: "mention" | "reply_to_bot" | "media" | "clip_only";
      media?: { kind: "voice" | "photo"; fileId: string; caption?: string; clipId?: string };
    }
  | { type: "welcome"; groupId: string; userIds: string[] }
  | { type: "meme"; groupId: string; idea: string; requestedBy?: string; replyTo?: number }
  | { type: "video"; groupId: string; query: string; replyTo?: number; admin?: boolean }
  | { type: "quiz"; groupId: string }
  | { type: "zakovat_text"; groupId: string }
  | { type: "zakovat_banter"; groupId: string }
  | { type: "zakovat_prepare"; groupId: string }
  | { type: "zakovat_open"; groupId: string }
  | { type: "zakovat_results"; groupId: string }
  | { type: "joke"; groupId: string; heroId?: string; request?: string; replyTo?: number; admin?: boolean }
  | { type: "duel"; groupId: string; pair?: [string, string]; game?: string; replyTo?: number }
  | { type: "table"; groupId: string; game: string; userId: string; others: string[]; replyTo: number }
  | { type: "duel_start"; groupId: string }
  | { type: "quiz_results"; groupId: string }
  | { type: "weekly"; groupId: string }
  | { type: "cheer"; groupId: string }
  | { type: "offer"; groupId: string }
  | { type: "rival_result"; groupId: string; userId: string; game: string; outcome: 1 | 0 | -1; called?: boolean }
  | { type: "rival_duel"; groupId: string; userId?: string; game?: string; replyTo?: number; self?: boolean; alone?: boolean }
  | { type: "watched"; groupId: string; game: string; winners: string[]; losers: string[]; score?: number }
  | { type: "poll"; groupId: string }
  | { type: "contest"; groupId: string }
  | { type: "poll_close"; groupId: string }
  | { type: "rival_wait"; groupId: string }
  | { type: "rival_back"; groupId: string }
  | { type: "provoke"; groupId: string }
  | { type: "prediction"; groupId: string; replyTo?: number }
  | { type: "summarize"; groupId: string }
  | { type: "tick" }
  | { type: "import_digest"; groupId: string }
  | { type: "game_ai"; groupId: string; gameId: string; action: string; payload?: Record<string, unknown> };

let updatesQ: Queue | null = null;
let aiQ: Queue | null = null;

const conn = () => ({ connection: redis() });

export function updatesQueue(): Queue {
  return (updatesQ ??= new Queue("updates", {
    ...conn(),
    defaultJobOptions: { attempts: 3, backoff: { type: "exponential", delay: 1000 }, removeOnComplete: 1000, removeOnFail: 5000 },
  }));
}

export function aiQueue(): Queue<AiJob> {
  return (aiQ ??= new Queue<AiJob>("ai", {
    ...conn(),
    defaultJobOptions: { attempts: 2, backoff: { type: "exponential", delay: 2000 }, removeOnComplete: 1000, removeOnFail: 5000 },
  })) as Queue<AiJob>;
}

/**
 * Enqueue an AI job.
 *  JOB_MODE=queue (default, VPS/Docker): BullMQ on Redis, processed by the worker.
 *  JOB_MODE=http  (Vercel): signed POST to /api/jobs, which runs it with next/server `after()`.
 */
export async function enqueueAi(job: AiJob, opts: { jobId?: string; delay?: number; priority?: number } = {}) {
  if (process.env.JOB_MODE === "http") return dispatchHttp(job, opts.delay ?? 0, opts.jobId);
  return aiQueue().add(job.type, job, opts);
}

export function signJob(body: string): string {
  return createHmac("sha256", env().JOB_SECRET ?? env().TELEGRAM_BOT_TOKEN).update(body).digest("hex");
}

export async function dispatchHttp(job: AiJob, delayMs: number, jobId?: string) {
  if (jobId && !(await kvSetNx(`job:${jobId}`, "1", 86400))) return null; // duplicate job
  const body = JSON.stringify({ job, runAt: Date.now() + delayMs });
  const url = `${env().PUBLIC_URL}/api/jobs`;
  try {
    await again(async () => {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "x-job-signature": signJob(body) }, body });
      if (!res.ok) throw new Error(`job dispatch failed ${res.status}`);
    });
  } catch (e) {
    if (jobId) await kvDel(`job:${jobId}`).catch(() => undefined); // it never started, so it may be sent again
    throw e;
  }
  return { id: jobId ?? "" };
}
