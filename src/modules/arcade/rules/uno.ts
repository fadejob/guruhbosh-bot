/**
 * Classic UNO (108 cards). Official rules, with the choices the sources leave open settled like this:
 * the first card is always a number (2022 rule), no stacking, one card is drawn and may be played at once,
 * a Wild Draw Four can be challenged, forgetting "UNO" costs 2 cards if someone catches it before the next player acts.
 */
import { type Rules, type Seat, RuleError, isAuto, rand, shuffle } from "./types";

export type Color = "r" | "y" | "g" | "b";
export const COLORS: Color[] = ["r", "y", "g", "b"];
/** "r7", "gS" skip, "bR" reverse, "yD" draw two, "W" wild, "F" wild draw four */
export type Card = string;

export const TURN_MS = 30_000;
const BOT_MS = 1_300;

export interface UnoEvent {
  n: number;
  who: string;
  what: "play" | "draw" | "pass" | "uno" | "caught" | "skip" | "challenge_ok" | "challenge_bad";
  card?: Card;
  count?: number;
  on?: string;
}

export interface UnoState {
  seats: Seat[];
  hands: Record<string, Card[]>;
  deck: Card[];
  pile: Card[];
  color: Color;
  dir: 1 | -1;
  turn: number;
  /** the player drew this card and may play it or pass */
  drawn: Card | null;
  /** a Wild Draw Four waits for the next player: take it or challenge it */
  four: { by: string; legal: boolean } | null;
  /** went down to one card; `said` is false until they press UNO */
  uno: { id: string; said: boolean } | null;
  /** pressed UNO before playing the second-last card */
  early: string | null;
  events: UnoEvent[];
  seq: number;
  winner: string | null;
  points: number;
  deadline: number;
}

export function fullDeck(): Card[] {
  const d: Card[] = [];
  for (const c of COLORS) {
    d.push(`${c}0`);
    for (const v of ["1", "2", "3", "4", "5", "6", "7", "8", "9", "S", "R", "D"]) d.push(c + v, c + v);
  }
  for (let i = 0; i < 4; i++) d.push("W", "F");
  return d;
}

export const isWild = (c: Card) => c === "W" || c === "F";
export function cardPoints(c: Card): number {
  if (isWild(c)) return 50;
  return /\d/.test(c[1]) ? Number(c[1]) : 20;
}
export function canPlay(card: Card, top: Card, color: Color): boolean {
  return isWild(card) || card[0] === color || (!isWild(top) && card[1] === top[1]);
}

const top = (s: UnoState) => s.pile[s.pile.length - 1];
const cur = (s: UnoState) => s.seats[s.turn];
const at = (s: UnoState, step: number) => (s.turn + s.dir * step + s.seats.length * 4) % s.seats.length;

function log(s: UnoState, e: Omit<UnoEvent, "n">) {
  s.events.push({ n: ++s.seq, ...e });
  if (s.events.length > 14) s.events.shift();
}

function give(s: UnoState, id: string, count: number) {
  for (let i = 0; i < count; i++) {
    if (!s.deck.length) {
      const keep = s.pile.pop()!;
      s.deck = shuffle(s.pile);
      s.pile = [keep];
    }
    const c = s.deck.pop();
    if (!c) return; // every card is in the players' hands
    s.hands[id].push(c);
  }
}

function setTurn(s: UnoState, index: number, now: number) {
  s.turn = index;
  s.drawn = null;
  s.deadline = now + (isAuto(cur(s)) ? BOT_MS + rand() * 900 : TURN_MS);
}

