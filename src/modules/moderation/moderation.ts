/**
 * Safety & limits: secret redaction before anything reaches the AI,
 * output filtering, per-group rate limits and repetition guard.
 */
import { createHash } from "node:crypto";
import { kvSetNx } from "../../lib/kv";
export { rateLimit } from "../../lib/kv";

const PATTERNS: [RegExp, string][] = [
  [/\b\d{8,10}:[A-Za-z0-9_-]{30,}\b/g, "[token]"], // telegram bot tokens (before phone rule)
  [/\b\d{4}[ -]?\d{4}[ -]?\d{4}[ -]?\d{4}\b/g, "[karta]"], // card numbers
  [/(\+?998[ -]?)?\(?\d{2}\)?[ -]?\d{3}[ -]?\d{2}[ -]?\d{2}\b/g, "[telefon]"], // UZ phones
  [/\+\d{10,14}\b/g, "[telefon]"],
  [/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]"],
  [/\b(sk|mstrl|pk|rk)_[A-Za-z0-9_-]{16,}\b/g, "[kalit]"],
  [/\b[A-Z]{2}\d{7}\b/g, "[pasport]"], // UZ passport
  [/\b(parol|password|pin)\s*[:=]?\s*\S+/gi, "[maxfiy]"],
];

/** Remove secrets / personal identifiers before storing in AI context. */
export function redact(text: string): string {
  let out = text;
  for (const [re, rep] of PATTERNS) out = out.replace(re, rep);
  return out;
}

const BANNED_OUTPUT = [/\bo'l(dir|aman)\b/i, /\bsuicide\b/i, /o'zingni o'ldir/i];

/** Final gate for AI text before it goes to the group. */
export function isOutputSafe(text: string): boolean {
  if (!text.trim()) return false;
  if (BANNED_OUTPUT.some((r) => r.test(text))) return false;
  return true;
}

export function textHash(text: string): string {
  const norm = text
    .toLowerCase()
    .replace(/\{\{u:\d+\}\}/g, "")
    .replace(/[^\p{L}\p{N} ]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  return createHash("sha1").update(norm).digest("hex").slice(0, 16);
}

/** Has this exact (normalised) joke been sent to this group in the last 30 days? */
export async function isRepeat(groupId: bigint, text: string): Promise<boolean> {
  const h = textHash(text);
  return !(await kvSetNx(`joke:${groupId}:${h}`, "1", 60 * 60 * 24 * 30));
}

/** Russian/Uzbek profanity the group history contains; the bot never repeats it. */
const PROFANITY = /[\p{L}]*(х[уy][йяеиё]|xu[yi]|nahu|pizd|пизд|бля|blya|bly[aа]t|[её]б[аaнуи]|eba[nl]|dalbay|долба|dolba|suka|сука|sik[aiь]|qotoq|jalab|jalla?b|gandon|гандон|mudak|мудак)[\p{L}]*/giu;

export function maskProfanity(text: string): string {
  return text.replace(PROFANITY, "🤐").replace(/(🤐\s*){2,}/g, "🤐 ");
}
