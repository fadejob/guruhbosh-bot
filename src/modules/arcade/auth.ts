/** Web app sign-in: Telegram's signed initData once, then our own short token on every request. */
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "../../lib/env";
import { prisma } from "../../lib/infra";
import { tg } from "../telegram/api";
import { upsertUser } from "../telegram/ingest";

export interface Me {
  uid: string;
  gid: string;
  name: string;
}
export class PlayError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

const DAY = 86_400;
const hmac = (key: string | Buffer, data: string) => createHmac("sha256", key).update(data).digest();
const same = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);

export interface InitUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
}

/** Check Telegram's signature (https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app). */
export function verifyInitData(raw: string, botToken: string, now = Date.now()): { user: InitUser; start: string } | null {
  const p = new URLSearchParams(raw);
  const hash = p.get("hash") ?? "";
  p.delete("hash");
  const check = [...p].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  if (!same(hmac(hmac("WebAppData", botToken), check), Buffer.from(hash, "hex"))) return null;
  const age = now / 1000 - Number(p.get("auth_date"));
  if (!(age < DAY)) return null;
  try {
    const user = JSON.parse(p.get("user") ?? "") as InitUser;
    return Number.isSafeInteger(user.id) ? { user, start: p.get("start_param") ?? "" } : null;
  } catch {
    return null;
  }
}

const tokenKey = () => hmac(env().TELEGRAM_BOT_TOKEN, "guruhbosh-play");

export function signToken(me: Me, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify([me.uid, me.gid, me.name, Math.floor(now / 1000) + DAY])).toString("base64url");
  return `${body}.${hmac(tokenKey(), body).toString("base64url")}`;
}

export function readToken(token: string, now = Date.now()): Me | null {
  const [body, sig] = token.split(".");
  if (!body || !sig || !same(hmac(tokenKey(), body), Buffer.from(sig, "base64url"))) return null;
  const [uid, gid, name, exp] = JSON.parse(Buffer.from(body, "base64url").toString()) as [string, string, string, number];
  return exp * 1000 > now ? { uid, gid, name } : null;
}

/** Only people of a group may see its games. */
async function isMember(gid: bigint, user: InitUser): Promise<boolean> {
  const uid = BigInt(user.id);
  const group = await prisma.group.findUnique({ where: { id: gid }, select: { isActive: true } });
  if (!group?.isActive) return false; // the bot has left it
  const row = await prisma.groupMember.findUnique({ where: { groupId_userId: { groupId: gid, userId: uid } } });
  if (row && row.status !== "left") return true;
  const m = await tg().getChatMember(gid.toString(), user.id).catch(() => null);
  if (!m || m.status === "left" || m.status === "kicked" || (m.status === "restricted" && !m.is_member)) return false;
  await upsertUser({ ...user, is_bot: false });
  await prisma.groupMember.upsert({ where: { groupId_userId: { groupId: gid, userId: uid } }, create: { groupId: gid, userId: uid }, update: { status: "member" } });
  return true;
}

export const startGroup = (gid: bigint | string) => `g${String(gid).replace("-", "")}`;

export async function openSession(initData: string, wanted?: string) {
  const ok = verifyInitData(initData, env().TELEGRAM_BOT_TOKEN);
  if (!ok) throw new PlayError("Telegram orqali qaytadan oching", 401);
  const { user, start } = ok;
  const groups = await prisma.group.findMany({
    where: { isActive: true, approved: true, members: { some: { userId: BigInt(user.id), status: { not: "left" } } } },
    select: { id: true, title: true },
    orderBy: { lastMessageAt: { sort: "desc", nulls: "last" } },
  });
  let room = /^r_[\w-]{6,20}$/.test(start) ? start.slice(2) : null;
  let gid: bigint | null = wanted && /^-?\d+$/.test(wanted) ? BigInt(wanted) : null;
  if (gid) room = null;
  else if (room) gid = (await prisma.gameRoom.findUnique({ where: { id: room }, select: { groupId: true } }))?.groupId ?? null;
  else if (/^[gz]\d+$/.test(start)) gid = -BigInt(start.slice(1)); // z = straight to the group's Zakovat
  const listed = groups.some((g) => g.id === gid);
  if (gid && !listed && !(await prisma.group.findUnique({ where: { id: gid }, select: { approved: true } }))?.approved) throw new PlayError("Bu guruhda bot hali ishga tushirilmagan", 403);
  if (gid && !listed && !(await isMember(gid, user))) throw new PlayError("Bu guruh a'zolari uchun", 403);
  gid ??= groups[0]?.id ?? null;
  if (!gid) throw new PlayError("Avval botni guruhingizga qo'shing", 403);
  const name = user.first_name.slice(0, 24);
  const list = listed || groups.some((g) => g.id === gid) ? groups : [...groups, await prisma.group.findUniqueOrThrow({ where: { id: gid }, select: { id: true, title: true } })];
  return {
    token: signToken({ uid: String(user.id), gid: gid.toString(), name }),
    me: { id: String(user.id), name },
    gid: gid.toString(),
    groups: list.map((g) => ({ id: g.id.toString(), title: g.title })),
    room,
    toZakovat: start.startsWith("z") && !wanted,
  };
}