function play(s: UnoState, card: Card, color: Color | undefined, now: number) {
  const me = cur(s);
  const hand = s.hands[me.id];
  const legalFour = card !== "F" || !hand.some((c) => c[0] === s.color);
  hand.splice(hand.indexOf(card), 1);
  s.pile.push(card);
  s.color = isWild(card) ? color! : (card[0] as Color);
  s.uno = hand.length === 1 ? { id: me.id, said: s.early === me.id } : null;
  s.early = null;
  log(s, { who: me.id, what: "play", card });
  if (s.uno?.said) log(s, { who: me.id, what: "uno" });

  const kind = isWild(card) ? card : card[1];
  const next = s.seats[at(s, 1)];
  if (!hand.length) {
    if (kind === "D") give(s, next.id, 2);
    if (kind === "F") give(s, next.id, 4);
    s.winner = me.id;
    s.points = s.seats.reduce((sum, p) => sum + s.hands[p.id].reduce((a, c) => a + cardPoints(c), 0), 0);
    s.deadline = 0;
    return;
  }
  if (kind === "R") s.dir = -s.dir as 1 | -1;
  if (kind === "S" || (kind === "R" && s.seats.length === 2)) {
    log(s, { who: next.id, what: "skip" });
    return setTurn(s, kind === "R" ? s.turn : at(s, 2), now);
  }
  if (kind === "D") {
    give(s, next.id, 2);
    log(s, { who: next.id, what: "draw", count: 2 });
    return setTurn(s, at(s, 2), now);
  }
  if (kind === "F") s.four = { by: me.id, legal: legalFour };
  setTurn(s, at(s, 1), now);
}

function settleFour(s: UnoState, challenge: boolean, now: number) {
  const four = s.four!;
  const me = cur(s);
  s.four = null;
  if (challenge && !four.legal) {
    give(s, four.by, 4);
    if (s.uno?.id === four.by) s.uno = null;
    log(s, { who: me.id, what: "challenge_ok", on: four.by, count: 4 });
    return setTurn(s, s.turn, now); // the challenger keeps the turn
  }
  const count = challenge ? 6 : 4;
  give(s, me.id, count);
  log(s, challenge ? { who: me.id, what: "challenge_bad", on: four.by, count } : { who: me.id, what: "draw", count });
  setTurn(s, at(s, 1), now);
}

function draw(s: UnoState, now: number) {
  const me = cur(s);
  const before = s.hands[me.id].length;
  give(s, me.id, 1);
  const card = s.hands[me.id][before];
  log(s, { who: me.id, what: "draw", count: 1 });
  if (card && canPlay(card, top(s), s.color)) s.drawn = card;
  else setTurn(s, at(s, 1), now);
}

/** Favourite colour of a hand, for the computer. */
function bestColor(hand: Card[]): Color {
  return [...COLORS].sort((a, b) => hand.filter((c) => c[0] === b).length - hand.filter((c) => c[0] === a).length)[0];
}

function autoMove(s: UnoState, now: number) {
  const me = cur(s);
  const hand = s.hands[me.id];
  if (s.uno && !s.uno.said && s.uno.id !== me.id && me.bot && rand() < 0.4) catchUno(s, me.id);
  if (s.uno?.id !== me.id) s.uno = null;
  if (s.four) return settleFour(s, !!me.bot && rand() < 0.15, now);
  const options = s.drawn ? [s.drawn] : hand.filter((c) => canPlay(c, top(s), s.color));
  // honest computer: Wild Draw Four only when it is legal
  const legal = options.filter((c) => c !== "F" || !hand.some((h) => h[0] === s.color));
  if (!legal.length) {
    if (!s.drawn) draw(s, now);
    if (s.winner || cur(s).id !== me.id) return;
    if (!s.drawn) return;
    return autoMove(s, now);
  }
  const danger = s.hands[s.seats[at(s, 1)].id].length <= 2;
  const rank = (c: Card) => (isWild(c) ? (danger ? 3 : -2) : /[SRD]/.test(c[1]) ? (danger ? 4 : 1) : 0) + (c[0] === s.color ? 0.5 : 0) + rand();
  // ranked once each: a sort may compare in any order, and a replayed game must roll the same dice
  const card = legal.map((c) => ({ c, r: rank(c) })).reduce((a, b) => (b.r > a.r ? b : a)).c;
  if (hand.length === 2 && (!me.bot || rand() < 0.85)) s.early = me.id;
  play(s, card, bestColor(hand.filter((c) => c !== card)), now);
}

function catchUno(s: UnoState, by: string) {
  const id = s.uno!.id;
  s.uno = null;
  give(s, id, 2);
  log(s, { who: id, what: "caught", on: by, count: 2 });
}

