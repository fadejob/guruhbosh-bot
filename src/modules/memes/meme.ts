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
import { sendPhoto, typing } from "../telegram/api";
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

/** Classic meme: white Impact-style text with black outline, optional top line + bottom punchline. */
export async function overlayCaption(image: Buffer, caption: string, top = ""): Promise<Buffer> {
  const img = sharp(image).resize({ width: 1024, height: 1024, fit: "cover" });
  const W = 1024,
    H = 1024;
  const block = (text: string, anchor: "top" | "bottom") => {
    const lines = wrap(text.toUpperCase(), 22).slice(0, 3);
    if (!lines.length) return "";
    const fs = lines.length > 2 ? 62 : 74;
    const y0 = anchor === "top" ? 30 + fs : H - 40 - (lines.length - 1) * (fs + 8);
    return lines.map((l, i) => `<text class="t" style="font-size:${fs}px;stroke-width:${Math.round(fs / 12)}px" x="${W / 2}" y="${y0 + i * (fs + 8)}">${xml(l)}</text>`).join("");
  };
  const svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
  <style>.t{font-family:Impact,'Anton','Arial Black',sans-serif;font-weight:900;fill:#fff;stroke:#000;paint-order:stroke;text-anchor:middle}</style>
  ${block(top, "top")}${block(caption, "bottom")}
</svg>`;
  return img.composite([{ input: Buffer.from(svg), top: 0, left: 0 }]).jpeg({ quality: 88 }).toBuffer();
}

export async function createMeme(groupId: bigint, idea: string, replyTo?: number) {
  const settings = await getSettings(groupId);
  if (!settings.memesEnabled) return;
  if (!(await rateLimit(`meme:${groupId}`, settings.memesPerHour, 3600))) return; // memes are the AI's own choice → stay silent when over quota
  const h = ideaHash(idea);
  const dup = await prisma.generatedMedia.findFirst({ where: { groupId, ideaHash: h } });
  if (dup) {
    logger.info({ groupId: groupId.toString() }, "duplicate meme idea skipped");
    return;
  }
  await typing(groupId, "upload_photo");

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
          content: `Vaziyat: "${idea}".
Shu vaziyat uchun klassik internet meme o'yla. Meme kuchi — YOZUVDA, rasm esa yozuvdagi hazilni ko'rsatadi.
- top_text: o'zbekcha vaziyat (masalan "BOBUR: 5 MINUTDA CHIQAMAN"), max 7 so'z. Guruhdagi odamning ismi yoki laqabini ishlat.
- caption: o'zbekcha zarba gap / natija (masalan "2 SOATDAN KEYIN:"), max 7 so'z. Mantiqli va hamma tushunadigan bo'lsin.
- image_prompt: INGLIZ tilida, AYNAN shu hazilni ko'rsatadigan bitta aniq sahna: kim (oddiy yigit, aniq kiyim/holat), nima qilyapti, qayerda, yuz ifodasi. Fotorealistik meme uslubi, kuchli emotsiya, oddiy fon. Rasmda hech qanday yozuv bo'lmasin. Mavhum, ramziy, syurreal narsalar YO'Q.
- Agar vaziyatdan haqiqatan kulgili va tushunarli meme chiqmasa — {"skip":true}.
Oldingi memlar (takrorlama): ${prev.map((p) => p.caption).join(" | ") || "yo'q"}.
JSON: {"skip":false,"top_text":"...","caption":"...","image_prompt":"..."}`,
        },
      ],
      { temperature: 0.8, maxTokens: 500 },
    );
    if (plan.skip || !plan.caption || plan.image_prompt.length < 15) {
      logger.info({ groupId: groupId.toString() }, "AI skipped weak meme idea");
      return;
    }
    const raw = await generateImage(plan.image_prompt);
    const meme = await overlayCaption(raw, plan.caption, plan.top_text);
    const key = `memes/${groupId}/${Date.now()}-${h}.jpg`;
    const storageKey = await saveMedia(key, meme, "image/jpeg");
    const sent = await sendPhoto(groupId, meme, "", replyTo);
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
  }
}
