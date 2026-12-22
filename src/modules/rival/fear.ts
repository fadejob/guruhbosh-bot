/** Whoever beats the bot again and again frightens it: for two or three days it will not come out against this person. */
import { prisma } from "../../lib/infra";
import { kvGet, kvSet } from "../../lib/kv";

export const ENOUGH = 3; // lost games until it is afraid
interface Fear {
  /** ms; afterwards the bot dares again */
  until: number;
  /** results up to this id are settled, only later ones count towards the next fear */
  from: string;
  /** it has already come back for this person */
  back?: boolean;
}
export type Fears = Record<string, Fear>;
const key = (groupId: bigint) => `rival:fears:${groupId}`;

export async function fears(groupId: bigint): Promise<Fears> {
  return JSON.parse((await kvGet(key(groupId))) ?? "{}") as Fears;
}
const save = (groupId: bigint, all: Fears) => kvSet(key(groupId), JSON.stringify(all));

export const afraidOf = (all: Fears, userId: bigint, now = Date.now()) => (all[userId.toString()]?.until ?? 0) > now;
/** The fear is over, but the bot has not yet asked for its revenge. */
export const daresAgain = (all: Fears, userId: bigint, now = Date.now()) => {
  const f = all[userId.toString()];
  return !!f && f.until <= now && !f.back;
};
export const isAfraid = async (groupId: bigint, userId: bigint) => afraidOf(await fears(groupId), userId);

/** A game was lost to this person. Returns how many it were when that frightens the bot, otherwise 0. */
export async function frighten(groupId: bigint, userId: bigint, until: Date): Promise<number> {
  const all = await fears(groupId);
  if (afraidOf(all, userId)) return 0;
  const lost = await prisma.gameResult.findMany({ where: { groupId, userId, rival: -1, id: { gt: BigInt(all[userId.toString()]?.from ?? 0) } }, orderBy: { id: "desc" }, select: { id: true } });
  if (lost.length < ENOUGH) return 0;
  await save(groupId, { ...all, [userId.toString()]: { until: until.getTime(), from: lost[0].id.toString() } });
  return lost.length;
}
export async function markBack(groupId: bigint, userId: bigint) {
  const all = await fears(groupId);
  const f = all[userId.toString()];
  if (f) await save(groupId, { ...all, [userId.toString()]: { ...f, back: true } });
}
