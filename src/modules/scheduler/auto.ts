/** Spontaneous messages: the bot speaks on its own, about people, the current talk, or with a clip/meme. */
import { prisma, logger } from "../../lib/infra";
import { kvGet, kvSet } from "../../lib/kv";
import { enqueueAi } from "../../queue/queues";
import { getSettings } from "../admin/settings";
import { IDEA_ALONE } from "../ai/persona";
import { comicLine } from "../comedian/engine";
import { getMembers } from "../context/memory";
import { sendVideoFor, videosToday } from "../videos/videos";
import { ROAST_RULES } from "../roast/roast";

export const MAX_AUTO_VIDEOS = 3;
export type AutoKind = "join" | "roast" | "call" | "question" | "opinion" | "motivation" | "video" | "meme";

/** Weighted choice (pure, unit-tested). A live conversation is usually joined; otherwise the bot starts something. */
export function pickAutoKind(o: { live: boolean; videoLeft: boolean; memes: boolean; roast: boolean; last?: string | null }, rand: () => number = Math.random): AutoKind {
  const weights: [AutoKind, number][] = [
    ["join", o.live ? 8 : 0],
    ["roast", o.roast ? 3 : 0],
    ["call", 3],
    ["question", 2],
    ["opinion", 2],
    ["motivation", 1],
    ["video", o.videoLeft ? 3 : 0],
    ["meme", o.memes ? 0.7 : 0],
  ];
  const usable = weights.filter(([k, w]) => w > 0 && (k !== o.last || k === "join"));
  let r = rand() * usable.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of usable) if ((r -= w) < 0) return k;
  return usable[usable.length - 1][0];
}

const TASKS: Record<Exclude<AutoKind, "video" | "meme">, (who: string) => string> = {
  join: () => "Guruhda hozir gap ketyapti. Suhbatga o'zing qo'shil: oxirgi gaplarga aynan mos fikr bildir, kimningdir gapidan ilmoq topib teg yoki yonini ol.",
  roast: (who) => `${who} ni o'zing boshlab do'stona roast qil. ${ROAST_RULES}`,
  call: (who) => `${who} ni belgilab gapga tort: undan faqat bitta oddiy, javob bergisi keladigan savol so'ra (bugungi kuni, ovqat, futbol, kino kabi). Savoldan boshqa gap qo'shma. U haqida hech narsa bilmasang, bilgandek yozma.`,
  question: () => "Guruhga hamma tortishadigan bitta qiziq yoki kulgili savol tashla (hayotiy, kundalik mavzuda). Savol o'zi to'liq tushunarli bo'lsin.",
  opinion: () => "Hammaga tanish bitta narsa haqida (nimaligini gapda aniq ayt) o'zingning o'jar, kulgili fikringni ayt, guruh bahslashgisi kelsin.",
  motivation: () => "Guruhga kinoyali, lekin chindan ruhlantiradigan qisqa motivatsiya ber. Kitobiy iqtibos emas, o'z gaping bo'lsin.",
};

export async function autoMessage(groupId: bigint): Promise<string | null> {
  const settings = await getSettings(groupId);
  if (!settings.autoJokes || settings.activityLevel === 0) return null;
  const [members, group, last, lastTarget, sentVideos, quiet] = await Promise.all([
    getMembers(groupId),
    prisma.group.findUnique({ where: { id: groupId }, select: { lastMessageAt: true } }),
    kvGet(`auto:kind:${groupId}`),
    kvGet(`auto:target:${groupId}`),
    videosToday(groupId),
    prisma.user.findMany({ where: { roastOptOut: true, memberships: { some: { groupId } } }, select: { id: true } }),
  ]);
  const optOut = new Set(quiet.map((u) => u.id));
  const people = members.filter((m) => !optOut.has(m.id));
  const pool = people.length > 1 ? people.filter((m) => m.id.toString() !== lastTarget) : people;
  const target = pool[Math.floor(Math.random() * pool.length)];
  // teasing needs something the person really said; without it the model starts inventing
  const said = target ? await prisma.message.count({ where: { groupId, userId: target.id, fromBot: false, kind: "text" } }) : 0;
  const live = !!group?.lastMessageAt && Date.now() - group.lastMessageAt.getTime() < 20 * 60_000;

  let kind = pickAutoKind({ live, videoLeft: sentVideos < MAX_AUTO_VIDEOS, memes: settings.memesEnabled && live, roast: settings.roastEnabled && said >= 5, last });
  if (kind === "call" && !target) kind = "question";
  if (kind === "video" && !(await sendVideoFor(groupId, null))) kind = live ? "join" : "question"; // nothing suitable → say something instead
  if (kind === "meme") await enqueueAi({ type: "meme", groupId: groupId.toString(), idea: "Guruhdagi oxirgi suhbatdan eng kulgili vaziyat" });
  else if (kind !== "video") {
    const ok = await comicLine(groupId, `auto_${kind}`, `Hech kim seni chaqirmadi, o'zing yozyapsan. ${TASKS[kind](target ? `{{u:${target.id}}}` : "")}\n1-2 qisqa gap. Oxirgi gaplaringdagi odam va mavzuni takrorlama.`, { maxTokens: 300, idea: kind === "question" || kind === "opinion" || kind === "motivation" ? IDEA_ALONE : undefined });
    if (!ok) return null;
    if (target && (kind === "roast" || kind === "call")) await kvSet(`auto:target:${groupId}`, target.id.toString(), 86400);
  }
  await kvSet(`auto:kind:${groupId}`, kind, 86400);
  logger.info({ groupId: groupId.toString(), kind }, "auto message");
  return kind;
}
