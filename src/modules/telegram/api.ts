/** Thin wrapper over the Telegram Bot API for outgoing messages. All bot output goes through here. */
import { Api, InputFile } from "grammy";
import { autoRetry } from "@grammyjs/auto-retry";
import { env } from "../../lib/env";
import { prisma, logger } from "../../lib/infra";
import { tame } from "../rival/rude";

let api: Api | null = null;
export function tg(): Api {
  if (!api) {
    api = new Api(env().TELEGRAM_BOT_TOKEN);
    api.config.use(autoRetry({ maxRetryAttempts: 3, maxDelaySeconds: 30 }));
  }
  return api;
}

let me: { id: number; username: string } | null = null;
export async function botInfo(): Promise<{ id: number; username: string }> {
  if (!me) {
    const r = await tg().getMe();
    me = { id: r.id, username: r.username ?? "" };
  }
  return me;
}

/** Bot messages carry no userId (the bot is not in `users`); `fromBot` marks them. */
async function recordBotMessage(groupId: bigint, tgMessageId: number, text: string, kind = "text", replyTo?: number) {
  await prisma.message
    .create({
      data: { groupId, tgMessageId, userId: null, kind, text: text.slice(0, 2000), fromBot: true, replyToTgId: replyTo ?? null },
    })
    .catch((e) => logger.warn({ e: (e as Error).message }, "bot message not recorded"));
  await prisma.group.update({ where: { id: groupId }, data: { lastBotMessageAt: new Date() } }).catch(() => undefined);
}

/** Send HTML text to a group and persist it (as bot message — never re-fed as a trigger). */
export async function sendHtml(
  groupId: bigint,
  html: string,
  opts: { replyTo?: number; plainForLog?: string; keyboard?: ({ text: string; data: string } | { text: string; url: string })[][] } = {},
) {
  try {
    if (groupId < 0n) html = await tame(groupId, html); // rough words only where the panel allows them
    const m = await tg().sendMessage(groupId.toString(), html, {
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      ...(opts.replyTo ? { reply_parameters: { message_id: opts.replyTo, allow_sending_without_reply: true } } : {}),
      ...(opts.keyboard
        ? { reply_markup: { inline_keyboard: opts.keyboard.map((row) => row.map((b) => ("url" in b ? b : { text: b.text, callback_data: b.data }))) } }
        : {}),
    });
    await recordBotMessage(groupId, m.message_id, opts.plainForLog ?? html.replace(/<[^>]+>/g, ""), "text", opts.replyTo);
    return m;
  } catch (e) {
    logger.error({ e: (e as Error).message, groupId: groupId.toString() }, "sendHtml failed");
    throw e;
  }
}

/** A poll everybody can see the votes of. */
export async function sendPoll(groupId: bigint, question: string, options: string[], other: Parameters<Api["sendPoll"]>[3] = {}) {
  const m = await tg().sendPoll(groupId.toString(), question, options.map((text) => ({ text })), { is_anonymous: false, ...other });
  await recordBotMessage(groupId, m.message_id, `[so'rovnoma] ${question}`, "poll");
  return m;
}
export const closePoll = (groupId: bigint, msg: number) => tg().stopPoll(groupId.toString(), msg);

export async function sendPhoto(groupId: bigint, photo: Buffer, captionHtml: string, replyTo?: number) {
  const m = await tg().sendPhoto(groupId.toString(), new InputFile(photo, "meme.jpg"), {
    caption: captionHtml,
    parse_mode: "HTML",
    ...(replyTo ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {}),
  });
  await recordBotMessage(groupId, m.message_id, `[meme] ${captionHtml.replace(/<[^>]+>/g, "")}`, "photo", replyTo);
  return m;
}

/** Send a public channel post's video by its link; Telegram fetches it itself, the bot needs no access to the channel. */
export async function sendChannelVideo(groupId: bigint, postUrl: string, captionHtml: string, plainForLog: string, replyTo?: number) {
  const m = await tg().sendVideo(groupId.toString(), postUrl, {
    caption: captionHtml,
    parse_mode: "HTML",
    ...(replyTo ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {}),
  });
  await recordBotMessage(groupId, m.message_id, `[video] ${plainForLog}`, "video", replyTo);
  return m;
}

export async function typing(groupId: bigint, action: "typing" | "upload_photo" | "upload_video" = "typing") {
  await tg().sendChatAction(groupId.toString(), action).catch(() => undefined);
}

export async function isGroupAdmin(groupId: bigint, userId: number | bigint): Promise<boolean> {
  try {
    const m = await tg().getChatMember(groupId.toString(), Number(userId));
    return m.status === "administrator" || m.status === "creator";
  } catch {
    return false;
  }
}

export async function downloadFile(fileId: string): Promise<Buffer> {
  const f = await tg().getFile(fileId);
  const res = await fetch(`https://api.telegram.org/file/bot${env().TELEGRAM_BOT_TOKEN}/${f.file_path}`);
  if (!res.ok) throw new Error(`telegram file download ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}
