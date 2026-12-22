/** Memory management of the web panel. Every query names the group, so one group's memories never touch another's. */
import { prisma } from "../../lib/infra";
import { embed } from "../ai/mistral";
import { redact } from "../moderation/moderation";

export const GROUP_TYPES = { inside_joke: "Ichki hazil", fact: "Fakt", event: "Voqea", topic: "Mavzu", style: "Uslub" } as const;
export const USER_TYPES = { stated_fact: "Fakt", interest: "Qiziqish", habit: "Odat", relation: "Munosabat", trait_guess: "Taxmin" } as const;
export type Scope = "group" | "user";
export const SCOPES = ["group", "user", "talk"] as const;
export const MAX_TEXT = 300;

/** Text as it may be stored; null = nothing usable. */
export function cleanText(raw: unknown): string | null {
  const text = redact(String(raw ?? "").replace(/\s+/g, " ").trim()).slice(0, MAX_TEXT);
  return text.length >= 3 ? text : null;
}

export async function memoriesOf(groupId: bigint) {
  const [group, people, talks, messages, imported] = await Promise.all([
    prisma.groupMemory.findMany({ where: { groupId }, orderBy: { createdAt: "desc" }, take: 400 }),
    prisma.userMemory.findMany({ where: { groupId }, orderBy: { createdAt: "desc" }, take: 400, include: { user: { select: { firstName: true } } } }),
    prisma.conversation.findMany({ where: { groupId }, orderBy: { createdAt: "desc" }, take: 10 }),
    prisma.message.count({ where: { groupId } }),
    prisma.importedMessage.count({ where: { groupId } }),
  ]);
  return { group, people, talks, messages: messages + imported };
}

/** The bot finds memories by their vector, so it is written together with the text. */
async function index(groupId: bigint, scope: Scope, id: bigint, text: string) {
  const [vector] = await embed([text]);
  const link = scope === "group" ? { groupMemoryId: id } : { userMemoryId: id };
  await prisma.memoryEmbedding.upsert({ where: scope === "group" ? { groupMemoryId: id } : { userMemoryId: id }, create: { groupId, ...link, vector }, update: { vector } });
}

export async function addMemory(groupId: bigint, type: string, content: string, userId?: bigint): Promise<boolean> {
  if (userId) {
    if (!(type in USER_TYPES) || !(await prisma.groupMember.findUnique({ where: { groupId_userId: { groupId, userId } } }))) return false;
    const row = await prisma.userMemory.create({ data: { groupId, userId, type, content, source: "stated", verified: true } });
    await index(groupId, "user", row.id, content);
  } else {
    if (!(type in GROUP_TYPES)) return false;
    const row = await prisma.groupMemory.create({ data: { groupId, type, content, verified: true } });
    await index(groupId, "group", row.id, content);
  }
  return true;
}

export async function editMemory(groupId: bigint, scope: Scope, id: bigint, content: string): Promise<boolean> {
  const where = { id, groupId };
  const done = scope === "group" ? await prisma.groupMemory.updateMany({ where, data: { content, verified: true } }) : await prisma.userMemory.updateMany({ where, data: { content, source: "stated", verified: true } });
  if (done.count) await index(groupId, scope, id, content);
  return done.count > 0;
}

export async function deleteMemory(groupId: bigint, scope: (typeof SCOPES)[number], id: bigint) {
  const where = { id, groupId };
  if (scope === "talk") return prisma.conversation.deleteMany({ where });
  return scope === "group" ? prisma.groupMemory.deleteMany({ where }) : prisma.userMemory.deleteMany({ where });
}

export const setLearning = (groupId: bigint, memoryEnabled: boolean) => prisma.groupSettings.upsert({ where: { groupId }, create: { groupId, memoryEnabled }, update: { memoryEnabled } });

/** Forget what was learned: memories, people's facts, summaries and the learned style. */
export const clearMemories = (groupId: bigint) =>
  prisma.$transaction([
    prisma.groupMemory.deleteMany({ where: { groupId } }),
    prisma.userMemory.deleteMany({ where: { groupId } }),
    prisma.conversation.deleteMany({ where: { groupId } }),
    prisma.group.update({ where: { id: groupId }, data: { humorStyle: null } }),
    prisma.message.updateMany({ where: { groupId, summarized: false }, data: { summarized: true } }), // or it would all be learned again from old messages
  ]);

/** Forget the chat itself: stored messages and imported history. Points and games stay. */
export const clearMessages = (groupId: bigint) =>
  prisma.$transaction([
    prisma.message.deleteMany({ where: { groupId } }),
    prisma.importedMessage.deleteMany({ where: { groupId } }),
    prisma.memberAlias.deleteMany({ where: { groupId } }),
  ]);
