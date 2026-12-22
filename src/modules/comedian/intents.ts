/** What a message addressed to the bot asks for, without an AI call: a joke, a roast, and about whom (pure). */
import { fold } from "../../lib/uzbek";
import type { MemberRef } from "../mentions/mentions";

const ASK = "(?:chi|gin|vor|ib|ing|sang|sangchi|asanmi|aqol|qol)?\\b";
const JOKE = /\b(?:latifa|lotifa|anekdot)/;
const TELL = new RegExp(`\\b(?:ayt|ber|tashla|yoz|top|yubor|jonat|qil)${ASK}|\\b(?:bormi|kerak|qani)\\b`);
const ROAST = new RegExp(`\\broast\\s+qil${ASK}|\\b(?:tuzla|kuydir)${ASK}`);
const FILLER = /^(?:bot|botjon|zarda|zardajon|guruhbosh|kuldir|kuldir_bizni_bot|bitta|bita|bir|zor|yaxshi|qattiq|ozi|endi|qani|xozir|iltimos|kimnidir|birortasini|biror|kimni|xoxlasang|odamni|meni|mani|ozimni)$/;

/** Folded words without @handles of the bot. */
const wordsOf = (text: string) => fold(text).match(/[a-z_0-9]{2,}/g) ?? [];
const bare = (text: string, key: RegExp) => wordsOf(text).filter((w) => !FILLER.test(w) && !key.test(w)).length === 0;

export const isJokeRequest = (text: string): boolean => {
  const f = fold(text);
  return JOKE.test(f) && (TELL.test(f) || bare(text, JOKE));
};
export const isRoastRequest = (text: string): boolean => ROAST.test(fold(text)) || (/\broast\b/.test(fold(text)) && bare(text, /^roast$/));

const NAME_END = /^(?:jon|bek|aka|xon)?(?:ni|ga|ning|dan|di)?$/;

/** The one member a text names ("Azizni", "@aziz"); null when nobody or more than one person fits. */
export function namedMember(text: string, members: MemberRef[]): MemberRef | null {
  const words = wordsOf(text);
  const fits = (m: MemberRef) => {
    const user = m.username ? fold(m.username) : "";
    const name = wordsOf(m.firstName)[0] ?? "";
    return words.some((w) => (user && w === user) || (name.length > 2 && w.startsWith(name) && NAME_END.test(w.slice(name.length))));
  };
  const found = members.filter(fits);
  return found.length === 1 ? found[0] : null;
}

export type RoastTarget = { who: "self" | "anyone" | "unclear" } | { who: "member"; id: bigint };
/** Whom to roast: the replied person, the named one, the asker, anybody; "unclear" = a name we do not know. */
export function roastTarget(text: string, members: MemberRef[], repliedTo?: bigint): RoastTarget {
  const named = namedMember(text, members);
  if (named) return { who: "member", id: named.id };
  if (/\b(?:meni|mani|ozimni)\b/.test(fold(text))) return { who: "self" };
  if (repliedTo) return { who: "member", id: repliedTo };
  const rest = wordsOf(text).filter((w) => !FILLER.test(w));
  return { who: rest.some((w) => /.ni$/.test(w)) || rest.length > 4 ? "unclear" : "anyone" };
}
