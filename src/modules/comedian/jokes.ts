/**
 * Short jokes with a group member as the hero. The base (src/data/jokes.json) is written in our own words
 * after studying Uzbek folk-joke sites; {A}/{a} is the hero, {B}/{b} a second person.
 */
import jokes from "../../data/jokes.json";
import { prisma } from "../../lib/infra";
import { fold, foldedWords, wordMatches } from "../../lib/uzbek";
import { kvGet, kvSet } from "../../lib/kv";
import { getMembers } from "../context/memory";
import { escapeHtml, mentionHtml, type MemberRef } from "../mentions/mentions";
import { sendHtml } from "../telegram/api";
import { queryWords } from "../videos/search";

export type Joke = (typeof jokes)[number];
const pickOne = <T>(list: T[]): T | undefined => list[Math.floor(Math.random() * list.length)];
const usedKey = (groupId: bigint) => `jokes:used:${groupId}`;
const badKey = (groupId: bigint) => `jokes:bad:${groupId}`;
const sentKey = (groupId: bigint, tgMessageId: number) => `jokes:sent:${groupId}:${tgMessageId}`;

export const isJoke = async (groupId: bigint, tgMessageId: number) => !!(await kvGet(sentKey(groupId, tgMessageId)));

/** Somebody disliked this message: when it was one of the ready jokes, this group never hears it again. */
export async function retireJoke(groupId: bigint, tgMessageId: number) {
  const id = await kvGet(sentKey(groupId, tgMessageId));
  if (!id) return;
  const bad = new Set<number>(JSON.parse((await kvGet(badKey(groupId))) ?? "[]"));
  await kvSet(badKey(groupId), JSON.stringify([...bad.add(Number(id))]));
}

/** The hero is tagged once, later mentions are the plain first name (pure). */
export function jokeHtml(text: string, hero: MemberRef, second?: MemberRef): string {
  const put = (html: string, big: string, small: string, m: MemberRef) => {
    let first = true;
    return html.replaceAll(big, () => (first ? ((first = false), mentionHtml(m)) : escapeHtml(m.firstName))).replaceAll(small, () => escapeHtml(m.firstName));
  };
  const html = put(escapeHtml(text), "{A}", "{a}", hero);
  return second ? put(html, "{B}", "{b}", second) : html;
}

const NO_SUBJECT = /^(?:kuldir|xaqi|xaqda|togri|qisqa|kulgi|bitta|boshqa|bosh$|yana|yang|yaxshi|qiziq|uzbek|ozbek|menga|meng|biz|gurux|iltimos|latif|lotif|anekdot)/;
/** What the joke should be about, as folded words; empty for a plain "latifa ayt" (pure). */
export const jokeSubject = (request: string): string[] =>
  queryWords(request, []).map((q) => fold(q.word)).filter((w) => w.length > 2 && !NO_SUBJECT.test(w));
export const jokesAbout = (keys: string[]): Joke[] => (keys.length ? jokes.filter((j) => foldedWords(j.text).some((w) => keys.some((k) => wordMatches(w, k)))) : []);

/** A few finished jokes as a pattern of how a punchline is built. */
export const jokeSamples = (n = 3): string =>
  [...jokes].filter((j) => !j.text.includes("{B}")).sort(() => Math.random() - 0.5).slice(0, n).map((j) => `- ${j.text.replace(/\{[Aa]\}/g, "falonchi").replace(/\n/g, " ")}`).join("\n");

/** Members who may be teased, most recently seen first. */
export async function teasable(groupId: bigint): Promise<MemberRef[]> {
  const [members, quiet] = await Promise.all([
    getMembers(groupId),
    prisma.user.findMany({ where: { roastOptOut: true, memberships: { some: { groupId } } }, select: { id: true } }),
  ]);
  const out = new Set(quiet.map((u) => u.id));
  const blocked = new Set((await prisma.kv.findMany({ where: { key: { in: members.map((m) => `blocked:${m.id}`) }, expiresAt: { gt: new Date() } }, select: { key: true } })).map((k) => k.key));
  return members.filter((m) => !out.has(m.id) && !blocked.has(`blocked:${m.id}`)); // blocked for swearing: left alone for two days
}

/** Tell one joke that this group has not heard yet. Needs no AI, so it also works when the AI is down. */
export async function tellJoke(groupId: bigint, o: { heroId?: bigint; request?: string; replyTo?: number } = {}): Promise<boolean> {
  const [people, last, told, disliked] = await Promise.all([teasable(groupId), kvGet(`jokes:hero:${groupId}`), kvGet(usedKey(groupId)), kvGet(badKey(groupId))]);
  const asked = people.find((p) => p.id === o.heroId);
  const hero = asked ?? pickOne(people.length > 1 ? people.filter((p) => p.id.toString() !== last) : people);
  if (!hero) return false;

  const used = new Set<number>(JSON.parse(told ?? "[]"));
  const bad = new Set<number>(JSON.parse(disliked ?? "[]"));
  const subject = o.request && !asked ? jokeSubject(o.request) : []; // with a named hero the other words are the name
  const about = jokesAbout(subject);
  const fresh = (list: Joke[]) => list.filter((j) => !used.has(j.id) && !bad.has(j.id) && (people.length > 1 || !j.text.includes("{B}")));
  let pool = fresh(about);
  if (!pool.length) pool = fresh(jokes);
  if (!pool.length) {
    used.clear(); // everything was told: start over
    pool = fresh(jokes);
  }
  const joke = pickOne(pool);
  if (!joke) return false;
  const second = pickOne(people.filter((p) => p.id !== hero.id));
  const intro = subject.length && !about.includes(joke) ? "bu mavzuda yangisi tugabdi, lekin mana bunisi bor:\n\n" : "";
  const sent = await sendHtml(groupId, intro + jokeHtml(joke.text, hero, second), { replyTo: o.replyTo });
  await kvSet(sentKey(groupId, sent.message_id), String(joke.id), 7 * 86400);
  await kvSet(usedKey(groupId), JSON.stringify([...used, joke.id]), 365 * 86400);
  await kvSet(`jokes:hero:${groupId}`, hero.id.toString(), 7 * 86400);
  return true;
}
