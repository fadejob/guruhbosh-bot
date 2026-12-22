/**
 * Live delivery of table views through Supabase Realtime (public broadcast channels with unguessable names).
 * Every player has a channel of their own, so hidden cards and roles never reach anybody else.
 * Without the two settings nothing is sent and the phones simply keep long polling.
 */
import { createHmac } from "node:crypto";
import { env } from "../../lib/env";
import { logger } from "../../lib/infra";

export interface LiveConfig {
  url: string;
  key: string;
}
/** The publishable key is made for browsers, so it may travel to the phone. */
export function liveConfig(): LiveConfig | null {
  const { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: key } = env();
  return url && key ? { url: url.replace(/\/+$/, ""), key } : null;
}

export const liveChannel = (room: string, uid: string): string | null =>
  liveConfig() ? `t-${createHmac("sha256", env().TELEGRAM_BOT_TOKEN).update(`live:${room}:${uid}`).digest("base64url")}` : null;

export async function broadcast(messages: { topic: string; payload: unknown }[]): Promise<void> {
  const cfg = liveConfig();
  if (!cfg || !messages.length) return;
  try {
    const res = await fetch(`${cfg.url}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: cfg.key },
      body: JSON.stringify({ messages: messages.map((m) => ({ ...m, event: "view", private: false })) }),
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) logger.warn({ status: res.status }, "live broadcast refused");
  } catch (e) {
    logger.warn({ e: (e as Error).message }, "live broadcast failed");
  }
}
