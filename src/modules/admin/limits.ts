/** Limits of one group, set in the web panel and checked wherever somebody asks the bot for something. */
import type { GroupSettings } from "@prisma/client";
import { prisma } from "../../lib/infra";
import { kvGet, kvIncr, kvSetNx, rateLimit } from "../../lib/kv";
import { chatOpen, localMidnight } from "../scheduler/plan";
import { sendHtml } from "../telegram/api";
import { getSettings, isPaused } from "./settings";

export const LIMITS = {
  userPerMinute: { label: "Bir odam, daqiqasiga", note: "Botga nechta murojaat qilishi mumkin", min: 1, max: 30 },
  groupPerMinute: { label: "Butun guruh, daqiqasiga", note: "Hammaning murojaati birga", min: 1, max: 60 },
  answersPerDay: { label: "Butun guruh, kuniga", note: "0 bo'lsa, cheklanmaydi", min: 0, max: 5000 },
  memesPerHour: { label: "Meme, soatiga", note: "Rasm yasash eng ko'p kuch oladi", min: 0, max: 20 },
  soloPointsPerDay: { label: "Yakka o'yin balli, kuniga", note: "Bir odam botga qarshi o'yinlardan shuncha ball oladi", min: 0, max: 500 },
} as const satisfies Partial<Record<keyof GroupSettings, { label: string; note: string; min: number; max: number }>>;
export type LimitKey = keyof typeof LIMITS;

export const SWITCHES = {
  autoJokes: "Kunlik latifa",
  gamesEnabled: "Tanlov, duellar va provokatsiya",
  memesEnabled: "Meme",
  rudeEnabled: "So'kinish: bot dag'al so'zlarni ishlatadi",
} as const satisfies Partial<Record<keyof GroupSettings, string>>;
export type SwitchKey = keyof typeof SWITCHES;

/** The panel's form as clean values; null = a number is missing or out of range. */
export function readLimits(get: (name: string) => unknown): (Record<LimitKey, number> & Record<SwitchKey, boolean>) | null {
  const out: Record<string, number | boolean> = {};
  for (const [key, { min, max }] of Object.entries(LIMITS)) {
    const raw = String(get(key) ?? "").trim();
    const n = Number(raw);
    if (!/^\d+$/.test(raw) || n < min || n > max) return null;
    out[key] = n;
  }
  for (const key of Object.keys(SWITCHES)) out[key] = get(key) === "on";
  return out as Record<LimitKey, number> & Record<SwitchKey, boolean>;
}

const JOKES = ["joke"];
const SHOW = ["cheer", "offer", "duel", "duel_start", "quiz", "quiz_results", "weekly"];

export async function saveLimits(groupId: bigint, data: NonNullable<ReturnType<typeof readLimits>>) {
  await prisma.groupSettings.upsert({ where: { groupId }, create: { groupId, ...data }, update: data });
  // what is switched off must not come out later today either
  const off = [...(data.autoJokes ? [] : JOKES), ...(data.gamesEnabled ? [] : SHOW)];
  if (off.length) await prisma.scheduledEvent.deleteMany({ where: { groupId, done: false, kind: { in: off } } });
}

const dayKey = (groupId: bigint, timezone: string) => `answers:${groupId}:${localMidnight(new Date(), timezone).getTime()}`;
export const answersToday = async (groupId: bigint, timezone: string) => Number((await kvGet(dayKey(groupId, timezone))) ?? 0);

/** Is Zarda awake in this group's chat right now: within its hours and not switched off? Otherwise every request meets silence. */
export const awake = (s: GroupSettings, now = new Date()) => !isPaused(s, now) && chatOpen(now, s.timezone, s.chatStart, s.chatEnd);
export async function chatAwake(groupId: bigint): Promise<boolean> {
  return awake(await getSettings(groupId));
}

/** May this person get an answer now? Outside chat hours or too fast = silence; the day's limit is announced once. */
export async function mayAnswer(groupId: bigint, userId: bigint, replyTo?: number): Promise<boolean> {
  const s = await getSettings(groupId);
  if (!awake(s)) return false;
  if (!(await rateLimit(`direct:${groupId}:${userId}`, s.userPerMinute, 60))) return false;
  if (!(await rateLimit(`direct:${groupId}`, s.groupPerMinute, 60))) return false;
  const key = dayKey(groupId, s.timezone);
  if ((await kvIncr(key, 1, 2 * 86_400)) <= s.answersPerDay || !s.answersPerDay) return true;
  if (await kvSetNx(`${key}:said`, "1", 2 * 86_400)) await sendHtml(groupId, "Bugungi javoblarim limiti tugadi, ertaga davom etamiz.", { replyTo }).catch(() => undefined);
  return false;
}