export const uno: Rules<UnoState> = {
  min: 2,
  max: 8,
  bots: true,
  start(seats, now) {
    const deck = shuffle(fullDeck());
    const hands: Record<string, Card[]> = {};
    for (const p of seats) hands[p.id] = deck.splice(-7);
    const first = deck.findIndex((c) => !isWild(c) && /\d/.test(c[1]));
    const [card] = deck.splice(first, 1);
    const s: UnoState = {
      seats, hands, deck, pile: [card], color: card[0] as Color, dir: 1, turn: 0, drawn: null, four: null, uno: null, early: null, events: [], seq: 0, winner: null, points: 0, deadline: 0,
    };
    setTurn(s, Math.floor(rand() * seats.length), now);
    return s;
  },
  act(s, uid, a, now) {
    if (s.winner) throw new RuleError("O'yin tugagan");
    const seat = s.seats.find((p) => p.id === uid);
    if (!seat) throw new RuleError("Siz bu o'yinda emassiz");
    seat.missed = 0;
    if (a.type === "uno") {
      if (s.uno?.id === uid && !s.uno.said) {
        s.uno.said = true;
        log(s, { who: uid, what: "uno" });
      } else if (cur(s).id === uid && s.hands[uid].length === 2) s.early = uid;
      else throw new RuleError("UNO deyishga hali erta");
      return;
    }
    if (a.type === "catch") {
      if (!s.uno || s.uno.said || s.uno.id === uid) throw new RuleError("Kech qoldingiz");
      return catchUno(s, uid);
    }
    if (cur(s).id !== uid) throw new RuleError("Navbat sizniki emas");
    if (s.four) {
      if (a.type !== "take" && a.type !== "challenge") throw new RuleError("Avval +4 ga javob bering");
      s.uno = null; // the window to catch a forgotten UNO is over
      return settleFour(s, a.type === "challenge", now);
    }
    if (a.type === "draw") {
      if (s.drawn) throw new RuleError("Karta oldingiz");
      if (s.uno?.id !== uid) s.uno = null;
      return draw(s, now);
    }
    if (a.type === "pass") {
      if (!s.drawn) throw new RuleError("Avval karta oling");
      log(s, { who: uid, what: "pass" });
      return setTurn(s, at(s, 1), now);
    }
    if (a.type === "play") {
      const card = String(a.card);
      if (!s.hands[uid].includes(card)) throw new RuleError("Bunday karta yo'q");
      if (s.drawn && card !== s.drawn) throw new RuleError("Faqat olgan kartangizni tashlay olasiz");
      if (!canPlay(card, top(s), s.color)) throw new RuleError("Bu karta tushmaydi");
      if (isWild(card) && !COLORS.includes(a.color as Color)) throw new RuleError("Rang tanlang");
      return play(s, card, a.color as Color, now);
    }
    throw new RuleError("Noma'lum yurish");
  },
  tick(s, now) {
    if (s.winner) return;
    const me = cur(s);
    if (!me.bot) me.missed = (me.missed ?? 0) + 1;
    // a late person only draws and passes; the computer plays properly
    if (isAuto(me)) return autoMove(s, now);
    if (s.uno?.id !== me.id) s.uno = null;
    if (s.four) return settleFour(s, false, now);
    if (!s.drawn) draw(s, now);
    if (cur(s).id === me.id) setTurn(s, at(s, 1), now);
  },
  view(s, uid) {
    const mine = cur(s).id === uid;
    return {
      hand: s.hands[uid] ?? [],
      seats: s.seats.map((p) => ({ id: p.id, name: p.name, bot: !!p.bot, away: !p.bot && isAuto(p), cards: s.hands[p.id].length })),
      top: top(s),
      color: s.color,
      dir: s.dir,
      turn: cur(s).id,
      drawn: mine ? s.drawn : null,
      four: s.four ? { by: s.four.by } : null,
      uno: s.uno,
      early: s.early === uid,
      deck: s.deck.length,
      events: s.events,
      winner: s.winner,
      points: s.points,
      hands: s.winner ? s.hands : undefined,
      deadline: s.deadline,
      total: TURN_MS,
    };
  },
  winners: (s) => (s.winner ? [s.winner] : null),
};

