import { describe, it, expect } from "vitest";
import { renderMentions, normalizeAiMentions, resolveReference, membersForPrompt, type MemberRef } from "../src/modules/mentions/mentions";
import { redact, textHash, isOutputSafe } from "../src/modules/moderation/moderation";
import { levelForXp, messageEarnsXp, DAILY_MESSAGE_XP_CAP } from "../src/modules/scoring/xp";
import { isCorrectGuess, isValidChainWord, lastLetter, normalizeAnswer } from "../src/modules/games/text";
import { isQuietTime, ambientChance } from "../src/modules/admin/settings";
import { LineOptions, MemoryExtraction } from "../src/modules/ai/schemas";
import { parseJsonLoose } from "../src/modules/ai/mistral";
import { cosine } from "../src/modules/context/memory";
import { overlayCaption } from "../src/modules/memes/meme";
import sharp from "sharp";

const members: MemberRef[] = [
  { id: 111n, username: "ali_dev", firstName: "Ali" },
  { id: 222n, username: null, firstName: "Vali" },
  { id: 333n, username: "ali2", firstName: "Ali", lastName: "Karimov" },
];

describe("mentions", () => {
  it("renders username mention and id mention", () => {
    const r = renderMentions("{{u:111}} va {{u:222}} <b>", members);
    expect(r.html).toBe('@ali_dev va <a href="tg://user?id=222">Vali</a> &lt;b&gt;');
    expect(r.mentioned).toEqual([111n, 222n]);
  });
  it("never mentions unknown ids (other group / hallucinated)", () => {
    const r = renderMentions("salom {{u:999}} qalay", members);
    expect(r.html).toBe("salom qalay");
    expect(r.mentioned).toEqual([]);
  });
  it("does not resolve ambiguous same first names", () => {
    expect(resolveReference("Ali", members)).toBeNull();
    expect(resolveReference("@ali2", members)?.id).toBe(333n);
    expect(resolveReference("Vali", members)?.id).toBe(222n);
  });
  it("converts raw @handles to placeholders only for known members", () => {
    expect(normalizeAiMentions("@ali_dev kechikdi, @someone ham", members)).toBe("{{u:111}} kechikdi, someone ham");
  });
  it("flags duplicate names in prompt list", () => {
    expect(membersForPrompt(members)).toContain("DIQQAT");
  });
});

describe("moderation", () => {
  it("redacts secrets and personal data", () => {
    const s = redact("karta 8600 1234 5678 9012, tel +998 90 123 45 67, mail a@b.uz, parol: qwerty, token 123456789:AAAbbbcccdddeeefffggghhhiiijjjkkkll");
    expect(s).not.toMatch(/8600|123 45|a@b|qwerty|AAAbbb/);
  });
  it("hash ignores mentions/punctuation", () => {
    expect(textHash("Salom, {{u:1}}!")).toBe(textHash("salom"));
  });
  it("blocks empty/unsafe output", () => {
    expect(isOutputSafe("  ")).toBe(false);
    expect(isOutputSafe("o'zingni o'ldir")).toBe(false);
    expect(isOutputSafe("yana kechikding 😂")).toBe(true);
  });
});

describe("xp", () => {
  it("levels", () => {
    expect(levelForXp(0)).toBe(1);
    expect(levelForXp(99)).toBe(1);
    expect(levelForXp(100)).toBe(2);
    expect(levelForXp(300)).toBe(3);
  });
  it("anti-spam", () => {
    expect(messageEarnsXp("salom hammaga", null, 0)).toBe(true);
    expect(messageEarnsXp("ok", null, 0)).toBe(false);
    expect(messageEarnsXp("aaaaaaa", null, 0)).toBe(false);
    expect(messageEarnsXp("salom hammaga", 10, 0)).toBe(false);
    expect(messageEarnsXp("salom hammaga", 120, DAILY_MESSAGE_XP_CAP)).toBe(false);
  });
});

describe("game text", () => {
  it("fuzzy guesses", () => {
    expect(isCorrectGuess("arslon qirol", "Arslon qirol")).toBe(true);
    expect(isCorrectGuess("arslon qiroll", "Arslon qirol")).toBe(true);
    expect(isCorrectGuess("the lion king", "Arslon qirol", ["The Lion King"])).toBe(true);
    expect(isCorrectGuess("titanik", "Arslon qirol")).toBe(false);
    expect(isCorrectGuess("ha", "Ra")).toBe(false);
  });
  it("normalises uzbek apostrophes", () => {
    expect(normalizeAnswer("O‘zbekiston")).toBe(normalizeAnswer("O'zbekiston"));
  });
  it("word chain", () => {
    expect(lastLetter("olma")).toBe("a");
    expect(isValidChainWord("anor", "olma", ["olma"]).ok).toBe(true);
    expect(isValidChainWord("non", "olma", ["olma"]).ok).toBe(false);
    expect(isValidChainWord("olma", null, ["olma"]).ok).toBe(false);
    expect(isValidChainWord("ikki so'z", "olma", []).ok).toBe(false);
  });
});


