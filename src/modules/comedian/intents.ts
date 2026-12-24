/** What a message addressed to the bot asks for, without an AI call: a joke, a duel, and about whom (pure). */
import { fold } from "../../lib/uzbek";
import type { MemberRef } from "../mentions/mentions";

const JOKE = /\b(?:latifa|lotifa|anekdot|letifa)/;
const FUNNY = /\b(?:prikol|xazil|kulgili\s+(?:gap|narsa|biror))/; // a joke only together with "say"
const SAY = /\b(?:ayt|gapir|qil)(?!(?:ma|di|gan|yap|ar)\w*)\w*/;
const TELL = /\b(?:ayt|ber|tashla|yoz|top|yubor|jonat|qil|eshit)(?!(?:ma|gan|dim|ding|di|yap)\w*\b)\w*|\b(?:bormi|kerak|qani|bolsin|xoxla\w*)\b/;
const DECLINE = /\b(?:kerakmas|kerak\s+emas|kerak\s+(?:emas|bolmay)\w*|xoxlama\w*|aytma|tashlama|yuborma|qilma|berma)\b|\b(?:nega|nimaga|kimning)\b/;
const FILLER = /^(?:bot|botjon|zarda|zardajon|guruhbosh|kuldir|kuldir_bizni_bot|bitta|bita|bir|zor|yaxshi|yangi|yana|boshqa|kulgili|kulguli|uzbekcha|qattiq|ozi|endi|qani|xozir|iltimos|kimnidir|birortasini|biror|kimni|xoxlasang|odamni|meni|mani|menga|manga|bizga|guruxga|ozimni|plz|please|brat|aka|uka|ey)$/;

/** Folded words without @handles of the bot. */
const wordsOf = (text: string) => fold(text).match(/[a-z_0-9]{2,}/g) ?? [];
const bare = (text: string, key: RegExp) => wordsOf(text).filter((w) => !FILLER.test(w) && !key.test(w)).length === 0;

export const isJokeRequest = (text: string): boolean => {
  const f = fold(text);
  if (DECLINE.test(f)) return false;
  return (JOKE.test(f) && (TELL.test(f) || bare(text, JOKE))) || (FUNNY.test(f) && SAY.test(f));
};
/** Nothing but the request itself ("latifa ayt", "video tashla"): clear enough to be meant for the bot even when it is not named. */
export const onlyAsks = (text: string): boolean => wordsOf(text).length <= 5 && bare(text, /^(?:latifa|lotifa|anekdot|video|vidyo|vidio|ayt|ber|tashla|yubor|jonat|top|kerak|bormi|bolsin|qiling?$)/);
/** "Yana bitta" under the bot's own joke or clip. */
export const wantsMore = (text: string): boolean => wordsOf(text).length <= 4 && /\b(?:yana|boshqasi|keyingisi)/.test(fold(text)) && !DECLINE.test(fold(text));

const NAME_END = /^(?:jon|bek|aka|xon)?(?:ni|ga|ning|dan|di)?$/;

const GAME_WORDS: [RegExp, string][] = [
  [/\bx(?:\W{0,3}|\s+(?:va|bilan|i|yoki)\s+)[o0](?:ga|da|ni|dan|cha)?\b|\biks\W*(?:va\s+)?(?:nol|o\b)|\bkrestik/, "xo"], [/\bshashka|\bshaska/, "checkers"], [/\bsakrash/, "duel"], [/\b(?:ping|pong|tennis)/, "pong"], [/\buno/, "uno"], [/\bxodilka|\bxodilla/, "trail"], [/\bmafiya|\bmafia/, "mafia"],
  [/\bdetektiv|\bdetective/, "detective"], [/\beskeyp|\bescape|\bkvest|\bqutb/, "escape"],
];
/** Games the bot does not have: talk about them is only talk. */
const ELSEWHERE = /\b(?:futbol|pubg|basketbol|voleybol|bilyard|dota|domino|nard|shaxmat|shaxmot|karta|kompyuter|pleysteyshn|fifa|cs)\w*/;
const DUEL = /\bduel(?:ga|ni)?\s+(?:chiq|chaqir|chorla|qil|boshla|och|tashkil|yubor|tashla|ber|bolsin|oyna|kerak)|\b(?:maydonga|menga|bizga)\s+chiq|\bbellash(?:amiz|aylik|asanmi|sin)/;
/** "let's play", "will you play", "I want to play"; not "we played" and not the noun "mirror". */
const PLAY = /\boyn[ai](?:y?(?:miz|mizmi|lik|san|sanmi|sizmi|sizlar|sizlarmi)|shamiz\w*|shaylik|sak|gin|sin|sinlar|moqchi\w*|gim|ydigan|(?:may|mi|may)(?:miz|san|siz)\w*mi)\b/;
const WHO = /\bkim(?:lar)?\b.*\b(?:oyn[ai]y?di|bor|chiqadi|qoshiladi|keladi|kiradi)\b/;
const OPEN = /\b(?:och|boshla|ber|tashla|yubor|jonat|qil|top|uyushtir|tashkil|qosh|kir|kel|yur|chaqir|chorla)(?:ib|ing|inglar|sang|sangchi|chi|gin|vor|aylik|ylik|amiz|ymiz|amizmi|ymizmi|asanmi|ysanmi|aqol|qol|il|iling|ilinglar|ish)?\b|\b(?:kerak|bormi|qani|davay|ketdik|kettik|oyna|bolsin)\b/;
const NO_GAME = /\b(?:nega|nimaga|qachon|qanday|qanaqa|necha|qancha|qoida\w*|natija\w*|reyting\w*|rekord\w*|ball\w*|yutdi\w*|yutqaz\w*|kerakmas|qilma|chaqirma|ochma)\b|\bkerak\s+emas|m(?:ay|as)(?:man|san|di|miz|siz|dilar)\b/;
const GAME_WORD = /\b(?:oyin(?:ni|lar|larni|ga|cha)?|duel)\b/;

