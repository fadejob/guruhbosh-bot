/** Rough words the rival may use when it is angry: at most one in a message. The list lives in the table `rude_words`. */
import { prisma, logger } from "../../lib/infra";
import { fold } from "../../lib/uzbek";
import { getSettings } from "../admin/settings";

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

/** The words of one group: where rough words are not switched on in the panel, every one of them is forbidden. */
export async function groupWords(groupId: bigint): Promise<Words> {
  const [words, { rudeEnabled }] = await Promise.all([rudeWords(), getSettings(groupId)]);
  return rudeEnabled ? words : { allowed: [], blocked: [...new Set([...words.allowed, ...words.blocked, ...FEW.allowed])] };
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
/** One word this group allows; null where rough words are switched off. */
export const rudeWord = async (groupId: bigint) => {
  const { allowed } = await groupWords(groupId);
  return allowed.length ? pick(allowed) : null;
};

/** Sometimes sharpen a ready line with one word, only where the group allows it; a line that already has one stays as it is. */
export async function spice(line: string, chance: number, groupId: bigint): Promise<string> {
  if (Math.random() >= chance) return line;
  const { allowed } = await groupWords(groupId);
  if (!allowed.length) return line;
  return roughIn(line, [...allowed, ...FEW.allowed]).length ? line : `${line} ${pick(TAILS).replace("{S}", pick(allowed))}`;
}

/** The listed words taken out of a text, with the comma before them ("ayt, tentak" -> "ayt"); tags and links stay (pure). */
export function withoutRough(text: string, list: string[]): string {
  let out = text;
  for (const w of list.filter((x) => x.length > 2)) {
    const word = w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/['‘’ʼ]/g, "['‘’ʼ]?");
    out = out.replace(new RegExp(`[, \\t]*(?<![\\p{L}'‘’ʼ])${word}(?:san|siz|mi|lar|ni|ga|a|e)?(?![\\p{L}])`, "giu"), "");
  }
  return out === text ? text : out.replace(/ +([.!?,])/g, "$1").replace(/^[ ,]+/, "").replace(/[ \t]{2,}/g, " ").trim();
}

/** What the bot posts in a group where rough words are switched off loses them. */
export async function tame(groupId: bigint, text: string): Promise<string> {
  const { allowed, blocked } = await groupWords(groupId).catch(() => ({ allowed: [] as string[], blocked: FEW.allowed }));
  return allowed.length ? text : withoutRough(text, blocked);
}
