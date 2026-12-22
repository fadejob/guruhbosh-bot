/**
 * Context & memory.
 *  A. short-term  — last messages of the group (DB), current topic, active game
 *  B. long-term   — group_memories / user_memories (+ embeddings)
 *  C. retrieval   — cosine top-k over this group's embeddings only
 * Everything is keyed by groupId; no query ever crosses groups.
 */
import { prisma, logger } from "../../lib/infra";
import { embed, embedMinScore } from "../ai/mistral";
import { aiStructured, MemoryExtraction } from "../ai/schemas";
import { leaksExample, PERSONA } from "../ai/persona";
import { displayName, membersForPrompt, type MemberRef } from "../mentions/mentions";
import { maskProfanity, redact } from "../moderation/moderation";
import { currentMood } from "../emotion/emotion";
import { historyProfile } from "../history/history";

export const SHORT_TERM_LIMIT = 30;
export const SUMMARIZE_EVERY = 40;

export function cosine(a: number[], b: number[]): number {
  let dot = 0,
    na = 0,
    nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

export async function getMembers(groupId: bigint): Promise<MemberRef[]> {
  const rows = await prisma.groupMember.findMany({
    where: { groupId, status: { not: "left" } },
    include: { user: true },
    orderBy: { lastSeenAt: "desc" },
    take: 80,
  });
  return rows
    .filter((r) => !r.user.isBot)
    .map((r) => ({ id: r.userId, username: r.user.username, firstName: r.user.firstName, lastName: r.user.lastName }));
}

export async function recentMessages(groupId: bigint, limit = SHORT_TERM_LIMIT) {
  const rows = await prisma.message.findMany({
    where: { groupId },
    orderBy: { createdAt: "desc" },
    take: limit,
    include: { user: true },
  });
  return rows.reverse();
}

type Rows = Awaited<ReturnType<typeof recentMessages>>;
const humanWords = (rows: Rows) => rows.filter((m) => !m.fromBot).map((m) => `${m.user ? displayName(m.user) : ""} ${m.text ?? ""}`).join(" ");

/** Everything that proves a person or event is real here; the bot's own words prove nothing. */
export const realPeopleText = (ctx: Pick<GroupContext, "members" | "msgs" | "memories" | "jokes" | "oldSnippets" | "style">) =>
  [...ctx.members.map(displayName), humanWords(ctx.msgs), ...ctx.memories, ...ctx.jokes, ...ctx.oldSnippets, ...ctx.style].join(" ");

export function formatTranscript(rows: Rows): string {
  const real = humanWords(rows);
  return rows
    .filter((m) => !m.fromBot || !leaksExample(m.text ?? "", real, { wording: true })) // an old slip must not become a "fact"
    .map((m) => {
      const who = m.fromBot ? "GURUHBOSH (sen)" : m.user ? `${displayName(m.user)} [ID ${m.userId}]` : "?";
      const kind = m.kind !== "text" ? `(${m.kind}) ` : "";
      return `${who}: ${kind}${redact(m.text ?? "").slice(0, 400)}`;
    })
    .join("\n");
}

/** Retrieve long-term memories relevant to the current conversation (this group only). */
/** Word stems (first 4 letters) of a message: matches Uzbek suffixed forms like "ilyosni" → "ilyo". */
export function stems(text: string): string[] {
  return [...new Set(text.toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, " ").split(/\s+/).filter((w) => w.length >= 4).map((w) => w.slice(0, 4)))];
}

export async function retrieveMemories(groupId: bigint, queryText: string, k = 10, focus = ""): Promise<string[]> {
  const rows = await prisma.memoryEmbedding.findMany({
    where: { groupId },
    include: { groupMemory: true, userMemory: { include: { user: true } } },
    take: 600,
    orderBy: { id: "desc" },
  });
  if (!rows.length) return [];
  let scored: { text: string; score: number; gmId?: bigint }[];
  try {
    const [q] = await embed([queryText.slice(-3000)]);
    const keys = stems(focus);
    scored = rows.map((r) => {
      const text = memoryText(r);
      const low = text.toLowerCase();
      const hits = keys.filter((s) => low.includes(s)).length; // the message being answered matters most
      return { text, score: cosine(q, r.vector) + 0.2 * hits, gmId: r.groupMemoryId ?? undefined };
    });
  } catch (e) {
    logger.warn({ e: (e as Error).message }, "embed failed, falling back to recent memories");
    scored = rows.slice(0, k).map((r) => ({ text: memoryText(r), score: 1 }));
  }
  const top = scored.sort((a, b) => b.score - a.score).slice(0, k).filter((s) => s.score > embedMinScore() || s.score === 1);
  const ids = top.map((t) => t.gmId).filter((x): x is bigint => !!x);
  if (ids.length) await prisma.groupMemory.updateMany({ where: { id: { in: ids }, groupId }, data: { lastUsedAt: new Date() } });
  return top.map((t) => t.text);
}

