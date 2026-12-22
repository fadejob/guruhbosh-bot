/** Per-group settings + gating rules for autonomous behaviour. */
import type { GroupSettings } from "@prisma/client";
import { prisma } from "../../lib/infra";

export async function getSettings(groupId: bigint): Promise<GroupSettings> {
  return prisma.groupSettings.upsert({ where: { groupId }, create: { groupId }, update: {} });
}

/** Is Zarda switched off in this group right now (panel)? */
export const isPaused = (s: Pick<GroupSettings, "pausedUntil">, now = new Date()) => !!s.pausedUntil && s.pausedUntil > now;
export async function pausedNow(groupId: bigint): Promise<boolean> {
  return isPaused(await getSettings(groupId));
}

export function hourIn(tz: string, d = new Date()): number {
  return Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: tz }).format(d)) % 24;
}

export function isQuietTime(s: Pick<GroupSettings, "quietStart" | "quietEnd" | "timezone">, d = new Date()): boolean {
  if (s.quietStart == null || s.quietEnd == null || s.quietStart === s.quietEnd) return false;
  const h = hourIn(s.timezone, d);
  return s.quietStart < s.quietEnd ? h >= s.quietStart && h < s.quietEnd : h >= s.quietStart || h < s.quietEnd;
}

/** Probability that the bot volunteers a reply to an ordinary message, by activity level. */
export function ambientChance(level: number): number {
  return [0, 0.08, 0.18, 0.32][Math.max(0, Math.min(3, level))];
}

/** Minimum seconds between unsolicited bot messages, by activity level. */
export function ambientCooldownSec(level: number): number {
  return [Infinity, 600, 240, 90][Math.max(0, Math.min(3, level))];
}

export const BOOL_KEYS = {
  hazil: "autoJokes",
  salom: "welcomeNew",
  meme: "memesEnabled",
  oyin: "gamesEnabled",
  xotira: "memoryEnabled",
} as const satisfies Record<string, keyof GroupSettings>;

export function settingsText(s: GroupSettings): string {
  const b = (v: boolean) => (v ? "✅" : "❌");
  return [
    `<b>ZARDA sozlamalari</b>`,
    `Faollik: <b>${s.activityLevel}</b>/3`,
    `${b(s.autoJokes)} avtomatik hazil  ·  ${b(s.welcomeNew)} yangi a'zoni kutib olish`,
    `${b(s.memesEnabled)} meme  ·  ${b(s.gamesEnabled)} o'yinlar  ·  ${b(s.memoryEnabled)} xotira`,
    `Tinch vaqt: ${s.quietStart != null ? `${s.quietStart}:00–${s.quietEnd}:00` : "yo'q"}`,
    `Avtomatik xabar limiti: ${s.autoMsgPerHour}/soat`,
  ].join("\n");
}

export function settingsKeyboard(s: GroupSettings) {
  const t = (label: string, on: boolean, key: string) => ({ text: `${on ? "✅" : "❌"} ${label}`, data: `set:${key}` });
  return [
    [
      { text: "Faollik −", data: "set:act-" },
      { text: `Faollik ${s.activityLevel}`, data: "set:noop" },
      { text: "Faollik +", data: "set:act+" },
    ],
    [t("Hazil", s.autoJokes, "hazil"), t("Salom", s.welcomeNew, "salom")],
    [t("Meme", s.memesEnabled, "meme"), t("O'yin", s.gamesEnabled, "oyin"), t("Xotira", s.memoryEnabled, "xotira")],
    [
      { text: "Limit −", data: "set:lim-" },
      { text: `${s.autoMsgPerHour}/soat`, data: "set:noop" },
      { text: "Limit +", data: "set:lim+" },
    ],
  ];
}

export async function applySettingToggle(groupId: bigint, key: string): Promise<GroupSettings> {
  const s = await getSettings(groupId);
  if (key === "act+" || key === "act-")
    return prisma.groupSettings.update({
      where: { groupId },
      data: { activityLevel: Math.max(0, Math.min(3, s.activityLevel + (key === "act+" ? 1 : -1))) },
    });
  if (key === "lim+" || key === "lim-")
    return prisma.groupSettings.update({
      where: { groupId },
      data: { autoMsgPerHour: Math.max(0, Math.min(30, s.autoMsgPerHour + (key === "lim+" ? 2 : -2))) },
    });
  const field = BOOL_KEYS[key as keyof typeof BOOL_KEYS];
  if (!field) return s;
  return prisma.groupSettings.update({ where: { groupId }, data: { [field]: !s[field] } });
}
