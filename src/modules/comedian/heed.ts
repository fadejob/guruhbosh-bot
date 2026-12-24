/** A reply to the bot's message is not always a word to the bot: people laugh under it, comment on it to each other or just say "ok". */
import { z } from "zod";
import { logger } from "../../lib/infra";
import { fold } from "../../lib/uzbek";
import { aiStructured } from "../ai/schemas";

const Verdict = z.object({ answer: z.preprocess((v) => v === true || v === "true", z.boolean()) });

const NOD = /^(?:(?:(?:x+[ao]+)+x*|(?:a+x+)+a*|(?:h+a+)+h*|lol|kek|ok(?:ey|ay)?|xop|hop|boladi|bopti|mayli|ha+|aha|yoq|yoo+q|tushunarli|tushundim|zor|gap yoq|qoyil|super|rahmat|raxmat|voy|vay|uf+|mm+|hm+|malades|molodes|tog?ri|aniq|bor|korinib turibdi)\s*)+$/;
/** Laughter, a sticker, an emoji or a bare "xop": nothing to answer (pure). "?" alone is a question to the bot. */
export function onlyNods(text: string): boolean {
  if (/\?/.test(text)) return false;
  if (/^\[(?:stiker|gif|rasm|video|dumaloq video|ovozli xabar|fayl)\b.*\]$/.test(text.trim())) return true;
  const words = fold(text).replace(/['’ʻʼ`]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  return !words || NOD.test(words);
}

/** Should the bot answer this reply? Whatever cannot be told apart is answered. */
export async function wantsAnswer(o: { text: string; botLine: string; author: string; earlier: string }): Promise<boolean> {
  if (onlyNods(o.text)) return false;
  try {
    const { data } = await aiStructured(
      Verdict,
      [
        {
          role: "user",
          content: `Uzbek friends' group chat with a bot called Zarda. ${o.author} used "reply" on a message of the bot. Decide whether the bot should say something back, or whether a person with tact would stay silent.
What was written before:
${o.earlier.slice(-1200) || "(nothing)"}
The bot's message: "${o.botLine.slice(0, 400)}"
The reply: "${o.text.slice(0, 400)}"

answer = true: the words are meant for the bot: a question or request to it, "sen" talk to it, a challenge, tease or argument with it, or a real continuation of the talk with it.
answer = false: it speaks to or about another person, only comments on the bot's message to the group, shares news with the others, closes the talk ("bo'ldi", "keyin ko'ramiz"), or has nothing to do with the bot.
Return JSON: {"answer": true|false}`,
        },
      ],
      { temperature: 0, maxTokens: 30, timeoutMs: 8_000 },
    );
    return data.answer;
  } catch (e) {
    logger.warn({ e: (e as Error).message }, "reply not judged, it is answered");
    return true;
  }
}