function memoryText(r: {
  groupMemory: { type: string; content: string } | null;
  userMemory: { type: string; content: string; source: string; user: { firstName: string } } | null;
}): string {
  if (r.groupMemory) return `[guruh/${r.groupMemory.type}] ${r.groupMemory.content}`;
  if (r.userMemory)
    return `[${r.userMemory.user.firstName}/${r.userMemory.type}${r.userMemory.source === "inferred" ? ", TAXMIN — fakt emas" : ""}] ${r.userMemory.content}`;
  return "";
}

/** Long-term group profile that is always included (small). */
export async function groupProfile(groupId: bigint): Promise<string> {
  const g = await prisma.group.findUnique({ where: { id: groupId } });
  const jokes = await prisma.groupMemory.findMany({
    where: { groupId, type: { in: ["inside_joke", "style"] } },
    orderBy: [{ weight: "desc" }, { createdAt: "desc" }],
    take: 5,
  });
  const lastConv = await prisma.conversation.findFirst({ where: { groupId }, orderBy: { createdAt: "desc" } });
  const history = await historyProfile(groupId);
  return [
    history,
    `Guruh: ${g?.title ?? "?"}${g?.description ? ` — ${g.description}` : ""}`,
    g?.humorStyle ? `Guruhning hazil uslubi: ${g.humorStyle}` : "",
    jokes.length ? `Ichki hazillar:\n${jokes.map((j) => `- ${j.content}`).join("\n")}` : "",
    lastConv ? `Oldingi suhbat xulosasi (${lastConv.topic}): ${lastConv.summary}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Voice clips this group uses (e.g. via @ovozqanibot) that the bot may re-send. */
export async function voiceClips(groupId: bigint, n = 25) {
  return prisma.voiceClip.findMany({
    where: { groupId, transcript: { not: null } },
    orderBy: [{ uses: "desc" }, { lastUsedAt: "desc" }],
    take: n,
  });
}

/** AI-free retrieval over imported history: old messages sharing rare words with the current chat. */
export async function historySnippets(groupId: bigint, text: string, n = 6): Promise<string[]> {
  const words = [...new Set(text.toLowerCase().match(/[\p{L}']{5,}/gu) ?? [])].sort((a, b) => b.length - a.length).slice(0, 4);
  if (!words.length) return [];
  const rows = await prisma.importedMessage.findMany({
    where: { groupId, kind: "text", OR: words.map((w) => ({ text: { contains: w, mode: "insensitive" as const } })) },
    orderBy: { sentAt: "desc" },
    take: n,
  });
  return rows.map((r) => `${r.sentAt.toISOString().slice(0, 10)} ${r.fromName ?? "?"}: ${(r.text ?? "").slice(0, 200)}`);
}

export async function recentBotOutputs(groupId: bigint, n = 12): Promise<string[]> {
  const rows = await prisma.aiInteraction.findMany({
    where: { groupId, success: true, output: { not: null } },
    orderBy: { createdAt: "desc" },
    take: n,
    select: { output: true },
  });
  return rows.map((r) => r.output!).filter(Boolean);
}

/** How this group really writes: a random sample of its own short messages, so the bot's tone drifts towards theirs. */
export function pickStyle(texts: string[], n = 10, rand: () => number = Math.random): string[] {
  const usable = [...new Set(texts.map((t) => maskProfanity(t.replace(/@\w+/g, "").replace(/\s+/g, " ").trim())))].filter((t) => t.length >= 8 && t.length <= 110 && !/https?:|^[[/]|🤐/.test(t));
  if (usable.length < 12) return []; // too little to call it a style
  return usable.map((t) => ({ t, r: rand() })).sort((a, b) => a.r - b.r).slice(0, n).map((x) => x.t);
}

/** What an ordinary answer needs: who is here and the last few messages. No memories, inside jokes or old history. */
export async function talkContext(groupId: bigint) {
  const [members, msgs, recentJokes] = await Promise.all([getMembers(groupId), recentMessages(groupId, 6), recentBotOutputs(groupId)]);
  return { members, msgs, recentJokes, memories: [] as string[] };
}

/** Build the full context block for a comedian prompt: jokes, roasts, clips and the bot's own messages. */
export async function buildContext(groupId: bigint) {
  const [members, msgs, profile, recentJokes] = await Promise.all([
    getMembers(groupId),
    recentMessages(groupId),
    groupProfile(groupId),
    recentBotOutputs(groupId),
  ]);
  const transcript = formatTranscript(msgs);
  const humanText = msgs.filter((m) => !m.fromBot).slice(-8).map((m) => m.text ?? "").join("\n");
  const [mood, chatter, liked, memories, oldSnippets, clips, insideJokes] = await Promise.all([
    currentMood(groupId),
    prisma.message.findMany({ where: { groupId, fromBot: false, kind: "text" }, orderBy: { createdAt: "desc" }, take: 400, select: { text: true } }),
    prisma.message.findMany({ where: { groupId, fromBot: true, reaction: { gt: 0 } }, orderBy: [{ reaction: "desc" }, { createdAt: "desc" }], take: 3, select: { text: true } }),
    humanText.trim() ? retrieveMemories(groupId, humanText, 10, msgs.filter((m) => !m.fromBot).at(-1)?.text ?? "") : Promise.resolve([] as string[]),
    humanText.trim() ? historySnippets(groupId, humanText) : Promise.resolve([] as string[]),
    voiceClips(groupId),
    prisma.groupMemory.findMany({ where: { groupId, type: "inside_joke" }, select: { content: true }, take: 80 }),
  ]);
  // a few random inside jokes / nicknames give every reply the group's own flavour
  const jokes = insideJokes
    .map((j) => j.content)
    .filter((c) => !memories.some((m) => m.includes(c)))
    .sort(() => Math.random() - 0.5)
    .slice(0, 6);
  const optedOut = await prisma.user.findMany({
    where: { roastOptOut: true, memberships: { some: { groupId } } },
    select: { id: true },
  });
  const real = `${members.map(displayName).join(" ")} ${humanWords(msgs)}`;
  const clean = (xs: string[]) => xs.filter((x) => !leaksExample(x, real, { wording: true }));
  return { members, msgs, transcript, profile, memories, oldSnippets, clips, recentJokes: clean(recentJokes), jokes, mood, style: pickStyle(chatter.map((c) => c.text ?? "")), liked: clean(liked.map((l) => l.text ?? "")), roastOptOut: optedOut.map((u) => u.id) };
}
export type GroupContext = Awaited<ReturnType<typeof buildContext>>;

export function contextPrompt(ctx: GroupContext): string {
  return [
    ctx.profile,
    `Guruh a'zolari:\n${membersForPrompt(ctx.members)}`,
    ctx.roastOptOut.length ? `Bu ID'lar roast qilinishni xohlamaydi (ulardan kulma): ${ctx.roastOptOut.join(", ")}` : "",
    ctx.memories.length ? `Eslab qolingan narsalar:\n${ctx.memories.map((m) => `- ${m}`).join("\n")}` : "",
    ctx.jokes?.length ? `Guruhning ichki hazillari va laqablari (o'rni kelsa ishlat):\n${ctx.jokes.map((m) => `- ${m}`).join("\n")}` : "",
    ctx.oldSnippets.length ? `Guruh tarixidan mos eski xabarlar (eslatma sifatida ishlatsang bo'ladi):\n${ctx.oldSnippets.map((m) => `- ${m}`).join("\n")}` : "",
    ctx.recentJokes.length ? `Sening oxirgi gaplaring (TAKRORLAMA):\n${ctx.recentJokes.map((j) => `- ${j.slice(0, 160)}`).join("\n")}` : "",
    ctx.style.length ? `Guruhdagilar shunday yozadi (ohangi, qisqaligi va shevasini o'zlashtir, gapning o'zini ko'chirma):\n${ctx.style.map((s) => `- ${s}`).join("\n")}` : "",
    ctx.liked.length ? `Guruhga yoqqan gaplaring (shu yo'nalishda chuqurlash, takrorlama):\n${ctx.liked.map((s) => `- ${s.slice(0, 160)}`).join("\n")}` : "",
    `Hozirgi kayfiyating: ${ctx.mood}.`,
    `Oxirgi xabarlar:\n${ctx.transcript || "(hali xabar yo'q)"}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** One thing the group knows, for a clip caption: an inside joke, a memory, an old line or something just written. */
export function oneThing(ctx: GroupContext, rand: () => number = Math.random): string {
  const all = [...ctx.jokes, ...ctx.memories, ...ctx.oldSnippets, ...ctx.msgs.filter((m) => !m.fromBot && m.text).slice(-4).map((m) => `${m.user ? displayName(m.user) : "kimdir"}: ${m.text!.slice(0, 200)}`)];
  return all[Math.floor(rand() * all.length)] ?? "";
}

/**
 * Periodic summarisation: compress unsummarised messages into a conversation summary
 * and extract long-term memories. Inferred traits are stored with source="inferred", verified=false.
 */
export async function summarizeGroup(groupId: bigint): Promise<number> {
  const settings = await prisma.groupSettings.findUnique({ where: { groupId } });
  const msgs = await prisma.message.findMany({
    where: { groupId, summarized: false },
    orderBy: { createdAt: "asc" },
    take: 120,
    include: { user: true },
  });
  if (msgs.length < 10) return 0;
  const transcript = formatTranscript(msgs);
  const members = await getMembers(groupId);
  const optOut = new Set(
    (await prisma.user.findMany({ where: { profilingOptOut: true }, select: { id: true } })).map((u) => u.id.toString()),
  );

  if (settings?.memoryEnabled !== false) {
    const { data } = await aiStructured(
      MemoryExtraction,
      [
        { role: "system", content: PERSONA },
        {
          role: "system",
          content: `Sen guruh xotirasini yuritasan. Quyidagi suhbatdan JSON chiqar:
{"summary": "suhbat qisqa xulosasi", "topic": "asosiy mavzu", "group_memories":[{"type":"event|inside_joke|topic|style|fact","content":"..."}], "user_memories":[{"user_id":"ID","type":"interest|habit|relation|stated_fact|trait_guess","content":"...","source":"stated|inferred"}], "humor_style": "guruh hazil uslubi yoki null"}
Qoidalar: faqat kelajakdagi hazillar uchun foydali, takrorlanmaydigan narsalarni yoz. Telefon, manzil, pul, sog'liq, parol, shaxsiy sirlarni HECH QACHON yozma.
Foydalanuvchi o'zi aytgan narsa — "stated". Sen taxmin qilgan xarakter — "inferred" va type "trait_guess". user_id faqat ro'yxatdagi ID bo'lsin.
A'zolar:\n${membersForPrompt(members)}`,
        },
        { role: "user", content: transcript },
      ],
      { maxTokens: 1200, temperature: 0.2 },
    );

    const memberIds = new Set(members.map((m) => m.id.toString()));
    await prisma.conversation.create({
      data: { groupId, topic: data.topic, summary: data.summary, fromMsgId: msgs[0].id, toMsgId: msgs[msgs.length - 1].id },
    });
    if (data.humor_style) await prisma.group.update({ where: { id: groupId }, data: { humorStyle: data.humor_style } });

    const toEmbed: { text: string; gm?: bigint; um?: bigint }[] = [];
    for (const gm of data.group_memories) {
      const content = redact(gm.content);
      const row = await prisma.groupMemory.create({ data: { groupId, type: gm.type, content } });
      toEmbed.push({ text: content, gm: row.id });
    }
    for (const um of data.user_memories) {
      if (!memberIds.has(um.user_id) || optOut.has(um.user_id)) continue;
      const content = redact(um.content);
      const row = await prisma.userMemory.create({
        data: { groupId, userId: BigInt(um.user_id), type: um.type, content, source: um.source, verified: false },
      });
      toEmbed.push({ text: content, um: row.id });
    }
    if (toEmbed.length) {
      try {
        const vecs = await embed(toEmbed.map((t) => t.text));
        await prisma.memoryEmbedding.createMany({
          data: toEmbed.map((t, i) => ({ groupId, groupMemoryId: t.gm ?? null, userMemoryId: t.um ?? null, vector: vecs[i] })),
        });
      } catch (e) {
        logger.warn({ e: (e as Error).message }, "embedding memories failed");
      }
    }
  }
  await prisma.message.updateMany({ where: { id: { in: msgs.map((m) => m.id) } }, data: { summarized: true } });
  await cleanupMemories(groupId);
  return msgs.length;
}

