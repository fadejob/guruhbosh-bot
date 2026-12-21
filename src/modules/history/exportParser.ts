/**
 * Parser for Telegram Desktop HTML chat exports (messages.html, messages2.html, ...).
 * The export format is flat and stable, so messages are split into blocks and read with
 * small regexes (fast on multi-MB files). HTML exports carry display names, not user ids;
 * "joined" messages inherit the previous sender.
 */
import { createHash } from "node:crypto";

export interface ExportMessage {
  sourceId: string;
  fromName: string | null;
  sentAt: Date;
  kind: "text" | "photo" | "voice" | "video" | "sticker" | "file";
  text: string;
  replyToSourceId: string | null;
  mediaHref: string | null;
  viaBot: string | null;
  hash: string;
}

/** "20.07.2025 12:16:40 GMT+05:00" → Date */
export function parseExportDate(title: string): Date | null {
  const m = title.match(/(\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2}):(\d{2})(?: (?:GMT|UTC)([+-]\d{2}):?(\d{2}))?/);
  if (!m) return null;
  const [, d, mo, y, h, mi, s, tzh = "+00", tzm = "00"] = m;
  return new Date(`${y}-${mo}-${d}T${h}:${mi}:${s}${tzh}:${tzm}`);
}

export function cleanHtml(s: string): string {
  return s
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

export function chatTitle(html: string): string | null {
  const m = html.match(/class="page_header"[\s\S]*?class="text bold">([\s\S]*?)<\/div>/);
  return m ? cleanHtml(m[1]) : null;
}

/** Inner HTML of the first <div class="cls"> in a block (no nested divs inside these leaf elements). */
function leaf(block: string, cls: string): string | null {
  const re = new RegExp(`<div class="${cls}"[^>]*>([\\s\\S]*?)</div>`);
  const m = block.match(re);
  return m ? m[1] : null;
}

function media(block: string): { kind: ExportMessage["kind"]; href: string | null; label: string } | null {
  if (!block.includes('class="media_wrap')) return null;
  const photo = block.match(/<a class="photo_wrap[^"]*" href="([^"]+)"/);
  if (photo) return { kind: "photo", href: photo[1], label: "[rasm]" };
  const m = block.match(/<(?:a|div) class="media clearfix pull_left(?: block_link)? ([\w_]+)"(?: href="([^"]+)")?/);
  const cls = m?.[1] ?? "";
  const href = m?.[2] ?? null;
  const title = cleanHtml(leaf(block, "title bold") ?? "");
  if (/media_voice_message|media_audio_file/.test(cls)) return { kind: "voice", href, label: cls.includes("voice") ? "[ovozli xabar]" : `[audio ${title}]` };
  if (/media_video|media_round|media_animation/.test(cls)) return { kind: "video", href, label: /round/.test(cls) ? "[dumaloq video]" : "[video]" };
  if (/sticker/i.test(title) || /media_photo/.test(cls)) {
    const emoji = cleanHtml(leaf(block, "status details") ?? "");
    return { kind: "sticker", href, label: emoji && emoji.length <= 8 ? `[stiker ${emoji}]` : "[stiker]" };
  }
  return { kind: "file", href, label: `[${title || "fayl"}]` };
}

export function parseExportHtml(html: string): ExportMessage[] {
  const parts = html.split(/<div class="message /).slice(1);
  const out: ExportMessage[] = [];
  let lastFrom: string | null = null;
  for (const raw of parts) {
    const head = raw.slice(0, 120);
    if (head.startsWith("service")) {
      lastFrom = null;
      continue;
    }
    const id = head.match(/id="message(-?\d+)"/)?.[1] ?? "";
    const joined = /^default clearfix joined/.test(head);
    const dateTitle = raw.match(/class="pull_right date details" title="([^"]+)"/)?.[1] ?? "";
    const sentAt = parseExportDate(dateTitle);
    if (!sentAt) continue;

    // forwarded content has its own from_name; the sender is the first from_name before ".forwarded"
    const fwdIdx = raw.indexOf('class="forwarded body"');
    const own = fwdIdx >= 0 ? raw.slice(0, fwdIdx) : raw;
    const fromRaw = leaf(own, "from_name");
    let viaBot: string | null = null;
    if (fromRaw !== null) {
      viaBot = fromRaw.match(/via @(\w+)/)?.[1] ?? null;
      const name = cleanHtml(fromRaw.replace(/<span class="details">[\s\S]*?<\/span>/, ""));
      lastFrom = name || lastFrom;
    } else if (!joined) lastFrom = null;

    const replyTo = raw.match(/go_to_message(-?\d+)/)?.[1] ?? null;
    const content = fwdIdx >= 0 ? raw.slice(fwdIdx) : raw;
    const textRaw = content.match(/<div class="text">([\s\S]*?)<\/div>/)?.[1];
    const text = textRaw ? cleanHtml(textRaw) : "";
    const med = media(content);
    const full = [fwdIdx >= 0 ? "[forward]" : "", med?.label ?? "", text].filter(Boolean).join(" ").trim();
    if (!full) continue;
    const hash = createHash("sha1").update(`${sentAt.toISOString()}|${lastFrom ?? ""}|${full}`).digest("hex");
    out.push({
      sourceId: id,
      fromName: lastFrom,
      sentAt,
      kind: med && !text ? med.kind : "text",
      text: full,
      replyToSourceId: replyTo,
      mediaHref: med?.href ?? null,
      viaBot,
      hash,
    });
  }
  return out;
}
