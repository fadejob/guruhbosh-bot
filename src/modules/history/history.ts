/**
 * Imported chat history → group context.
 *  - importExportDir: parse Telegram Desktop HTML export, dedupe, store in imported_messages
 *  - linkImports: attach imports to the live group with the same title (or via /tarix_ulash)
 *  - digestImported: AI summarises history in chunks into long-term memories (resumable)
 *  - historyProfile: cheap, AI-free stats that always go into the prompt
 */
import { readdirSync, readFileSync, copyFileSync, mkdirSync, existsSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { prisma, logger } from "../../lib/infra";
import { env } from "../../lib/env";
import { aiStructured } from "../ai/schemas";
import { embed, transcribe, aiAvailable } from "../ai/mistral";
import { PERSONA } from "../ai/persona";
import { getSettings } from "../admin/settings";
import { redact } from "../moderation/moderation";
import { displayName } from "../mentions/mentions";
import { parseExportHtml, chatTitle } from "./exportParser";

export async function importExportDir(dir: string): Promise<{ title: string; parsed: number; inserted: number; linkedGroupId: bigint | null }> {
  const files = readdirSync(dir).filter((f) => /^messages\d*\.html$/.test(f)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (!files.length) throw new Error(`no messages*.html in ${dir}`);
  const title = chatTitle(readFileSync(path.join(dir, files[0]), "utf8")) ?? path.basename(dir);
  const group = await prisma.group.findFirst({ where: { title } });
  const mediaDir = path.resolve(env().LOCAL_STORAGE_DIR, "imports");
  mkdirSync(mediaDir, { recursive: true });

  let parsed = 0;
  let inserted = 0;
  for (const f of files) {
    const msgs = parseExportHtml(readFileSync(path.join(dir, f), "utf8"));
    parsed += msgs.length;
    const rows = msgs.map((m) => {
      let mediaPath: string | null = null;
      if (m.kind === "voice" && m.mediaHref && !m.mediaHref.startsWith("http")) {
        const src = path.join(dir, m.mediaHref);
        if (existsSync(src)) {
          mediaPath = path.join("imports", `${m.hash.slice(0, 16)}${path.extname(src) || ".ogg"}`);
          const dst = path.resolve(env().LOCAL_STORAGE_DIR, mediaPath);
          if (!existsSync(dst)) copyFileSync(src, dst);
        }
      }
      return {
        importKey: path.basename(dir),
        groupTitle: title,
        groupId: group?.id ?? null,
        hash: m.hash,
        sourceId: m.sourceId,
        fromName: m.fromName,
        sentAt: m.sentAt,
        kind: m.kind,
        text: redact(m.text).slice(0, 2000),
        replyToSourceId: m.replyToSourceId,
        mediaPath,
        mediaData: mediaPath ? readFileSync(path.resolve(env().LOCAL_STORAGE_DIR, mediaPath)) : null,
      };
    });
    for (let i = 0; i < rows.length; i += 500) {
      const r = await prisma.importedMessage.createMany({ data: rows.slice(i, i + 500), skipDuplicates: true });
      inserted += r.count;
    }
  }
  if (group) await refreshAliases(group.id);
  return { title, parsed, inserted, linkedGroupId: group?.id ?? null };
}

const linked = new Set<string>();
/** Attach unlinked imports with this title to the group. Returns number of messages linked. */
export async function linkImports(groupId: bigint, title: string, force = false): Promise<number> {
  if (!force && linked.has(groupId.toString())) return 0;
  linked.add(groupId.toString());
  const r = await prisma.importedMessage.updateMany({ where: { groupTitle: title, groupId: null }, data: { groupId } });
  if (r.count) {
    await refreshAliases(groupId);
    logger.info({ groupId: groupId.toString(), count: r.count }, "imported history linked to group");
  }
  return r.count;
}

/** Map export display names to Telegram users when the match is unambiguous. */
export async function refreshAliases(groupId: bigint) {
  const counts = await prisma.importedMessage.groupBy({ by: ["fromName"], where: { groupId, fromName: { not: null } }, _count: { _all: true } });
  const members = await prisma.groupMember.findMany({ where: { groupId }, include: { user: true } });
  for (const c of counts) {
    const name = c.fromName!;
    const n = name.toLowerCase().trim();
    const full = members.filter((m) => displayName(m.user).toLowerCase().trim() === n);
    const first = members.filter((m) => m.user.firstName.toLowerCase().trim() === n.split(" ")[0]);
    const match = full.length === 1 ? full[0] : first.length === 1 && full.length === 0 ? first[0] : null;
    await prisma.memberAlias.upsert({
      where: { groupId_name: { groupId, name } },
      create: { groupId, name, userId: match?.userId ?? null, messages: c._count._all },
      update: { messages: c._count._all, ...(match ? { userId: match.userId } : {}) },
    });
  }
}

/** AI-free summary of the imported history, always included in prompts. */
export async function historyProfile(groupId: bigint): Promise<string> {
  const total = await prisma.importedMessage.count({ where: { groupId } });
  if (!total) return "";
  const aliases = await prisma.memberAlias.findMany({ where: { groupId }, orderBy: { messages: "desc" }, take: 12 });
  const range = await prisma.importedMessage.aggregate({ where: { groupId }, _min: { sentAt: true }, _max: { sentAt: true } });
  const fmt = (d: Date | null) => d?.toISOString().slice(0, 10) ?? "?";
  const people = aliases.map((a) => `${a.name}${a.userId ? ` [ID ${a.userId}]` : ""} (${a.messages})`).join(", ");
  return `Guruh tarixi (${fmt(range._min.sentAt)} — ${fmt(range._max.sentAt)}, ${total} ta xabar). Eng faollar: ${people}.`;
}

/** Messages per digest call; sized for the Groq free tier (8k tokens/minute per key). */
export const DIGEST_CHUNK = 70;

const ImportDigest = z.object({
  summary: z.string().max(1500),
  topic: z.string().max(150),
  memories: z
    .array(
      z.object({
        about: z.string().max(80).nullable().optional(), // person name from the export, or null for the whole group
        type: z.enum(["event", "inside_joke", "topic", "style", "fact", "interest", "habit", "relation"]),
        content: z.string().min(3).max(300),
      }),
    )
    .max(20)
    .default([]),
  humor_style: z.string().max(250).nullable().optional(),
});

async function transcribeImportedVoices(ids: bigint[]) {
  const rows = await prisma.importedMessage.findMany({ where: { id: { in: ids }, kind: "voice", OR: [{ mediaPath: { not: null } }, { mediaData: { not: null } }] } });
  for (const r of rows) {
    if (r.text && r.text.length > 20) continue; // already transcribed
    try {
      const file = r.mediaPath ? path.resolve(env().LOCAL_STORAGE_DIR, r.mediaPath) : null;
      const bytes = file && existsSync(file) ? readFileSync(file) : r.mediaData ? Buffer.from(r.mediaData) : null;
      if (!bytes) continue;
      const t = await transcribe(bytes, "voice.ogg");
      if (t) await prisma.importedMessage.update({ where: { id: r.id }, data: { text: `[ovozli xabar] ${redact(t)}`.slice(0, 2000) } });
    } catch (e) {
      logger.warn({ e: (e as Error).message }, "import voice transcription failed");
      if (!aiAvailable()) return;
    }
  }
}

/** Digest up to `maxChunks` chunks of unprocessed imported history into long-term memory. */
export async function digestImported(groupId: bigint, maxChunks = process.env.JOB_MODE === "http" ? 1 : 4): Promise<number> {
  if ((await getSettings(groupId)).memoryEnabled === false) return 0;
  let done = 0;
  const aliases = await prisma.memberAlias.findMany({ where: { groupId } });
  const aliasMap = new Map(aliases.map((a) => [a.name.toLowerCase(), a.userId]));
  for (let c = 0; c < maxChunks; c++) {
    if (!aiAvailable()) break;
    const chunk = await prisma.importedMessage.findMany({ where: { groupId, processed: false }, orderBy: { sentAt: "asc" }, take: DIGEST_CHUNK });
    if (!chunk.length) break;
    await transcribeImportedVoices(chunk.map((m) => m.id));
    const fresh = await prisma.importedMessage.findMany({ where: { id: { in: chunk.map((m) => m.id) } }, orderBy: { sentAt: "asc" } });
    const transcript = fresh
      .map((m) => `${m.sentAt.toISOString().slice(0, 16).replace("T", " ")} ${m.fromName ?? "?"}: ${m.text ?? ""}`.slice(0, 500))
      .join("\n");

    const { data } = await aiStructured(
      ImportDigest,
      [
        { role: "system", content: PERSONA },
        {
          role: "system",
          content: `Sen do'stlar guruhining eski yozishmalarini o'qib, kelajakda hazil qilish uchun xotira yig'yapsan. JSON qaytar:
{"summary":"bu davrda nima bo'ldi","topic":"asosiy mavzu","memories":[{"about":"ism yoki null","type":"event|inside_joke|topic|style|fact|interest|habit|relation","content":"..."}],"humor_style":"guruh hazil uslubi"}
Qoidalar: ichki hazillar, laqablar, takrorlanuvchi mavzular, kim nimaga qiziqadi, kulgili voqealar — eng qimmatli. "about" — yozishmadagi ism aynan.
Telefon, manzil, pul, sog'liq, parol, intim va shaxsiy sirlarni YOZMA. Taxminlarni fakt deb yozma.
Barcha matnlarni (summary, topic, content, humor_style) faqat O'ZBEK tilida yoz.`,
        },
        { role: "user", content: transcript },
      ],
      { maxTokens: 1200, temperature: 0.2, timeoutMs: 60_000 },
    );

    await prisma.conversation.create({
      data: { groupId, topic: `[tarix] ${data.topic}`, summary: data.summary, fromMsgId: chunk[0].id, toMsgId: chunk[chunk.length - 1].id },
    });
    if (data.humor_style) await prisma.group.update({ where: { id: groupId }, data: { humorStyle: data.humor_style } });

    const toEmbed: { text: string; gm?: bigint; um?: bigint }[] = [];
    for (const m of data.memories) {
      const content = redact(m.content);
      const userId = m.about ? aliasMap.get(m.about.toLowerCase()) : null;
      if (userId && ["interest", "habit", "relation", "fact"].includes(m.type)) {
        const row = await prisma.userMemory.create({ data: { groupId, userId, type: m.type === "fact" ? "stated_fact" : m.type, content, source: "stated" } });
        toEmbed.push({ text: content, um: row.id });
      } else {
        const type = ["event", "inside_joke", "topic", "style", "fact"].includes(m.type) ? m.type : "fact";
        const row = await prisma.groupMemory.create({ data: { groupId, type, content: m.about ? `${m.about}: ${content}` : content } });
        toEmbed.push({ text: row.content, gm: row.id });
      }
    }
    if (toEmbed.length) {
      try {
        const vecs = await embed(toEmbed.map((t) => t.text));
        await prisma.memoryEmbedding.createMany({ data: toEmbed.map((t, i) => ({ groupId, groupMemoryId: t.gm ?? null, userMemoryId: t.um ?? null, vector: vecs[i] })) });
      } catch (e) {
        logger.warn({ e: (e as Error).message }, "embedding imported memories failed");
      }
    }
    await prisma.importedMessage.updateMany({ where: { id: { in: chunk.map((m) => m.id) } }, data: { processed: true } });
    done += chunk.length;
  }
  return done;
}
