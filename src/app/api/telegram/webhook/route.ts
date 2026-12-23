/**
 * Telegram webhook.
 *  JOB_MODE=http (Vercel): handle the update in `after()` → 200 is returned to Telegram at once.
 *  JOB_MODE=queue (VPS): push the raw update to the BullMQ "updates" queue for the worker.
 */
import { NextResponse, after } from "next/server";
import type { Update } from "grammy/types";
import { env } from "@/lib/env";
import { logger, captureError } from "@/lib/infra";
import { kvGet, kvSet, kvSetNx } from "@/lib/kv";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type BotT = Awaited<ReturnType<typeof import("@/modules/telegram/bot").createBot>>;
let botPromise: Promise<BotT> | null = null;
function getBot() {
  botPromise ??= (async () => {
    const { createBot } = await import("@/modules/telegram/bot");
    const bot = createBot();
    await bot.init();
    return bot;
  })();
  return botPromise;
}

async function maybeTick() {
  // opportunistic scheduler tick at most every 5 minutes
  if (!(await kvSetNx("tick:throttle", "1", 300))) return;
  const { tick } = await import("@/modules/scheduler/scheduler");
  await tick();
}

export async function POST(req: Request) {
  const secret = env().TELEGRAM_WEBHOOK_SECRET;
  if (secret && req.headers.get("x-telegram-bot-api-secret-token") !== secret) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  let update: Update;
  try {
    update = await req.json();
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  if (typeof update.update_id !== "number") return NextResponse.json({ ok: false }, { status: 400 });

  if (env().JOB_MODE === "http") {
    after(async () => {
      try {
        const bot = await getBot();
        await bot.handleUpdate(update);
        await maybeTick();
      } catch (e) {
        captureError(e, { update: update.update_id });
        await kvSet("error:update", `${new Date().toISOString()} ${(e as Error).message.slice(0, 500)}`, 7 * 86_400).catch(() => undefined); // the server's own log is soon gone
      }
    });
    return NextResponse.json({ ok: true });
  }

  try {
    const { updatesQueue } = await import("@/queue/queues");
    await updatesQueue().add("update", update, { jobId: `u-${update.update_id}` });
  } catch (e) {
    logger.error({ e: (e as Error).message }, "enqueue update failed");
    return NextResponse.json({ ok: false }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}

export async function GET() {
  return NextResponse.json({ ok: true, bot: "guruhbosh", mode: env().JOB_MODE, lastTick: await kvGet("tick:last") });
}
