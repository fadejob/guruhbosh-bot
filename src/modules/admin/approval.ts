/**
 * The bot works only in groups the admin has allowed in the web panel, so nobody can run it in a group of their own.
 * Until then it answers nothing, posts nothing, remembers nothing and opens no games there; the group only shows up in the panel.
 */
import { prisma } from "../../lib/infra";

const seen = new Map<string, { ok: boolean; at: number }>();
const FRESH_MS = 20_000;

export async function groupApproved(groupId: bigint | string): Promise<boolean> {
  const key = String(groupId);
  const hit = seen.get(key);
  if (hit && Date.now() - hit.at < FRESH_MS) return hit.ok;
  const ok = !!(await prisma.group.findUnique({ where: { id: BigInt(groupId) }, select: { approved: true } }))?.approved;
  seen.set(key, { ok, at: Date.now() });
  return ok;
}

export async function setApproved(groupId: bigint, approved: boolean) {
  await prisma.group.update({ where: { id: groupId }, data: { approved } });
  seen.delete(String(groupId));
  if (!approved) await prisma.scheduledEvent.deleteMany({ where: { groupId, done: false } }); // nothing planned comes out later
}
