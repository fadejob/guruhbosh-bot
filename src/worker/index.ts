/**
 * Worker process: Telegram intake (long polling, or webhook updates from the queue),
 * AI job workers, and the 5-minute scheduler tick.
 */
import { Worker } from "bullmq";
import type { Update } from "grammy/types";
import { env } from "../lib/env";
import { logger, redis, prisma, initSentry, captureError } from "../lib/infra";
import { createBot, BOT_COMMANDS } from "../modules/telegram/bot";
import { aiQueue } from "../queue/queues";
import { processAiJob } from "./processor";

async function main() {
  initSentry();
  const e = env();
  const bot = createBot();
  await bot.init();
  logger.info({ bot: bot.botInfo.username, mode: e.TELEGRAM_MODE }, "starting GURUHBOSH worker");

  await bot.api.setMyCommands(BOT_COMMANDS, { scope: { type: "all_group_chats" } });
  await bot.api.setMyCommands(BOT_COMMANDS.filter((c) => !c.command.startsWith("roast")), { scope: { type: "default" } });

  // AI jobs (concurrency across groups; ordering per group is enforced by Redis locks)
  const aiWorker = new Worker("ai", processAiJob, { connection: redis(), concurrency: 8, lockDuration: 180_000 });
  aiWorker.on("failed", (job, err) => captureError(err, { job: job?.name, data: job?.data }));

  // scheduler: repeatable tick every 5 minutes (idempotent by repeat key)
  await aiQueue().upsertJobScheduler("tick-5m", { every: 5 * 60_000 }, { name: "tick", data: { type: "tick" } });

  let updatesWorker: Worker | null = null;
  if (e.TELEGRAM_MODE === "webhook") {
    if (!e.PUBLIC_URL) throw new Error("PUBLIC_URL required for webhook mode");
    await bot.api.setWebhook(`${e.PUBLIC_URL}/api/telegram/webhook`, {
      secret_token: e.TELEGRAM_WEBHOOK_SECRET,
      allowed_updates: ["message", "callback_query", "my_chat_member", "chat_member", "message_reaction", "poll_answer"],
      drop_pending_updates: false,
    });
    // concurrency 1 keeps Telegram update order; heavy work is already offloaded to the ai queue
    updatesWorker = new Worker("updates", async (job) => bot.handleUpdate(job.data as Update), { connection: redis(), concurrency: 1 });
    updatesWorker.on("failed", (job, err) => captureError(err, { update: job?.id }));
    logger.info("webhook mode: consuming updates queue");
  } else {
    await bot.api.deleteWebhook({ drop_pending_updates: false });
    void bot.start({
      allowed_updates: ["message", "callback_query", "my_chat_member", "chat_member", "message_reaction", "poll_answer"],
      onStart: (i) => logger.info(`polling as @${i.username}`),
    });
  }

  const shutdown = async (sig: string) => {
    logger.info({ sig }, "shutting down");
    await bot.stop().catch(() => undefined);
    await Promise.allSettled([aiWorker.close(), updatesWorker?.close()]);
    await prisma.$disconnect();
    redis().disconnect();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  captureError(err, { where: "worker main" });
  process.exit(1);
});
