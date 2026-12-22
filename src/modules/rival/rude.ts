/** Rough words the rival may use when it is angry: at most one in a message. The list lives in the table `rude_words`. */
import { prisma, logger } from "../../lib/infra";
import { fold } from "../../lib/uzbek";

export interface Words {
  allowed: string[];
  /** in the list, but never said by the bot */
  blocked: string[];
}
const FEW: Words = { allowed: ["jinni", "tentak", "ahmoq"], blocked: [] };
const KEEP_MS = 10 * 60_000;
let cache: { at: number; words: Words } | null = null;

export async function rudeWords(): Promise<Words> {
  if (cache && Date.now() - cache.at < KEEP_MS) return cache.words;
  const rows = await prisma.rudeWord.findMany().catch((e) => {
    logger.warn({ e: (e as Error).message }, "rude words not read");
    return [];
  });
  const allowed = rows.filter((r) => r.allowed).map((r) => r.word);
  const words = allowed.length ? { allowed, blocked: rows.filter((r) => !r.allowed && !allowed.some((w) => fold(w) === fold(r.word))).map((r) => r.word) } : FEW; // another spelling of a word it may say is no other word
  cache = { at: Date.now(), words };
  return words;
}

/** The listed words found in a text; an Uzbek ending may follow ("jinnisan"), short words only stand alone (pure). */
export function roughIn(text: string, list: string[]): string[] {
  const line = ` ${fold(text).replace(/[^a-z]+/g, " ")} `;
  return list.filter((w) => new RegExp(`\\s${fold(w)}${w.length > 3 ? "(?:san|siz|mi|lar|ni|ga|a|e)?" : ""}\\s`).test(line));
}
/** One rough word at most, and none of the forbidden ones (pure). */
export const roughEnough = (text: string, w: Words) => roughIn(text, w.allowed).length <= 1 && !roughIn(text, w.blocked.filter((x) => x.length > 3)).length;

/** Short endings for a ready line; {S} is the word itself. */
export const TAILS = ["Eshitdingmi, {S}?", "Qochma, {S}.", "Shoshilma, {S}.", "Ko'ramiz hali, {S}.", "Bu hali oxiri emas, {S}!", "Tushundingmi, {S}?"];
const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)];
export const rudeWord = async () => pick((await rudeWords()).allowed);

/** Sometimes sharpen a ready line with one word; a line that already has one stays as it is. */
export async function spice(line: string, chance: number): Promise<string> {
  if (Math.random() >= chance) return line;
  const { allowed } = await rudeWords();
  return roughIn(line, [...allowed, ...FEW.allowed]).length ? line : `${line} ${pick(TAILS).replace("{S}", pick(allowed))}`;
}