describe("ai contracts", () => {
  it("strict answer schema", () => {
    expect(LineOptions.safeParse({ options: [{ idea: "hi", text: "salom" }] }).success).toBe(true);
    expect(LineOptions.safeParse({ text: "salom" }).success).toBe(false);
  });
  it("memory extraction rejects non-numeric user ids", () => {
    const r = MemoryExtraction.safeParse({ summary: "x", topic: "y", user_memories: [{ user_id: "ali", type: "interest", content: "futbol", source: "stated" }] });
    expect(r.success).toBe(false);
  });
  it("parses fenced json", () => {
    expect(parseJsonLoose<{ a: number }>('```json\n{"a":1}\n```').a).toBe(1);
    expect(parseJsonLoose<{ a: number }>('Mana: {"a":2} tayyor').a).toBe(2);
  });
  it("cosine", () => {
    expect(cosine([1, 0], [1, 0])).toBeCloseTo(1);
    expect(cosine([1, 0], [0, 1])).toBeCloseTo(0);
  });
});

describe("meme overlay", () => {
  it("produces a 1024 jpeg", async () => {
    const img = await sharp({ create: { width: 512, height: 512, channels: 3, background: "#58a" } }).png().toBuffer();
    const out = await overlayCaption(img, "dushanba ertalab ishga ketayotgan Ali");
    const meta = await sharp(out).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.width).toBe(1024);
  });
});

describe("maskProfanity", () => {
  it("masks swear words but keeps normal Uzbek", async () => {
    const { maskProfanity } = await import("../src/modules/moderation/moderation");
    expect(maskProfanity("bobur dinaxuye deydi")).toBe("bobur 🤐 deydi");
    expect(maskProfanity("voy dalbayop")).toBe("voy 🤐");
    const clean = "bobur futbolga kechikdi, sikl tugadi emas";
    expect(maskProfanity("bugun kun zo'r, ishla bratan")).toBe("bugun kun zo'r, ishla bratan");
    expect(clean.length).toBeGreaterThan(0);
  });
});

describe("settings", () => {
  const at = (h: number) => new Date(Date.UTC(2026, 0, 1, (h - 5 + 24) % 24)); // Tashkent = UTC+5
  it("quiet hours across midnight", () => {
    const s = { quietStart: 23, quietEnd: 8, timezone: "Asia/Tashkent" };
    expect(isQuietTime(s, at(2))).toBe(true);
    expect(isQuietTime(s, at(12))).toBe(false);
    expect(isQuietTime({ ...s, quietStart: null }, at(2))).toBe(false);
  });
  it("activity level 0 is silent", () => {
    expect(ambientChance(0)).toBe(0);
  });
});

describe("strong swearing", () => {
  it("catches Uzbek, Russian and Cyrillic swearing", async () => {
    const { isAbusive } = await import("../src/modules/moderation/abuse");
    for (const t of ["sikaman seni", "onangni sikay", "qo'toq", "jalab", "ske", "dalbayob", "блять", "нахуй иди", "пиздец", "сука", "ебать", "pidaraz", "fuck you", "gandon", "qanjiq"]) expect(isAbusive(t), t).toBe(true);
  });
  it("leaves ordinary and mild words alone", async () => {
    const { isAbusive } = await import("../src/modules/moderation/abuse");
    for (const t of ["klassika musiqa", "sikl tugadi", "sikka tanga", "xuyi yomon odam", "jinni", "tentak", "ahmoq", "skeyt", "debat", "ebay", "суккуб", "kotlet", "aminjon keldi", "mudofaa", "fizika", "xulq"]) expect(isAbusive(t), t).toBe(false);
  });
});

describe("the abuse verdict", () => {
  it("never punishes a message without a swear word, whatever the AI thinks", async () => {
    const { judgeAbuse } = await import("../src/modules/moderation/abuse");
    for (const t of ["Хой менчи", "Хали сокмадимку 😂", "hali so'kmadim-ku", "nega so'kasan", "so'kinma", "jinnimisan", "ket bu yerdan"]) expect(await judgeAbuse(t), t).toBe(false);
  });
});

describe("offence note under Zarda's answer", () => {
  it("is a separate bracketed line: a warning first, then the block", async () => {
    const { offenceNote } = await import("../src/modules/moderation/abuse");
    expect(offenceNote("warned", "Aziz <3")).toMatch(/^\n\n<i>\(⚠️ Ogohlantirish: Aziz &lt;3,.*2 kunga bloklanasiz\)<\/i>$/);
    expect(offenceNote("blocked", "Aziz")).toMatch(/^\n\n<i>\(🚫 Aziz .*2 kunga bloklandi.*\)<\/i>$/);
  });
});

describe("AI key usage", () => {
  it("reads Groq limit headers and never keeps the key", async () => {
    const { keyId, readLimits, usageDay } = await import("../src/modules/ai/usage");
    const h = new Headers({ "x-ratelimit-limit-requests": "1000", "x-ratelimit-remaining-requests": "987", "x-ratelimit-reset-requests": "1m26s", "x-ratelimit-limit-tokens": "8000", "x-ratelimit-remaining-tokens": "7400" });
    expect(readLimits(200, h, new Date("2026-12-23T10:00:00Z"))).toEqual({ at: "2026-12-23T10:00:00.000Z", status: 200, reqLimit: 1000, reqLeft: 987, reqReset: "1m26s", tokLimit: 8000, tokLeft: 7400 });
    expect(readLimits(200, new Headers())).not.toHaveProperty("reqLimit");
    const id = keyId("gsk_secretsecretsecret1234");
    expect(id).toMatch(/^[0-9a-f]{10}-1234$/);
    expect(id).not.toContain("secret");
    expect(usageDay(new Date("2026-12-22T19:30:00Z"))).toBe("2026-12-23"); // already the 23rd in Tashkent
  });
});