/** Remove near-duplicate memories and cap totals; prune old raw messages. */
export async function cleanupMemories(groupId: bigint) {
  const rows = await prisma.memoryEmbedding.findMany({ where: { groupId }, orderBy: { id: "asc" } });
  const kept: typeof rows = [];
  const drop: bigint[] = [];
  for (const r of rows) {
    if (kept.some((k) => cosine(k.vector, r.vector) > 0.95)) drop.push(r.id);
    else kept.push(r);
  }
  for (const id of drop) {
    const r = rows.find((x) => x.id === id)!;
    if (r.groupMemoryId) await prisma.groupMemory.deleteMany({ where: { id: r.groupMemoryId, groupId } });
    if (r.userMemoryId) await prisma.userMemory.deleteMany({ where: { id: r.userMemoryId, groupId } });
  }
  // cap: keep latest 400 group memories
  const extra = await prisma.groupMemory.findMany({ where: { groupId }, orderBy: { createdAt: "desc" }, skip: 400, select: { id: true } });
  if (extra.length) await prisma.groupMemory.deleteMany({ where: { id: { in: extra.map((e) => e.id) } } });
  // raw messages older than 60 days that are already summarised
  await prisma.message.deleteMany({
    where: { groupId, summarized: true, createdAt: { lt: new Date(Date.now() - 60 * 864e5) } },
  });
}
