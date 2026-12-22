/** Media understanding: voice → Voxtral transcription, photo → vision description. */
import { spawn } from "node:child_process";
import { prisma, logger } from "../../lib/infra";
import { describeImage, transcribe } from "../ai/mistral";
import { downloadFile, botInfo } from "../telegram/api";
import { redact } from "../moderation/moderation";
import { CALLED } from "../telegram/ingest";

function ffmpegToMp3(input: Buffer): Promise<Buffer | null> {
  return new Promise((resolve) => {
    try {
      const p = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-i", "pipe:0", "-ac", "1", "-ar", "16000", "-f", "mp3", "pipe:1"]);
      const out: Buffer[] = [];
      p.stdout.on("data", (d) => out.push(d));
      p.on("error", () => resolve(null));
      p.on("close", (code) => resolve(code === 0 && out.length ? Buffer.concat(out) : null));
      p.stdin.on("error", () => undefined);
      p.stdin.end(input);
    } catch {
      resolve(null);
    }
  });
}

/** Enrich a stored media message with text (transcript / description). Returns the new text or null. */
export async function enrichMedia(groupId: bigint, tgMessageId: number, file: { kind: "voice" | "photo"; fileId: string; caption?: string; clipId?: string }) {
  try {
    let text: string;
    const clip = file.clipId ? await prisma.voiceClip.findFirst({ where: { id: BigInt(file.clipId), groupId } }) : null;
    if (clip?.transcript) {
      text = `[ovozli mem @${clip.viaBot}] "${clip.transcript}"`;
    } else if (file.kind === "voice") {
      const bytes = await downloadFile(file.fileId);
      const mp3 = await ffmpegToMp3(bytes);
      const t = mp3 ? await transcribe(mp3, "voice.mp3") : await transcribe(bytes, "voice.ogg");
      if (!t) return null;
      const clean = redact(t).slice(0, 500);
      if (clip) await prisma.voiceClip.update({ where: { id: clip.id }, data: { transcript: clean } });
      text = clip ? `[ovozli mem @${clip.viaBot}] "${clean}"` : `[ovozli xabar] ${clean}`;
    } else {
      const bytes = await downloadFile(file.fileId);
      const d = await describeImage(bytes, file.caption);
      text = `[rasm: ${redact(d)}]${file.caption ? ` ${redact(file.caption)}` : ""}`;
    }
    await prisma.message.updateMany({ where: { groupId, tgMessageId }, data: { text: text.slice(0, 2000) } });
    return text;
  } catch (e) {
    logger.warn({ e: (e as Error).message }, "media enrichment failed");
    return null;
  }
}

export async function mentionsBot(text: string): Promise<boolean> {
  const b = await botInfo();
  return text.toLowerCase().includes(b.username.toLowerCase()) || CALLED.test(text);
}

