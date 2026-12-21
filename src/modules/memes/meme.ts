/**
 * Meme pipeline: situation → idea → image prompt + caption (AI, JSON) →
 * Mistral image_generation → caption overlay (sharp/SVG) → storage → Telegram.
 */
import sharp from "sharp";
import { createHash } from "node:crypto";
import { prisma, logger } from "../../lib/infra";
import { PERSONA } from "../ai/persona";
import { aiStructured, MemePlan } from "../ai/schemas";
import { generateImage } from "../ai/mistral";
import { buildContext, contextPrompt } from "../context/memory";
import { saveMedia } from "../storage/storage";
import { sendHtml, sendPhoto, typing } from "../telegram/api";
import { escapeHtml } from "../mentions/mentions";
import { getSettings } from "../admin/settings";
import { rateLimit } from "../moderation/moderation";

export function ideaHash(idea: string) {
  return createHash("sha1").update(idea.toLowerCase().replace(/\s+/g, " ").trim()).digest("hex").slice(0, 16);
}

function wrap(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length > maxChars) {
      if (cur) lines.push(cur);
      cur = w;
    } else cur = (cur + " " + w).trim();
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 4);
}

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Classic meme caption: white Impact-style text with black outline at the bottom. */
export async function overlayCaption(image: Buffer, caption: string): Promise<Buffer> {
  const img = sharp(image).resize({ width: 1024, height: 1024, fit: "cover" });
  const W = 1024,
    H = 1024;
  const lines = wrap(caption.toUpperCase(), 22);
  const fs = lines.length > 2 ? 64 : 76;
  const startY = H - 40 - (lines.length - 1) * (fs + 8);
  const svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
  <style>.t{font-family:Impact,'Anton','Arial Black',sans-serif;font-size:${fs}px;font-weight:900;fill:#fff;stroke:#000;stroke-width:${Math.round(fs / 12)}px;paint-order:stroke;text-anchor:middle}</style>
  ${lines.map((l, i) => `<text class="t" x="${W / 2}" y="${startY + i * (fs + 8)}">${xml(l)}</text>`).join("")}
</svg>`;
  return img.composite([{ input: Buffer.from(svg), top: 0, left: 0 }]).jpeg({ quality: 88 }).toBuffer();
}

export async function createMeme(groupId: bigint, idea: string, replyTo?: number) {
  const settings = await getSettings(groupId);
  if (!settings.memesEnabled) return;
  if (!(await rateLimit(`meme:${groupId}`, 6, 3600))) {
    await sendHtml(groupId, "bu soatda meme kvotasi tugadi, rassom dam olyapti 🎨😴", { replyTo });
    return;
  }
  const h = ideaHash(idea);
  const dup = await prisma.generatedMedia.findFirst({ where: { groupId, ideaHash: h } });
  if (dup) {
    logger.info({ groupId: groupId.toString() }, "duplicate meme idea skipped");
    return;
  }
  await typing(groupId, "upload_photo");
  const status = await sendHtml(groupId, "🎨 meme chizilyapti, biroz kut...", { replyTo }).catch(() => null);

  try {
    const ctx = await buildContext(groupId);
    const prev = await prisma.generatedMedia.findMany({ where: { groupId }, orderBy: { createdAt: "desc" }, take: 8, select: { caption: true } });
    const { data: plan } = await aiStructured(
      MemePlan,
      [
        { role: "system", content: PERSONA },
        { role: "system", content: contextPrompt(ctx) },
        {
          role: "user",
          content: `Shu vaziyat uchun meme yarat: "${idea}".
image_prompt — INGLIZ tilida, multfilm/komiks uslubidagi kulgili sahna tavsifi; real odamlarning yuzini chizma, rasm ichida yozuv bo'lmasin.
caption — o'zbekcha, juda qisqa (max 8 so'z), sahnaga mos kulgili meme matni. Oldingi captionlar (takrorlama): ${prev.map((p) => p.caption).join(" | ") || "yo'q"}.
JSON: {"image_prompt":"...","caption":"..."}`,
        },
      ],
      { temperature: 0.9, maxTokens: 400 },
    );
    const raw = await generateImage(plan.image_prompt);
    const meme = await overlayCaption(raw, plan.caption);
    const key = `memes/${groupId}/${Date.now()}-${h}.jpg`;
    const storageKey = await saveMedia(key, meme, "image/jpeg");
    const sent = await sendPhoto(groupId, meme, escapeHtml(plan.caption), replyTo);
    await prisma.generatedMedia.create({
      data: {
        groupId,
        kind: "meme",
        idea,
        prompt: plan.image_prompt,
        caption: plan.caption,
        storageKey,
        ideaHash: h,
        tgFileId: sent.photo?.[sent.photo.length - 1]?.file_id ?? null,
      },
    });
  } catch (e) {
    logger.error({ e: (e as Error).message }, "meme failed");
    await sendHtml(groupId, "rassom qalamini sindirib qo'ydi, meme chiqmadi 🥲 keyinroq urinib ko'r", { replyTo }).catch(() => undefined);
  } finally {
    if (status) {
      const { tg } = await import("../telegram/api");
      await tg().deleteMessage(groupId.toString(), status.message_id).catch(() => undefined);
    }
  }
}
