import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { canPlay, isWild, type Card, type Color, type UnoEvent } from "@/modules/arcade/rules/uno";
import { me } from "./api";
import { COLOR, COLOR_NAME, CardBack, CardFace, Tiny } from "./Card";
import { Icon } from "./icons";
import type { TableProps } from "./Room";
import { haptic } from "./tg";
import { Back, Plate, Seconds, Timer, attempt, useTint } from "./ui";

interface View {
  hand: Card[];
  seats: { id: string; name: string; bot: boolean; away: boolean; cards: number }[];
  top: Card;
  color: Color;
  dir: 1 | -1;
  turn: string;
  drawn: Card | null;
  four: { by: string } | null;
  uno: { id: string; said: boolean } | null;
  early: boolean;
  events: UnoEvent[];
  winner: string | null;
  deadline: number;
  total: number;
}
const TABLE: Record<Color, string> = { r: "#a30f26", y: "#a87408", g: "#0f6b3d", b: "#164c97" };
const TINT: Record<Color, string> = { r: "#5a0a16", y: "#5e4106", g: "#083d23", b: "#0c2a55" };

/** Only what cannot be seen on the table itself. */
function eventText(e: UnoEvent | undefined, name: (id: string) => string): string {
  if (!e) return "";
  const mine = e.who === me();
  const who = mine ? "Siz" : name(e.who);
  switch (e.what) {
    case "draw": return (e.count ?? 1) > 1 ? `${who} ${e.count} ta karta ${mine ? "oldingiz" : "oldi"}` : "";
    case "caught": return `${who} UNO ${mine ? "demadingiz" : "demadi"}: +2`;
    case "skip": return `${who} navbatsiz ${mine ? "qoldingiz" : "qoldi"}`;
    case "challenge_ok": return `${name(e.on!)} aldagan ekan: +4`;
    case "challenge_bad": return `Aldamagan ekan, ${mine ? "sizga" : `${who}ga`} +6`;
    default: return "";
  }
}

