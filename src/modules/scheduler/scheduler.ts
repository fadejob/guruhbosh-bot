/**
 * Scheduler. `tick()` runs every minute when something is due (Supabase pg_cron calls /api/cron/tick):
 *  - planned events (scheduled_events with done=false): Zakovat's daily text, the daily joke, the bot's own challenge, duels and their start call, polls, quiz questions and results, the presenter's calls, the week's points
 *  - housekeeping: history digest, memory summarisation, cleanup
 */
import type { GroupSettings } from "@prisma/client";
import { prisma, logger } from "../../lib/infra";
import { kvCleanup, kvDel, kvSetNx } from "../../lib/kv";
import { enqueueAi } from "../../queue/queues";
import { aiAvailable } from "../ai/mistral";
import { chatOpen, cheerDay, contestDay, duelDay, jokeDay, localMidnight, mayProvoke, weekday, offerDay, pollDay, quizDay, rivalDay, weeklyDay, zakovatBanterDay, zakovatTextCount, zakovatWeekDay, zakovatTextDay } from "./plan";

const DAILY = ["joke", "cheer", "offer", "rival_duel", "duel", "poll", "contest", "quiz", "quiz_results", "weekly", "zakovat_text", "zakovat_banter", "zakovat_prepare", "zakovat_open", "zakovat_results"] as const;
const PLANNED = [...DAILY, "duel_start", "rival_wait", "rival_back", "poll_close"] as const;
const KEEP_LATE = new Set(["quiz_results", "weekly", "poll_close", "zakovat_prepare", "zakovat_results"]); // people already earned it: this still matters after an outage
type Planned = (typeof PLANNED)[number];
const TOO_LATE_MS = 60 * 60_000;

/** Mark-style dedupe for background work: true once per window. */
async function once(groupId: bigint, kind: string, windowMs: number): Promise<boolean> {
  const recent = await prisma.scheduledEvent.findFirst({ where: { groupId, kind, runAt: { gte: new Date(Date.now() - windowMs) } } });
  if (recent) return false;
  await prisma.scheduledEvent.create({ data: { groupId, kind, runAt: new Date(), done: true } });
  return true;
}

/** Make sure the group has today's joke, duels, quiz and presenter's calls; each is planned once a day. Besides these the bot only stirs up a silent group (see background). */
export async function ensurePlan(s: GroupSettings, now: Date) {
  const { groupId } = s;
  const today = localMidnight(now, s.timezone);
  const rows = await prisma.scheduledEvent.findMany({ where: { groupId, kind: { in: [...DAILY] }, runAt: { gte: today, lt: new Date(today.getTime() + 864e5) } }, select: { kind: true } });
  const has = new Set(rows.map((r) => r.kind));
  const plan: { kind: Planned; runAt: Date }[] = [
    ...(s.autoJokes && s.activityLevel > 0 && !has.has("joke") ? jokeDay(now, s.timezone) : []),
    ...(s.gamesEnabled && !has.has("rival_duel") ? rivalDay(now, s.timezone) : []),
    ...(s.gamesEnabled && !has.has("duel") ? duelDay(now, s.timezone) : []),
    ...(s.gamesEnabled && !has.has("quiz") && !has.has("quiz_results") ? quizDay(now, s.timezone) : []),
    ...(s.gamesEnabled && s.activityLevel > 0 && !has.has("cheer") ? cheerDay(now, s.timezone) : []),
    ...(s.gamesEnabled && s.activityLevel > 0 && !has.has("offer") ? offerDay(now, s.timezone) : []),
    ...(s.gamesEnabled && s.activityLevel > 0 && !has.has("poll") ? pollDay(now, s.timezone) : []),
    ...(s.gamesEnabled && !has.has("contest") ? contestDay(now, s.timezone) : []),
    ...(s.gamesEnabled && !has.has("weekly") ? weeklyDay(now, s.timezone) : []),
    ...(s.gamesEnabled && s.activityLevel > 0 && !has.has("zakovat_banter") ? zakovatBanterDay(now, s.timezone) : []),
  ];
  if (s.gamesEnabled) {
    for (const e of zakovatWeekDay(now, s.timezone)) if (!has.has(e.kind)) plan.push(e);
    // Sunday and still no questions (Saturday's run failed or never came): try again, once an hour
    if (weekday(now, s.timezone) === "Sun" && has.has("zakovat_open")) {
      const made = await prisma.zakovatGame.findFirst({ where: { groupId, opensAt: { lte: now }, closesAt: { gt: now } } });
      const tried = await prisma.scheduledEvent.findFirst({ where: { groupId, kind: "zakovat_prepare", runAt: { gte: new Date(now.getTime() - 3600_000) } } });
      if (!made && !tried && (await prisma.zakovatPost.count({ where: { groupId, gameId: null } }))) plan.push({ kind: "zakovat_prepare", runAt: now });
    }
  }
  if (s.gamesEnabled && !has.has("zakovat_text")) {
    // texts sent since the last game: the week's pile the Sunday questions are made from
    const weekSoFar = await prisma.zakovatPost.count({ where: { groupId, gameId: null } });
    plan.push(...zakovatTextDay(now, s.timezone, zakovatTextCount(now, s.timezone, weekSoFar)));
  }
  if (plan.length) await prisma.scheduledEvent.createMany({ data: plan.map((e) => ({ groupId, ...e })) });
}

