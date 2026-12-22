/** What the web panel can do with a whole group: leave it, and later forget it. */
import { prisma, logger } from "../../lib/infra";
import { tg } from "../telegram/api";

const ALREADY_OUT = /not a member|chat not found|was kicked|group chat was (deleted|upgraded)|PEER_ID_INVALID/i;

/** The bot walks out of the group. Its memories stay until they are deleted separately. */
export async function leaveGroup(groupId: bigint) {
  await tg().leaveChat(groupId.toString()).catch((e: Error) => {
    if (!ALREADY_OUT.test(e.message)) throw e;
  });
  await prisma.$transaction([
    prisma.group.update({ where: { id: groupId }, data: { isActive: false } }),
    prisma.scheduledEvent.deleteMany({ where: { groupId, done: false } }),
    prisma.gameRoom.updateMany({ where: { groupId, status: { not: "closed" } }, data: { status: "closed", version: { increment: 1 } } }),
  ]);
  logger.info({ groupId: groupId.toString() }, "left the group from the panel");
}

/** Everything about a group the bot is no longer in. */
export async function forgetGroup(groupId: bigint): Promise<boolean> {
  const g = await prisma.group.findUnique({ where: { id: groupId }, select: { isActive: true } });
  if (!g || g.isActive) return false;
  const where = { groupId };
  await prisma.$transaction([
    prisma.importedMessage.deleteMany({ where }),
    prisma.memberAlias.deleteMany({ where }),
    prisma.voiceClip.deleteMany({ where }),
    prisma.userScore.deleteMany({ where }),
    prisma.xpEvent.deleteMany({ where }),
    prisma.usageLog.deleteMany({ where }),
    prisma.group.delete({ where: { id: groupId } }), // the other tables go with it
  ]);
  return true;
}
