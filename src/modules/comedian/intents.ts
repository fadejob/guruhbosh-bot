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

const GAME_WORDS: [RegExp, string][] = [
  [/\bx\W{0,3}o\b|\biks\W?nol/, "xo_duel"], [/\bshashka/, "checkers"], [/\bsakrash/, "duel"], [/\b(?:ping|pong|tennis)/, "pong"], [/\buno/, "uno"], [/\bxodilka/, "trail"], [/\bmafiya|\bmafia/, "mafia"],
];
const DUEL = /\bduel(?:ga|ni)?\s+(?:chiq|chaqir|chorla|qil|boshla|och|tashkil|yubor|tashla|ber|bolsin|oyna|kerak)|\b(?:maydonga|menga|bizga)\s+chiq|\boyna(?:ymiz|ylik|ysanmi|moqchiman|gin|sin)|\bbellash(?:amiz|aylik|asanmi|sin)/;
const NO_DUEL = /\b(?:nega|nimaga|qachon|qanday|qanaqa|kim|kimlar|necha|qancha)\b|m(?:ay|as)(?:man|san|di|miz|siz|dilar)\b|\bqilma\b|\bchaqirma\b/;
/** "shashkada duelga chiq", "o'ynaymizmi": somebody wants a game. `game` = undefined when they do not say which. */
export function duelRequest(text: string): { game?: string } | null {
  const f = fold(text);
  return DUEL.test(f) && !NO_DUEL.test(f) ? { game: GAME_WORDS.find(([re]) => re.test(f))?.[1] } : null;
}
/** "men bilan Azizni": the asker is one of the two. */
export const countsSelf = (text: string): boolean => /\b(?:men|meni|mani|ikkimiz\w*|ikkalamiz\w*|bizni|bizga)\b/.test(fold(text));

/** Every member a text names ("Azizni", "@aziz"). */
export function namedMembers(text: string, members: MemberRef[]): MemberRef[] {
  const words = wordsOf(text);
  const fits = (m: MemberRef) => {
    const user = m.username ? fold(m.username) : "";
    const name = wordsOf(m.firstName)[0] ?? "";
    return words.some((w) => (user && w === user) || (name.length > 2 && w.startsWith(name) && NAME_END.test(w.slice(name.length))));
  };
  return members.filter(fits);
}
/** The one member a text names; null when nobody or more than one person fits. */
export function namedMember(text: string, members: MemberRef[]): MemberRef | null {
  const found = namedMembers(text, members);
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
