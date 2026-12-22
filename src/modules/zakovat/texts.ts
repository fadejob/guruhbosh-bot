/**
 * Zakovat's daily text: one from the dataset that this group has never been sent. The post row is the mark (unique per group and
 * text), so a text never comes twice; the week's posts (gameId still null) are what Sunday's questions are made from.
 */
import { prisma } from "../../lib/infra";
import { escapeHtml } from "../mentions/mentions";
import { sendHtml } from "../telegram/api";

export interface TextLike {
  direction: string;
  title: string;
  body: string;
  lesson: string | null;
}

export function zakovatTextHtml(t: TextLike): string {
  const lesson = t.lesson ? `\n\n💡 <i>${escapeHtml(t.lesson)}</i>` : "";
  return `📜 <b>Zakovat uchun matn</b> · ${escapeHtml(t.direction)}\n\n<b>${escapeHtml(t.title)}</b>\n\n${escapeHtml(t.body)}${lesson}\n\n<i>Yakshanba kuni Zakovatda shu matnlardan savol tushadi. Yaxshilab o'qib qo'yinglar 😏</i>`;
}

/** Pick the next text (pure): not sent yet, preferably from another direction than the last one. */
export function pickText<T extends { id: bigint; direction: string }>(free: T[], lastDirection: string | null, rand: () => number = Math.random): T | null {
  if (!free.length) return null;
  const other = free.filter((t) => t.direction !== lastDirection);
  const pool = other.length ? other : free;
  return pool[Math.floor(rand() * pool.length)];
}

/** Post one text. False when every text has been sent to this group already. */
export async function postZakovatText(groupId: bigint): Promise<boolean> {
  const last = await prisma.zakovatPost.findFirst({ where: { groupId }, orderBy: { sentAt: "desc" }, select: { text: { select: { direction: true } } } });
  const free = await prisma.zakovatText.findMany({ where: { posts: { none: { groupId } } }, select: { id: true, direction: true } });
  const pick = pickText(free, last?.text.direction ?? null);
  if (!pick) return false;
  const text = await prisma.zakovatText.findUniqueOrThrow({ where: { id: pick.id } });
  const post = await prisma.zakovatPost.create({ data: { groupId, textId: text.id } }); // the mark goes first: two runs cannot send the same text
  try {
    const m = await sendHtml(groupId, zakovatTextHtml(text), { plainForLog: `[zakovat matni] ${text.title}` });
    await prisma.zakovatPost.update({ where: { id: post.id }, data: { tgMessageId: m.message_id } });
    return true;
  } catch (e) {
    await prisma.zakovatPost.delete({ where: { id: post.id } }); // nobody saw it: it may come another day
    throw e;
  }
}
