/** The panel's hand on Zarda in one group: its hours, switching it off for a while, and posting into the group. */
import { prisma } from "../../lib/infra";
import { escapeHtml } from "../mentions/mentions";
import { enqueueAi } from "../../queue/queues";
import { sendHtml } from "../telegram/api";
import { getSettings } from "./settings";

/** "18:30" → minutes after midnight; null if it is not a time (pure). */
export function readTime(v: unknown): number | null {
  const m = String(v ?? "").trim().match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
export const showTime = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

export async function saveHours(groupId: bigint, start: number, end: number) {
  await prisma.groupSettings.upsert({ where: { groupId }, create: { groupId, chatStart: start, chatEnd: end }, update: { chatStart: start, chatEnd: end } });
}

/** How long Zarda may be switched off, in minutes; 0 = until it is switched on again. */
export const PAUSES: Record<string, string> = { "60": "1 soat", "180": "3 soat", "720": "12 soat", "1440": "1 kun", "4320": "3 kun", "10080": "1 hafta", "0": "Qayta yoqilgunicha" };
const FOREVER_MIN = 10 * 365 * 1440;

export async function pause(groupId: bigint, minutes: number | null) {
  const pausedUntil = minutes === null ? null : new Date(Date.now() + (minutes || FOREVER_MIN) * 60_000);
  await getSettings(groupId);
  await prisma.groupSettings.update({ where: { groupId }, data: { pausedUntil } });
}
export const forever = (d: Date) => d.getTime() - Date.now() > 365 * 864e5;

export const MAX_POST = 3500;
export type PostKind = "text" | "joke" | "video";

/** Post into the group: a text at once; a joke or a video through the job runner (they take a while), whatever the hour. */
export async function postToGroup(groupId: bigint, kind: PostKind, text: string, heroId?: bigint): Promise<"yuborildi" | "navbat" | "matn"> {
  if (kind === "text") {
    if (text.length < 1) return "matn";
    await sendHtml(groupId, escapeHtml(text), { plainForLog: `[admin] ${text}` });
    return "yuborildi";
  }
  if (kind === "video") {
    if (text.length < 2) return "matn";
    await enqueueAi({ type: "video", groupId: groupId.toString(), query: text, admin: true });
    return "navbat";
  }
  await enqueueAi({ type: "joke", groupId: groupId.toString(), request: text || undefined, heroId: heroId?.toString(), admin: true });
  return "navbat";
}

/** Block lengths the panel offers, in days. */
export const BLOCKS: Record<string, string> = { "1": "1 kun", "2": "2 kun", "7": "1 hafta", "30": "1 oy", "365": "1 yil" };
