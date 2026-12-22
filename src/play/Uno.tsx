import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { canPlay, isWild, type Card, type Color, type UnoEvent } from "@/modules/arcade/rules/uno";
import { me } from "./api";
import type { TableProps } from "./Room";
import { haptic } from "./tg";
import { Avatar, Back, Button, Sheet, Timer, attempt } from "./ui";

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
  points: number;
  deadline: number;
  total: number;
}

const COLOR: Record<Color, string> = { r: "#d8263a", y: "#f0b400", g: "#1f9d55", b: "#1f6fd1" };
const COLOR_NAME: Record<Color, string> = { r: "Qizil", y: "Sariq", g: "Yashil", b: "Ko'k" };

function Sign({ v }: { v: string }) {
  if (v === "S") return <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.500" /><path d="M6 18L18 6" /></svg>;
  if (v === "R") return <svg viewBox="0 0 24 24"><path d="M7 20V6M3 10l4-4 4 4M17 4v14M13 14l4 4 4-4" /></svg>;
  return <>{v === "D" ? "+2" : v === "F" ? "+4" : v === "W" ? "" : v}</>;
}

export function CardFace({ card, color }: { card: Card; color?: Color }) {
  const wild = isWild(card);
  const v = wild ? card : card[1];
  return (
    <span className={`card ${wild ? "wild" : ""} ${card[0] === "y" ? "light" : ""}`} style={wild ? (color ? { boxShadow: `0 0 0 4px ${COLOR[color]}` } : undefined) : { background: COLOR[card[0] as Color] }}>
      {wild && <i className="quad">{(["r", "y", "b", "g"] as Color[]).map((c) => <u key={c} style={{ background: COLOR[c] }} />)}</i>}
      {!wild && <small><Sign v={v} /></small>}
      <b><Sign v={v} /></b>
    </span>
  );
}

function eventText(e: UnoEvent | undefined, name: (id: string) => string): string {
  if (!e) return "";
  const who = e.who === me() ? "Siz" : name(e.who);
  const mine = e.who === me();
  switch (e.what) {
    case "draw": return `${who} ${e.count} ta karta ${mine ? "oldingiz" : "oldi"}`;
    case "pass": return `${who} ${mine ? "o'tkazdingiz" : "o'tkazdi"}`;
    case "uno": return `${who}: UNO!`;
    case "caught": return `${who} UNO ${mine ? "demadingiz" : "demadi"}, +2`;
    case "skip": return `${who} navbatdan ${mine ? "qoldingiz" : "qoldi"}`;
    case "challenge_ok": return `${name(e.on!)} aldagan ekan, +4`;
    case "challenge_bad": return `+4 to'g'ri edi, ${mine ? "sizga" : `${who}ga`} +6`;
    default: return "";
  }
}