/** Claim due events and hand them to the job runner. */
export async function runDue(now: Date) {
  // a group with Zarda switched off is skipped: its posts fall out of date, the results wait for it to come back
  const awake = { isActive: true, approved: true, OR: [{ settings: null }, { settings: { OR: [{ pausedUntil: null }, { pausedUntil: { lte: now } }] } }] };
  const due = await prisma.scheduledEvent.findMany({ where: { done: false, kind: { in: [...PLANNED] }, runAt: { lte: now }, group: awake }, orderBy: { runAt: "asc" }, take: 50 });
  for (const e of due) {
    if (!(await prisma.scheduledEvent.updateMany({ where: { id: e.id, done: false }, data: { done: true } })).count) continue;
    const late = now.getTime() - e.runAt.getTime() > TOO_LATE_MS;
    if (late && !KEEP_LATE.has(e.kind)) continue;
    await enqueueAi({ type: e.kind as Planned, groupId: e.groupId.toString() }).catch(async (err) => {
      logger.warn({ e: (err as Error).message, kind: e.kind }, "dispatch failed, will retry");
      await prisma.scheduledEvent.update({ where: { id: e.id }, data: { done: false } });
    });
  }
}

export async function tick() {
  if (!(await kvSetNx("tick:running", "1", 120))) return;
  try {
    const now = new Date();
    await runDue(now);
    const groups = await prisma.group.findMany({ where: { isActive: true, approved: true }, include: { settings: true } });
    for (const g of groups) {
      if (!g.settings) continue;
      try {
        await ensurePlan(g.settings, now);
        await background(g.id, g.lastMessageAt, now);
        await stirUp(g.settings, g.lastMessageAt, g.lastBotMessageAt, now);
      } catch (e) {
        logger.warn({ e: (e as Error).message, group: g.id.toString() }, "tick failed for group");
      }
    }
    await kvCleanup().catch(() => undefined);
    await prisma.botEvent.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - 7 * 864e5) } } });
    await prisma.scheduledEvent.deleteMany({ where: { OR: [{ done: true, runAt: { lt: new Date(now.getTime() - 7 * 864e5) } }, { kind: "auto" }] } }); // "auto" is a retired kind: left undone it would wake the timer every minute
  } finally {
    await kvDel("tick:running");
  }
}

/** Once per silence and at most every five hours: nobody is provoked twice without having written in between. */
async function stirUp(s: GroupSettings, lastPerson: Date | null, lastBot: Date | null, now: Date) {
  if (!s.gamesEnabled || s.activityLevel < 1 || !chatOpen(now, s.timezone, s.chatStart, s.chatEnd) || (s.pausedUntil && s.pausedUntil > now) || !mayProvoke(now, s.timezone, lastPerson, lastBot)) return;
  const last = await prisma.scheduledEvent.findFirst({ where: { groupId: s.groupId, kind: "provoke" }, orderBy: { runAt: "desc" } });
  if (last && last.runAt > lastPerson!) return;
  if (await once(s.groupId, "provoke", 5 * 60 * 60_000)) await enqueueAi({ type: "provoke", groupId: s.groupId.toString() });
}

async function background(groupId: bigint, lastMessageAt: Date | null, now: Date) {
  // digest imported chat history into long-term memory, a few chunks per 10 minutes
  if (aiAvailable() && (await prisma.importedMessage.count({ where: { groupId, processed: false } })) > 0 && (await once(groupId, "import_digest", 10 * 60_000)))
    await enqueueAi({ type: "import_digest", groupId: groupId.toString() });

  // summarise stale unsummarised chatter (keeps long-term memory current in quiet groups)
  const quietFor = lastMessageAt ? (now.getTime() - lastMessageAt.getTime()) / 60000 : 0;
  if (quietFor > 30 && (await prisma.message.count({ where: { groupId, summarized: false, fromBot: false } })) >= 10 && (await once(groupId, "summarize", 2 * 60 * 60_000)))
    await enqueueAi({ type: "summarize", groupId: groupId.toString() });
}
