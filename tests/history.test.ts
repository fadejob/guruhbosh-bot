import { describe, it, expect } from "vitest";
import type { Message } from "grammy/types";
import { parseExportHtml, chatTitle, parseExportDate } from "../src/modules/history/exportParser";
import { voiceClipSource } from "../src/modules/telegram/ingest";

const html = `<div class="page_header"><div class="content"><div class="text bold">
Do&apos;stlar🫂
</div></div></div>
<div class="history">
<div class="message service" id="message-1"><div class="body details">20 July 2025</div></div>
<div class="message default clearfix" id="message10"><div class="body">
<div class="pull_right date details" title="20.07.2025 12:16:40 GMT+05:00">12:16</div>
<div class="from_name">Ilyos Oshna </div>
<div class="text">Salom &amp; xush<br>kelibsiz</div></div></div>
<div class="message default clearfix joined" id="message11"><div class="body">
<div class="pull_right date details" title="20.07.2025 12:17:00 GMT+05:00">12:17</div>
<div class="reply_to details">In reply to <a href="#go_to_message10" onclick="return GoToMessage(10)">this message</a></div>
<div class="media_wrap clearfix"><a class="media clearfix pull_left block_link media_voice_message" href="voice_messages/audio_1.ogg">
<div class="body"><div class="title bold">Voice message</div><div class="status details">00:05</div></div></a></div></div></div>
<div class="message default clearfix" id="message12"><div class="body">
<div class="pull_right date details" title="21.07.2025 09:00:00 GMT+05:00">09:00</div>
<div class="from_name">Ali <span class="details"> via @ovozqanibot</span></div>
<div class="media_wrap clearfix"><a class="photo_wrap clearfix pull_left" href="photos/p.jpg"><img class="photo"/></a></div></div></div>
</div>`;

describe("telegram export parser", () => {
  it("reads title, senders, joined messages, replies, media, via-bot", () => {
    expect(chatTitle(html)).toBe("Do'stlar🫂");
    const m = parseExportHtml(html);
    expect(m).toHaveLength(3);
    expect(m[0]).toMatchObject({ sourceId: "10", fromName: "Ilyos Oshna", kind: "text", text: "Salom & xush\nkelibsiz" });
    expect(m[1]).toMatchObject({ fromName: "Ilyos Oshna", kind: "voice", replyToSourceId: "10", mediaHref: "voice_messages/audio_1.ogg" });
    expect(m[2]).toMatchObject({ fromName: "Ali", kind: "photo", viaBot: "ovozqanibot" });
    expect(new Set(m.map((x) => x.hash)).size).toBe(3);
  });
  it("parses timezone dates", () => {
    expect(parseExportDate("20.07.2025 12:16:40 GMT+05:00")?.toISOString()).toBe("2025-07-20T07:16:40.000Z");
  });
});

describe("voice clip detection", () => {
  const base = { message_id: 1, date: 0, chat: { id: -1, type: "supergroup", title: "t" }, voice: { file_id: "f", file_unique_id: "u", duration: 2 } };
  it("detects inline clips via @ovozqanibot", () => {
    const m = { ...base, from: { id: 5, is_bot: false, first_name: "A" }, via_bot: { id: 9, is_bot: true, first_name: "OvozBot", username: "ovozqanibot" } } as unknown as Message;
    expect(voiceClipSource(m, 1)).toBe("ovozqanibot");
  });
  it("ignores normal voice messages and our own bot", () => {
    expect(voiceClipSource({ ...base, from: { id: 5, is_bot: false, first_name: "A" } } as unknown as Message, 1)).toBeNull();
    expect(voiceClipSource({ ...base, from: { id: 1, is_bot: true, first_name: "me", username: "ovozqanibot" } } as unknown as Message, 1)).toBeNull();
  });
});