export function UnoTable({ room, act, exit, watching }: TableProps) {
  const g = room.game as View;
  const [pick, setPick] = useState<Card | null>(null);
  /** the card shown on the pile before the server has answered */
  const [sent, setSent] = useState<{ card: Card; color: Color } | null>(null);
  const [width, setWidth] = useState(360);
  const handRef = useRef<HTMLDivElement>(null);
  const id = me();
  const myTurn = g.turn === id && !g.winner && !sent;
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

  const play = async (card: Card, color?: Color) => {
    setPick(null);
    setSent({ card, color: color ?? (card[0] as Color) });
    haptic.hit("medium");
    await attempt(act({ type: "play", card, color }));
    setSent(null);
  };
  const tap = (card: Card) => {
    if (!myTurn || g.four) return;
    if (!usable(card)) return haptic.end("error");
    if (isWild(card)) setPick(card);
    else void play(card);
  };
  const usable = (c: Card) => myTurn && !g.four && (g.drawn ? c === g.drawn : canPlay(c, g.top, g.color));

  const top = sent?.card ?? g.top;
  const color = sent?.color ?? g.color;
  const order = "rygbWF";
  const hand = g.hand.slice();
  if (sent) hand.splice(hand.indexOf(sent.card), 1);
  hand.sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]) || a.localeCompare(b));
  const w = 66;
  const step = hand.length > 1 ? Math.max(30, Math.min(w + 6, (width - 24 - w) / (hand.length - 1))) : w;

  const last = g.events[g.events.length - 1];
  const plays = g.events.filter((e) => e.what === "play");
  const under = sent ? g.top : plays.at(-2)?.card; // stays visible while the new card lands
  // our own card has already flown while the server was answering
  const confirmed = !sent && plays.at(-1)?.who === id;
  const others = g.seats.length > 1 ? rotate(g.seats, id) : g.seats;
  const sayUno = (g.uno?.id === id && !g.uno.said) || (myTurn && hand.length === 2 && !g.early && !g.four && hand.some(usable));
  const guilty = g.uno && !g.uno.said && g.uno.id !== id && !watching ? g.uno.id : null;

  return (
    <main className="uno-table">
      <Back onBack={exit} dark />
      <ul className={`rivals ${others.length > 4 ? "many" : ""}`}>
        {others.map((s) => (
          <li key={s.id} className={`${g.turn === s.id && !g.winner ? "on" : ""} ${s.away ? "away" : ""}`}>
            <Avatar id={s.id} name={s.name} size={44} />
            <em key={s.cards}>{s.cards}</em>
            <span>{s.name}</span>
          </li>
        ))}
      </ul>
      <section className="middle">
        <p className="say" key={last?.n}>{eventText(last, name)}</p>
        <div className="piles" style={{ ["--c" as string]: COLOR[color] }}>
          <button className={`deck ${myTurn && !g.drawn && !g.four ? "can" : ""}`} disabled={!myTurn || !!g.drawn || !!g.four} onClick={() => (haptic.tap(), attempt(act({ type: "draw" })))} aria-label="Karta olish"><span className="card backside" /></button>
          <div className="stack">
            {under && <CardFace card={under} />}
            <div className={`pile ${sent || plays.at(-1)?.who === id ? "mine" : ""} ${confirmed ? "still" : ""}`} key={`${top}${sent ? "s" : plays.at(-1)?.n ?? 0}`}><CardFace card={top} color={color} /></div>
          </div>
          <svg className={`dir ${g.dir < 0 ? "left" : ""}`} viewBox="0 0 24 24" aria-hidden><path d="M4 12a8 8 0 0 1 14-5l2 2M20 4v5h-5" /></svg>
        </div>
        <p className="turn">{g.winner ? "" : watching ? `Tomosha qilyapsiz, navbat: ${name(g.turn)}` : myTurn ? (g.drawn ? "Shu kartani tashlaysizmi?" : hand.some(usable) ? "Navbat sizda" : "Mos karta yo'q, karta oling") : `Navbat: ${g.turn === id ? "siz" : name(g.turn)}`}</p>
        <Timer deadline={g.winner ? 0 : g.deadline} total={g.total} />
      </section>
      <div className="calls">
        {sayUno && <button className="shout" onClick={() => (haptic.hit("heavy"), attempt(act({ type: "uno" })))}>UNO!</button>}
        {guilty && <button className="shout catch" onClick={() => (haptic.hit("heavy"), attempt(act({ type: "catch" })))}>{name(guilty)} UNO demadi!</button>}
        {myTurn && g.drawn && <Button kind="soft" onClick={() => attempt(act({ type: "pass" }))}>O'tkazish</Button>}
      </div>
      <div className="hand" ref={handRef}>
        <div style={{ width: hand.length ? step * (hand.length - 1) + w : 0 }}>
          {hand.map((c, i) => (
            <button key={`${c}${hand.slice(0, i).filter((x) => x === c).length}`} className={usable(c) ? "ok" : ""} style={{ transform: `translateX(${i * step}px)` }} onClick={() => tap(c)} aria-label={c}>
              <CardFace card={c} />
            </button>
          ))}
        </div>
      </div>
      {pick && (
        <Sheet title="Rangni tanlang" onClose={() => setPick(null)}>
          <div className="colors">
            {(Object.keys(COLOR) as Color[]).map((c) => <button key={c} style={{ background: COLOR[c] }} onClick={() => play(pick, c)}>{COLOR_NAME[c]}</button>)}
          </div>
        </Sheet>
      )}
      {myTurn && g.four && (
        <Sheet title={`${name(g.four.by)} +4 tashladi`}>
          <p className="hint">Unda shu rangdagi karta bor edi deb o'ylasangiz, tekshiring: aldagan bo'lsa 4 tani o'zi oladi, bo'lmasa siz 6 ta olasiz.</p>
          <div className="row">
            <Button kind="soft" onClick={() => attempt(act({ type: "challenge" }))}>Ishonmayman</Button>
            <Button onClick={() => attempt(act({ type: "take" }))}>4 ta olaman</Button>
          </div>
        </Sheet>
      )}
    </main>
  );
}

/** The other players in turn order, starting after you. */
function rotate<T extends { id: string }>(seats: T[], id: string): T[] {
  const i = seats.findIndex((s) => s.id === id);
  return i < 0 ? seats : [...seats.slice(i + 1), ...seats.slice(0, i)];
}
