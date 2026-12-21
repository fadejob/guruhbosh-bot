/**
 * Autonomous activity: idle pings, weekly report, periodic memory summarisation.
 * A repeatable BullMQ job runs `tick()` every 5 minutes; scheduled_events dedupes per group.
 */
import { prisma, logger } from "../../lib/infra";
import { enqueueAi } from "../../queue/queues";
import { isQuietTime, hourIn } from "../admin/settings";
import { aiAvailable } from "../ai/mistral";

export const IDLE_AFTER_MIN = [Infinity, 6 * 60, 3 * 60, 90]; // by activity level

/** Pure rule: should an idle ping be sent now? (unit-tested) */
export function shouldIdlePing(o: {
  level: number;
  autoJokes: boolean;
  quiet: boolean;
  localHour: number;
  minutesSinceLastMessage: number | null;
  lastBotAfterLastMessage: boolean;
}): boolean {
  if (!o.autoJokes || o.level === 0 || o.quiet) return false;
  if (o.localHour < 10 || o.localHour >= 23) return false; // never wake people up
  if (o.minutesSinceLastMessage === null) return false; // group never talked
  if (o.lastBotAfterLastMessage) return false; // we already spoke into the silence
  if (o.minutesSinceLastMessage > 7 * 24 * 60) return false; // dead group
  return o.minutesSinceLastMessage >= IDLE_AFTER_MIN[o.level];
}

async function once(groupId: bigint, kind: string, windowMs: number): Promise<boolean> {
  const recent = await prisma.scheduledEvent.findFirst({ where: { groupId, kind, runAt: { gte: new Date(Date.now() - windowMs) } } });
  if (recent) return false;
  await prisma.scheduledEvent.create({ data: { groupId, kind, runAt: new Date(), done: true } });
  return true;
}

export async function tick() {
  const groups = await prisma.group.findMany({ where: { isActive: true }, include: { settings: true } });
  const now = new Date();
  for (const g of groups) {
    const s = g.settings;
    if (!s) continue;
    try {
      const minutesSince = g.lastMessageAt ? (now.getTime() - g.lastMessageAt.getTime()) / 60000 : null;
      const lastBotAfter = !!(g.lastBotMessageAt && g.lastMessageAt && g.lastBotMessageAt > g.lastMessageAt);
      if (
        shouldIdlePing({
          level: s.activityLevel,
          autoJokes: s.autoJokes,
          quiet: isQuietTime(s, now),
          localHour: hourIn(s.timezone, now),
          minutesSinceLastMessage: minutesSince,
          lastBotAfterLastMessage: lastBotAfter,
        }) &&
        (await once(g.id, "idle_ping", 60 * 60_000))
      ) {
        await enqueueAi({ type: "idle", groupId: g.id.toString() });
      }

      // weekly report: Friday 19:00 local
      const local = new Date(now.toLocaleString("en-US", { timeZone: s.timezone }));
      if (s.autoJokes && local.getDay() === 5 && local.getHours() === 19 && (await once(g.id, "weekly_report", 6 * 864e5))) {
        await enqueueAi({ type: "weekly_report", groupId: g.id.toString() });
      }

      // digest imported chat history into long-term memory, a few chunks per 10 minutes
      if (aiAvailable() && (await prisma.importedMessage.count({ where: { groupId: g.id, processed: false } })) > 0 && (await once(g.id, "import_digest", 10 * 60_000))) {
        await enqueueAi({ type: "import_digest", groupId: g.id.toString() });
      }

      // summarise stale unsummarised chatter (keeps long-term memory current in quiet groups)
      const pending = await prisma.message.count({ where: { groupId: g.id, summarized: false } });
      if (pending >= 10 && minutesSince !== null && minutesSince > 30 && (await once(g.id, "summarize", 2 * 60 * 60_000))) {
        await enqueueAi({ type: "summarize", groupId: g.id.toString() });
      }
    } catch (e) {
      logger.warn({ e: (e as Error).message, group: g.id.toString() }, "tick failed for group");
    }
  }
  // housekeeping: old dedupe records
  const { kvCleanup } = await import("../../lib/kv");
  await kvCleanup().catch(() => undefined);
  await prisma.botEvent.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 7 * 864e5) } } });
}