/** The card on the pile arrives from where it was thrown. */
function throwFrom(pile: HTMLElement | null | undefined, from: DOMRect | null | undefined) {
  if (!pile?.animate || !from) return;
  const to = pile.getBoundingClientRect();
  const dx = from.left + from.width / 2 - to.left - to.width / 2;
  const dy = from.top + from.height / 2 - to.top - to.height / 2;
  pile.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${from.width / to.width}) rotate(-16deg)` }, { transform: "none" }], { duration: 280, easing: "cubic-bezier(.2,.75,.3,1)" });
}
/** Card backs go from the deck to whoever draws. */
function dealTo(layer: HTMLElement | null, deck: DOMRect | undefined, to: DOMRect | undefined, count: number) {
  if (!layer?.animate || !deck || !to) return;
  const base = layer.getBoundingClientRect();
  for (let i = 0; i < Math.min(count, 6); i++) {
    const el = document.createElement("i");
    el.className = "back-side";
    el.style.cssText = `left:${deck.left - base.left}px;top:${deck.top - base.top}px;width:${deck.width}px;height:${deck.height}px`;
    layer.append(el);
    const dx = to.left + to.width / 2 - deck.left - deck.width / 2;
    const dy = to.top + to.height / 2 - deck.top - deck.height / 2;
    el.animate([{ transform: "none", opacity: 1 }, { transform: `translate(${dx}px, ${dy}px) scale(.4) rotate(12deg)`, opacity: 0.6 }], { duration: 300, delay: i * 90, easing: "ease-in-out", fill: "backwards" }).onfinish = () => el.remove();
  }
}

export function UnoTable({ room, act, exit, watching }: TableProps) {
  const g = room.game as View;
  const [pick, setPick] = useState<Card | null>(null);
  /** the card shown on the pile before the server has answered */
  const [sent, setSent] = useState<{ card: Card; color: Color } | null>(null);
  const [asked, setAsked] = useState(false); // drawing or answering a +4: waiting for the server
  const [called, setCalled] = useState(""); // UNO was pressed in this position
  const [width, setWidth] = useState(360);
  const handRef = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLElement>(null);
  const flights = useRef<HTMLDivElement>(null);
  const tapped = useRef<DOMRect | null>(null); // where the thrown card lay in the hand
  const flown = useRef(false); // our card is already on the pile, the server's answer must not throw it again
  const seen = useRef<number | null>(null);
  const [dealt, setDealt] = useState(false); // after the first deal new cards come without a queue
  const id = me();
  const myTurn = g.turn === id && !g.winner && !sent && !watching;
  const name = (x: string) => g.seats.find((s) => s.id === x)?.name ?? "?";

  useLayoutEffect(() => {
    const fit = () => setWidth(handRef.current?.clientWidth ?? 360);
    fit();
    addEventListener("resize", fit);
    return () => removeEventListener("resize", fit);
  }, []);
  useEffect(() => {
    if (myTurn) haptic.hit("light");
  }, [myTurn]);

  const box = (q: string) => root.current?.querySelector(q)?.getBoundingClientRect();
  const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  useEffect(() => {
    const t = setTimeout(() => setDealt(true), 900);
    return () => clearTimeout(t);
  }, []);
  useLayoutEffect(() => {
    if (!sent || calm()) return;
    flown.current = true;
    throwFrom(root.current?.querySelector<HTMLElement>(".pile"), tapped.current);
  }, [sent]);
  const newest = g.events.at(-1)?.n ?? 0;
  useLayoutEffect(() => {
    const from = seen.current;
    seen.current = newest;
    if (from === null || calm()) return;
    for (const e of g.events.filter((x) => x.n > from)) {
      const seat = e.who === id ? ".hand" : `[data-seat="${e.who}"] .plate`;
      if (e.what === "play") {
        if (e.who === id && flown.current) flown.current = false;
        else throwFrom(root.current?.querySelector<HTMLElement>(".pile"), (e.who === id && tapped.current) || box(seat));
        if (e.who === id) tapped.current = null;
      } else if (e.what === "draw") dealTo(flights.current, box(".deck"), box(seat), e.count ?? 1);
    }
  }, [newest]);

  const send = async (action: object) => {
    setAsked(true);
    await attempt(act(action));
    setAsked(false);
  };
  const play = async (card: Card, color?: Color) => {
    setPick(null);
    if (room.local) return haptic.hit("medium"), void (await attempt(act({ type: "play", card, color }))); // the answer is already here
    setSent({ card, color: color ?? (card[0] as Color) });
    haptic.hit("medium");
    if (!(await attempt(act({ type: "play", card, color })))) flown.current = false;
    setSent(null);
  };
  const usable = (c: Card) => myTurn && !g.four && (g.drawn ? c === g.drawn : canPlay(c, g.top, g.color));
  const tap = (card: Card, el?: Element | null) => {
    if (!myTurn || g.four || asked) return;
    if (!usable(card)) return haptic.end("error");
    tapped.current = el?.getBoundingClientRect() ?? null;
    if (isWild(card)) setPick(card);
    else void play(card);
  };

  const top = sent?.card ?? g.top;
  const color = sent?.color ?? g.color;
  useTint(TINT[color]);
  const order = "bygrWF";
  const hand = g.hand.slice();
  if (sent && hand.includes(sent.card)) hand.splice(hand.indexOf(sent.card), 1);
  hand.sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]) || a.localeCompare(b));
  const w = 84;
  const step = hand.length > 1 ? Math.max(30, Math.min(w + 6, (width - 28 - w) / (hand.length - 1))) : w;
  const lean = (i: number) => (hand.length > 1 && hand.length < 12 ? (i / (hand.length - 1) - 0.5) * 12 : 0);
  const anyUsable = hand.some(usable);

  const last = g.events[g.events.length - 1];
  const plays = g.events.filter((e) => e.what === "play");
  const lastPlay = plays.at(-1);
  const before = sent ? [plays.at(-1)?.card, plays.at(-2)?.card] : [plays.at(-2)?.card, plays.at(-3)?.card];
  const others = rotate(g.seats, id);
  const spot = `${hand.length}:${g.turn}:${g.top}`;
  const sayUno = !watching && called !== spot && ((g.uno?.id === id && !g.uno.said) || (myTurn && hand.length === 2 && !g.early && !g.four && anyUsable));
  const guilty = g.uno && !g.uno.said && g.uno.id !== id && !watching && called !== `catch${spot}` ? g.uno.id : null;
  const call = async (type: "uno" | "catch", mark: string) => {
    haptic.hit("heavy");
    setCalled(mark);
    if (!(await attempt(act({ type })))) setCalled("");
  };

  const headline = g.winner ? "" : sent ? "" : myTurn ? (g.drawn ? "Shuni tashlaysizmi?" : anyUsable || g.four ? "Navbat sizda" : "Karta oling") : name(g.turn);
  const uno = g.events.findLast((e) => e.what === "uno");
  return (
    <main className="uno-table" ref={root} style={{ backgroundColor: TABLE[color] }}>
      <Back onBack={exit} />
      <ul className={`rivals ${others.length > 4 ? "many" : ""}`}>
        {others.map((s) => (
          <li key={s.id} data-seat={s.id} className={`${g.turn === s.id && !g.winner ? "on" : ""} ${s.away ? "away" : ""}`}>
            <span className="row"><Plate id={s.id} name={s.name} size={34} /><strong key={s.cards} className={`pop ${s.cards === 1 ? "one" : ""}`}>{s.cards}</strong></span>
            <span className="who">{s.name}</span>
            {others.length <= 4 && <Tiny count={s.cards} />}
          </li>
        ))}
      </ul>
      <section className="middle">
        <div className="deck-side">
          <span className={`dir ${g.dir < 0 ? "left" : ""}`} aria-label={g.dir < 0 ? "Navbat orqaga" : "Navbat oldinga"}><Icon name="turn" size={26} /></span>
          <button className={`deck ${myTurn && !g.drawn && !g.four ? "can" : ""} ${myTurn && !g.drawn && !g.four && !anyUsable ? "must" : ""}`} disabled={!myTurn || !!g.drawn || !!g.four || asked} onClick={() => (haptic.tap(), void send({ type: "draw" }))} aria-label="Karta olish"><CardBack /><CardBack /></button>
        </div>
        <div className="stack">
          {before.map((c, i) => c && <span key={i} className={`under u${i}`}><CardFace card={c} /></span>)}
          <div className="pile" key={`${top}${sent ? "s" : lastPlay?.n ?? 0}`}><CardFace card={top} color={isWild(top) ? color : undefined} /></div>
        </div>
      </section>
      <section className="turn">
        <h2>{headline}</h2>
        <strong>{!g.winner && <Seconds deadline={g.deadline} />}</strong>
        <Timer deadline={g.winner ? 0 : g.deadline} total={g.total} />
        <p key={last?.n} className="news">{eventText(last, name)}</p>
      </section>
      <div className={`hand ${myTurn && !g.four ? "turn-now" : ""}`} ref={handRef}>
        <div style={{ width: hand.length ? step * (hand.length - 1) + w : 0 }}>
          {hand.map((c, i) => (
            <button key={`${c}${hand.slice(0, i).filter((x) => x === c).length}`} className={usable(c) ? "ok" : ""} style={{ transform: `translateX(${i * step}px) rotate(${lean(i)}deg)`, animationDelay: dealt ? "180ms" : `${i * 60}ms` }} onClick={(e) => tap(c, e.currentTarget)} aria-label={c}>
              <CardFace card={c} />
            </button>
          ))}
        </div>
      </div>
      {(sayUno || guilty || (myTurn && g.drawn)) && (
        <div className="calls">
          {sayUno && <button className="shout" onClick={() => void call("uno", spot)}>UNO!</button>}
          {guilty && <button className="shout catch" onClick={() => void call("catch", `catch${spot}`)}><Icon name="hand" size={22} />{name(guilty)}ni tut</button>}
          {myTurn && g.drawn && <button className="shout quiet" disabled={asked} onClick={() => void send({ type: "pass" })}>Yo'q</button>}
          {myTurn && g.drawn && <button className="shout" disabled={asked} onClick={() => tap(g.drawn!, handRef.current?.querySelector(".ok"))}>Tashlash</button>}
        </div>
      )}
      <div className="flights" ref={flights} aria-hidden />
      {uno && <b key={uno.n} className="stamp" aria-hidden>UNO!</b>}
      {pick && <ColorPick hand={hand} onPick={(c) => void play(pick, c)} onClose={() => setPick(null)} />}
      {myTurn && g.four && <Four by={g.four.by} name={name(g.four.by)} deadline={g.deadline} busy={asked} onAnswer={(type) => send({ type })} />}
    </main>
  );
}

/** The whole screen becomes the choice: four wedges, each with the cards of that colour you hold. */
function ColorPick({ hand, onPick, onClose }: { hand: Card[]; onPick: (c: Color) => void; onClose: () => void }) {
  return (
    <section className="wedges" role="dialog" aria-label="Rangni tanlang">
      {(["r", "b", "y", "g"] as Color[]).map((c) => {
        const mine = hand.filter((x) => x[0] === c);
        return (
          <button key={c} className={c} style={{ backgroundColor: COLOR[c] }} onClick={() => onPick(c)}>
            <span>
              <b>{COLOR_NAME[c]}</b>
              <span className="have">{mine.slice(0, 2).map((x, i) => <CardFace key={i} card={x} />)}</span>
            </span>
          </button>
        );
      })}
      <button className="hub" onClick={onClose}><b>Qaysi rang?</b><small>qaytish</small></button>
    </section>
  );
}

function Four({ by, name, deadline, busy, onAnswer }: { by: string; name: string; deadline: number; busy: boolean; onAnswer: (a: "challenge" | "take") => Promise<void> }) {
  return (
    <section className="four" role="dialog" aria-label={`${name} +4 tashladi`}>
      <header>
        <CardFace card="F" />
        <div>
          <Plate id={by} name={name} size={54} />
          <h2>{name} +4 tashladi</h2>
          <p><Seconds deadline={deadline} words /></p>
        </div>
      </header>
      <div className="pair">
        <button className="choice light" disabled={busy} onClick={() => void onAnswer("challenge")}>
          <b>Tekshiraman</b>
          <span>Aldagan bo'lsa, unga +4</span>
          <span>Aldamagan bo'lsa, sizga +6</span>
        </button>
        <button className="choice" disabled={busy} onClick={() => void onAnswer("take")}>
          <b>Olaman</b>
          <span>Sizga +4</span>
        </button>
      </div>
    </section>
  );
}

/** The other players in turn order, starting after you. */
function rotate<T extends { id: string }>(seats: T[], id: string): T[] {
  const i = seats.findIndex((s) => s.id === id);
  return i < 0 ? seats : [...seats.slice(i + 1), ...seats.slice(0, i)];
}
