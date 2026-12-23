/**
 * Strong swearing and heavy insults in a message to the bot. The AI judges it while Zarda answers, apart from the answer itself:
 * the first time a warning in brackets goes under Zarda's answer, the second time the person is blocked from the bot for two days.
 * A blocked person gets no answer in the chat (mention, reply, command, button) and cannot play; the block ends by itself.
 * Mild words ("jinni", "tentak") are not swearing.
 * Nobody is punished on the AI's word alone: it once took "hali so'kmadim-ku" for swearing. A swear word must really be in the message.
 */
import { z } from "zod";
import { kvDel, kvGet, kvSet } from "../../lib/kv";
import { fold } from "../../lib/uzbek";
import { aiStructured } from "../ai/schemas";
import { escapeHtml } from "../mentions/mentions";
import { logger } from "../../lib/infra";

export const BLOCK_SEC = 2 * 86_400;

/**
 * Word stems on folded text (Cyrillic → Latin, h → x, no apostrophes). A stem matches the start of a word;
 * stems that also start ordinary words are written out with their endings.
 */
const SWEAR = new RegExp(
  "\\b(?:" +
    [
      // Uzbek
      "sik(?:ay|aman|asan|asiz|ib|di|dim|dik|ding|ish|vor|ama|kan|tir|in|ing|sin|il|ilgan)\\w*",
      "sik",
      "sk(?:aman|asan|ay|ib|iw)\\w*",
      "skey?",
      "qotoq\\w*",
      "qotaq\\w*",
      "jall?ab\\w*",
      "qanjiq\\w*",
      "foxisha\\w*",
      "amingg?a",
      "amingni",
      "kotingg?a",
      "kotingni",
      "padarlanat\\w*",
      "dall?bayob\\w*",
      "doll?bayob\\w*",
      // Russian
      "xuy(?:na|nya|ni|lo|ovo|ovyi|eso|ev|em|e|ya)\\w*",
      "naxuy\\w*",
      "poxuy\\w*",
      "pizd\\w*",
      "pzd\\w*",
      "blya(?:t|d)?\\w*",
      "yob(?:an|t|nu)\\w*",
      "y?eba(?:t|l|n|sh)\\w*",
      "y?ebl(?:an|o)\\w*",
      "zay?eb\\w*",
      "vyeb\\w*",
      "dolboy?eb\\w*",
      "mudak\\w*",
      "mudil\\w*",
      "pidar\\w*",
      "pidor\\w*",
      "pederast\\w*",
      "gandon\\w*",
      "shalav\\w*",
      "suka",
      "suki",
      "suchar\\w*",
      // English
      "fuck\\w*",
      "motherfuck\\w*",
      "bitch\\w*",
    ].join("|") +
    ")\\b",
);

/** Does the text contain strong swearing (pure)? */
export function isAbusive(text: string): boolean {
  if (!text) return false;
  return SWEAR.test(fold(text).replace(/[^a-z0-9]+/g, " "));
}

const key = (userId: bigint) => `blocked:${userId}`;
const warnKey = (userId: bigint) => `warned:${userId}`;
/** How long a warning counts: a second offence within it blocks. */
export const WARN_SEC = 30 * 86_400;

const Verdict = z.object({ abusive: z.preprocess((v) => v === true || v === "true", z.boolean()) });

/** Strong swearing in a message to the bot? The word list finds it, the AI only clears whoever quotes or asks about a word. Its own call, so Zarda's answer is never touched. */
export async function judgeAbuse(text: string): Promise<boolean> {
  if (!isAbusive(text)) return false;
  try {
    const { data } = await aiStructured(
      Verdict,
      [
        {
          role: "user",
          content: `Uzbek friends' group chat (Uzbek or Russian, Latin or Cyrillic). Somebody wrote this to the group's bot:
"${text.slice(0, 600)}"
Does it contain strong swearing (obscene words, "mat", sexual curses, curses on someone's mother or family) or a heavy, humiliating insult of a person or the bot?
NOT abusive: mild words like jinni, tentak, ahmoq, lox, dovdir, "yomon bot", rudeness, anger, friendly teasing, quoting or asking what a word means.
Return JSON: {"abusive": true|false}`,
        },
      ],
      { temperature: 0, maxTokens: 30, timeoutMs: 10_000 },
    );
    return data.abusive;
  } catch (e) {
    logger.warn({ e: (e as Error).message }, "abuse verdict failed, word list used");
    return true;
  }
}

/** One more offence by this person: the first one warns, the next one within 30 days blocks for two days. */
export async function recordOffence(userId: bigint): Promise<"warned" | "blocked"> {
  if (await kvGet(warnKey(userId))) {
    await kvDel(warnKey(userId));
    await blockUser(userId);
    return "blocked";
  }
  await kvSet(warnKey(userId), new Date().toISOString(), WARN_SEC);
  return "warned";
}

/** The bracketed note under Zarda's answer; it is not part of the answer. */
export function offenceNote(outcome: "warned" | "blocked", name: string): string {
  const who = escapeHtml(name);
  return outcome === "warned"
    ? `\n\n<i>(⚠️ Ogohlantirish: ${who}, so'kinish va qattiq haqorat mumkin emas. Yana takrorlansa, 2 kunga bloklanasiz)</i>`
    : `\n\n<i>(🚫 ${who} ikkinchi marta so'kindi va 2 kunga bloklandi: bot javob bermaydi, o'yinlar ham yopiq)</i>`;
}

/** Block this person from the bot (two days for swearing; the panel may set any length); false = they were already blocked. */
export async function blockUser(userId: bigint, sec = BLOCK_SEC, force = false): Promise<boolean> {
  if (!force && (await isBlocked(userId))) return false;
  await kvSet(key(userId), new Date(Date.now() + sec * 1000).toISOString(), sec);
  return true;
}

/** Lift a block from the panel; the warning goes too, so the next offence only warns again. */
export async function unblockUser(userId: bigint): Promise<void> {
  await kvDel(key(userId));
  await kvDel(warnKey(userId));
}

/** Until when this person is blocked, or null. */
export async function blockedUntil(userId: bigint): Promise<Date | null> {
  const v = await kvGet(key(userId));
  if (v === null) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? new Date(Date.now() + BLOCK_SEC * 1000) : d;
}

export async function isBlocked(userId: bigint | string): Promise<boolean> {
  return (await kvGet(key(BigInt(userId)))) !== null;
}

export const BLOCKED_PLAY = "Siz botdan vaqtincha bloklangansiz. Muddati tugagach o'yinlar o'zi ochiladi.";