export interface GameWish {
  game?: string;
  /** "kim o'ynaydi?": everybody is meant */
  open: boolean;
  /** "o'ynaymizmi": whoever speaks plays too */
  we: boolean;
}
/** "shashkada duelga chiq", "uno och", "o'ynaymizmi": somebody wants a game. `game` = undefined when they do not say which. */
export function duelRequest(text: string): GameWish | null {
  const f = fold(text);
  const game = GAME_WORDS.find(([re]) => re.test(f))?.[1];
  if (NO_GAME.test(f) || (!game && ELSEWHERE.test(f))) return null;
  const open = WHO.test(f) && (!!game || GAME_WORD.test(f) || /\boyn/.test(f));
  if (!open && /\bkim(?:lar)?\b/.test(f)) return null; // a question about somebody
  const we = PLAY.test(f);
  if (!(open || we || DUEL.test(f) || ((game || GAME_WORD.test(f)) && OPEN.test(f)) || (game && bare(text, GAME_WORDS.find(([, g]) => g === game)![0])))) return null;
  return { game, open, we };
}
/** Said to the group, not to the bot: only a clear call counts, with the game named or a duel. */
export const callsOthers = (text: string, wish: GameWish): boolean => {
  const f = fold(text);
  return DUEL.test(f) ? /\bduel/.test(f) || !!wish.game : (wish.open || wish.we) && (!!wish.game || /\boyin\b/.test(f));
};

/** The game a text names. */
export const gameIn = (text: string): string | undefined => {
  const f = fold(text);
  return GAME_WORDS.find(([re]) => re.test(f))?.[1];
};
const AGAIN = /\b(?:yana|qayta|qaytadan|qaytatdan|yangidan|revansh|rematch|qasos)\w*/;
/** "ochib tashla", "ochvor", "stol och": an order to open the game people are talking about. */
const OPEN_UP = /\boch(?:ib)?(?:\s*(?:tashla|yubor|ber|qoy|vor)\w*|vor\w*|ing|inglar|aqol|gin|sang\w*)?\b/;
const AROUND = /^(?:yana|qayta|qaytadan|qaytatdan|yangidan|revansh\w*|rematch|qasos|marta|bitta|bir|davay|qani|ketdik|kettik|boldi|unda|mayli|xop|ha|och\w*|tashla\w*|yubor\w*|ber\w*|qoy\w*|vor\w*|stol\w*|oyin\w*|duel\w*|guruxga|gruppaga|shu\w*|osha\w*|tez|tezroq|jamoaviy|biz\w*|xamma\w*|ol|olaman|olamiz|kerak|iltimos|zarda|bot)$/;
export interface AgainWish {
  /** named in the message itself; otherwise the game people were just playing or talking about */
  game?: string;
  /** clear by itself; a bare "yana bitta" counts only under a message about a game or when said to the bot */
  sure: boolean;
  /** "ochib tashla": a table for whoever wants */
  open: boolean;
}
/** "yana o'ynaymizmi", "qayta duel", "revansh", "ochib tashla": the same game once more, or the one being talked about (pure). */
export function againRequest(text: string): AgainWish | null {
  const f = fold(text);
  const words = wordsOf(text);
  if (NO_GAME.test(f) || ELSEWHERE.test(f) || words.length > 9) return null;
  const game = gameIn(text);
  const only = words.every((w) => AROUND.test(w) || gameIn(w));
  const open = OPEN_UP.test(f) && (only || !!game);
  if (AGAIN.test(f)) {
    const play = PLAY.test(f) || DUEL.test(f) || /\b(?:revansh|rematch)\w*|\bqasos\s+ol(?:aman|amiz|ay|aylik)\b|\b(?:yana|qayta|qaytadan)\s+(?:bir\s+|bitta\s+)?(?:duel|oyin)\b/.test(f);
    if (play || open || (game && only)) return { game, sure: true, open };
    return only && words.length <= 4 ? { sure: false, open: false } : null;
  }
  return open ? { game, sure: true, open } : null;
}

export type GamePlan = { kind: "pair"; pair: [bigint, bigint] } | { kind: "table"; others: bigint[] } | { kind: "bot"; target: bigint; alone?: boolean };
/** Who sits down with whom (pure). `named` = the people of the message, `direct` = the bot itself was spoken to. */
export function planGame(wish: GameWish, o: { askedBy: bigint; named: bigint[]; self: boolean; direct: boolean }): GamePlan {
  const others = o.named.filter((id) => id !== o.askedBy);
  const many = wish.game === "uno" || wish.game === "trail" || wish.game === "mafia";
  if (wish.game === "detective" || wish.game === "escape" || (wish.game === "mafia" && others.length) || (many && (wish.open || others.length > 1))) return { kind: "table", others };
  const pair: [bigint, bigint] | null = others.length > 1 ? [others[0], others[1]] : others.length && (o.named.includes(o.askedBy) || o.self || wish.we || !o.direct) ? [o.askedBy, others[0]] : null;
  if (pair && wish.game === "pong") return { kind: "bot", target: pair.includes(o.askedBy) ? o.askedBy : pair[0], alone: true }; // ping-pong is only played against the bot
  return pair ? { kind: "pair", pair } : { kind: "bot", target: others[0] ?? o.askedBy };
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

