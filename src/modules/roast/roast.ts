/** Roast engine: single-target roasts with consent rules. Battles live in games (roast_battle). */
import { prisma } from "../../lib/infra";
import { getSettings } from "../admin/settings";
import { comicLine } from "../comedian/engine";
import { jokeSamples, tellJoke } from "../comedian/jokes";
import { sendHtml } from "../telegram/api";
import { rateLimit } from "../moderation/moderation";

export const ROAST_RULES = `Roast qoidalari: faqat do'stona kinoya; odamning guruhdagi gaplari, odatlari, ochiq aytgan qiziqishlari ustidan kul.
Tashqi ko'rinish, millat, din, jins, sog'liq, oila, pul, shaxsiy sirlar — TAQIQ. Haqorat va so'kinish yo'q.`;

export type RoastCheck = { ok: true } | { ok: false; reason: string };

/** Pure consent rule (unit-tested). */
export function canRoast(opts: { enabled: boolean; targetOptOut: boolean; isSelf: boolean; targetIsBot: boolean }): RoastCheck {
  if (!opts.enabled) return { ok: false, reason: "Roast bu guruhda o'chirilgan." };
  if (opts.targetIsBot) return { ok: false, reason: "Botlarni roast qilmayman, ular baribir tushunmaydi 🤖" };
  if (opts.targetOptOut && !opts.isSelf) return { ok: false, reason: "Bu odam roastdan voz kechgan, unga tegmayman 🙏" };
  return { ok: true };
}

export async function roastUser(groupId: bigint, targetId: bigint, requestedBy: bigint, replyTo?: number) {
  const [settings, target] = await Promise.all([getSettings(groupId), prisma.user.findUnique({ where: { id: targetId } })]);
  if (!target) {
    await sendHtml(groupId, "Bu odamni tanimayman. Avval guruhda biror narsa yozsin 🤷", { replyTo });
    return;
  }
  const check = canRoast({
    enabled: settings.roastEnabled,
    targetOptOut: target.roastOptOut,
    isSelf: targetId === requestedBy,
    targetIsBot: target.isBot,
  });
  if (!check.ok) {
    await sendHtml(groupId, check.reason, { replyTo });
    return;
  }
  if (!(await rateLimit(`roast:${groupId}:${targetId}`, settings.roastsPerHour, 3600))) {
    await sendHtml(groupId, "bu odam bir soatda yetarlicha kuydi, biroz dam olsin 🧯", { replyTo });
    return;
  }
  const self = targetId === requestedBy;
  // hand-written jokes always make sense, so most roasts come from them; the rest use the person's own words
  const ready = () => tellJoke(groupId, { heroId: targetId, replyTo });
  const ok = (Math.random() < 0.65 && (await ready())) || (await comicLine(
    groupId,
    "roast",
    `${self ? "Foydalanuvchi o'zini roast qilishni so'radi (rozilik bor)." : `{{u:${requestedBy}}} so'rovi bilan`} {{u:${targetId}}} ni roast qil. ${ROAST_RULES}
Uning guruhdagi gaplari va xotiradagi faktlardan foydalan, bittasini tanla. 1-2 qisqa gap. U haqida hech narsa bilmasang, fakt to'qima: jimligidan yoki oxirgi gapidan hazil chiqar.
Hazilni shunday latifalardek qur: oddiy boshlanish, kutilmagan, lekin mantiqli yakun (gapini ko'chirma):
${jokeSamples(2)}`,
    { replyTo, maxTokens: 400 },
  ).catch(() => false)) || (await ready());
  if (ok) await prisma.usageLog.create({ data: { groupId, userId: requestedBy, action: "roast", detail: { target: targetId.toString() } } });
  return ok;
}
