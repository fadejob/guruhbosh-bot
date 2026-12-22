/** Learning from the group: emoji reactions and laughing/bored replies score the bot's own messages and videos. */
import type { ReactionType } from "grammy/types";
import { prisma } from "../../lib/infra";
import { fold } from "../../lib/uzbek";
import { isComplaint } from "./emotion";

const EMOJI: Record<string, number> = {
  "😁": 2, "🤣": 2, "😂": 2, "🔥": 2, "❤": 2, "🏆": 2, "💯": 2, "👍": 1, "👏": 1, "🎉": 1, "🤩": 1, "😍": 1, "🥰": 1, "😎": 1, "⚡": 1, "🤯": 1, "😱": 1,
  "👎": -2, "💩": -2, "🤮": -2, "😡": -1, "🥱": -2, "😴": -2, "🖕": -2,
};

export const reactionScore = (rs: ReactionType[]) => rs.reduce((s, r) => s + (r.type === "emoji" ? (EMOJI[r.emoji.replace("\uFE0F", "")] ?? 0) : 0), 0);

export function textFeedback(text: string): number {
  if (/[😂🤣😹]/u.test(text) || /\b((xa){2,}|(ax){2,}|qotib|ichim uzil|dod kul|kuldir)\w*/.test(fold(text))) return 2;
  if (/\b(zerikarli|eski video|kulgili emas|bemaza|qiziqmas|qiziq emas|kormaganman deb)\w*/.test(fold(text)) || isComplaint(text)) return -2;
  return 0;
}

export async function addFeedback(groupId: bigint, tgMessageId: number, delta: number) {
  if (!delta) return;
  await Promise.all([
    prisma.message.updateMany({ where: { groupId, tgMessageId, fromBot: true }, data: { reaction: { increment: delta } } }),
    prisma.sentVideo.updateMany({ where: { groupId, tgMessageId }, data: { score: { increment: delta } } }),
  ]);
}
