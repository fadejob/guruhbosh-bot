import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { MAPS, type Kind, type MapId } from "@/modules/arcade/rules/maps";
import { DIE_MS, GOAL, HOP_MS, MAP_IDS, SLIDE_MS, type TrailView } from "@/modules/arcade/rules/trail";
import { me } from "./api";
import { Icon } from "./icons";
import type { TableProps } from "./Room";
import { haptic } from "./tg";
import { Back, Button, Timer, attempt, useTint } from "./ui";

const W = 702; // size of the board picture
const H = 936;
const TOP = 96; // kept free for the players above and the die below
const LOW = 178;

export const MAP: Record<MapId, { name: string; event: string; ask: string; rule: string }> = {
  ipak: { name: "Ipak yo'li", event: "Uchta sandiq", ask: "Bittasini oching: ichida +5, +3 yoki -2", rule: "Uchta sandiqdan birini ochasiz: +5, +3 yoki -2" },
  dengiz: { name: "Dengiz yo'li", event: "Shamol turdi", ask: "Tavakkal qilasizmi?", rule: "Yelkanni ochsangiz +6 yoki -3, langar tashlasangiz +1" },
  shahar: { name: "Tungi shahar", event: "Metro bekati", ask: "Tez borasizmi yoki piyodami?", rule: "Metro keyingi bekatga eltadi, lekin bir navbat kutasiz. Piyoda +2" },
  tog: { name: "Tog' dovoni", event: "Qor ko'chkisi", ask: "Kimni pastga tushiramiz?", rule: "Ko'chki tanlangan raqibni 4 katak tushiradi yoki o'zingiz +3 ko'tarilasiz" },
  oy: { name: "Oy", event: "Portal ochildi", ask: "Kim bilan joy almashasiz?", rule: "Istalgan raqib bilan joy almashasiz yoki +2 uchasiz" },
};
const SAID: Record<Kind, string> = { fwd: "+3", back: "-3", again: "Yana tashlaydi", stop: "Bir navbat kutadi", event: "?", up: "Ko'prik", down: "Jar" };
const file = (name: string) => `/play/trail/${name}.webp`;
const Pawn = ({ seat }: { seat: number }) => <img className="mini" src={file(`p${seat}`)} alt="" />;

/** The boards to choose from, for the host. */
export function Maps({ value, onPick }: { value: string; onPick?: (id: string) => void }) {
  return (
    <div className="maps">
      {MAP_IDS.map((id) => <button key={id} disabled={!onPick} className={id === value ? "on" : ""} aria-pressed={id === value} aria-label={MAP[id].name} onClick={() => (haptic.tap(), onPick?.(id))}><img src={file(`${id}-s`)} alt="" /></button>)}
    </div>
  );
}

/** What every square does. */
export function Squares({ map, onClose }: { map: MapId; onClose: () => void }) {
  const rows: [string, string, string, string][] = [
    ["fwd", "+3", "3 katak oldinga", ""],
    ["back", "-3", "3 katak orqaga", ""],
    ["again", "6", "Yana bir marta tashlaysiz", "6 tushganda ham, ketma-ket ko'pi bilan ikki marta"],
    ["stop", "II", "Bir navbat kutasiz", ""],
    ["event", "?", MAP[map].event, MAP[map].rule],
    ["up", "↑", "Ko'prik", "Yashil strelka bo'ylab oldinga o'tasiz"],
    ["down", "↓", "Jar", "Qizil strelka bo'ylab orqaga tushasiz"],
    ["goal", `${GOAL}`, "Marraga aniq tushiladi", "Ortiqcha ochko orqaga qaytaradi"],
  ];
  return (
    <section className="squares" role="dialog" aria-label="Kataklar">
      <h2>Kataklar</h2>
      <ul>
        {rows.map(([kind, sign, title, note]) => <li key={kind}><i className={`k-${kind}`}>{sign}</i><span><b>{title}</b>{note && <small>{note}</small>}</span></li>)}
        <li><Pawn seat={2} /><span><b>Raqibni surish</b><small>Ustiga tushsangiz, u 3 katak orqaga ketadi</small></span></li>
      </ul>
      <Button onClick={onClose}>Tushunarli</Button>
    </section>
  );
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function TrailTable({ room, act, exit, watching }: TableProps) {
  const g = room.game as TrailView;
  const { pts } = MAPS[g.map];
  useTint("#0b0c0e");
  const view = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const pawns = useRef<(HTMLImageElement | null)[]>([]);
  const [size, setSize] = useState({ w: 390, h: 700 });
  const [shown, setShown] = useState(g.at); // where the pawns stand on the screen
  const [focus, setFocus] = useState(g.at[g.turn]);
  const [slide, setSlide] = useState(false);
  const [die, setDie] = useState(g.last?.die || 6);
  const [rolling, setRolling] = useState(0); // when the die was thrown
  const [busy, setBusy] = useState(false); // a turn is being acted out
  const [said, setSaid] = useState<{ cell: number; kind: Kind } | null>(null);
  const [whole, setWhole] = useState(false);
  const [help, setHelp] = useState(false);
  const [pan, setPan] = useState<{ x: number; y: number } | null>(null);

  useLayoutEffect(() => {
    const el = view.current!;
    const fit = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // act out the newest step: the die, the hops, then whatever the square did
  const n = g.last?.n ?? 0;
  const seen = useRef(n);
  useEffect(() => {
    const st = g.last;
    if (!st || st.n === seen.current) {
      seen.current = n;
      setShown(g.at);
      setFocus(g.at[g.turn]);
      setBusy(false);
      setRolling(0);
      setSaid(null);
      return;
    }
    seen.current = st.n;
    let live = true;
    let spin = 0;
    const at = g.at.slice();
    for (const m of [...st.moves].reverse()) at[m.seat] = m.path[0];
    const stand = (cell: number) => (setFocus(cell), setPan(null));
    (async () => {
      setBusy(true);
      setSaid(null);
      setShown(at.slice());
      stand(at[st.seat]);
      if (st.die) {
        const began = rolling || Date.now();
        setRolling(began);
        spin = window.setInterval(() => setDie(1 + Math.floor(Math.random() * 6)), 90);
        await pause(Math.max(200, DIE_MS - (Date.now() - began)));
        clearInterval(spin);
        if (!live) return;
        setDie(st.die);
        setRolling(0);
        haptic.hit("medium");
        await pause(120);
      }
      for (const m of st.moves) {
        if (!live) return;
        setSlide(!m.walk);
        for (const cell of m.walk ? m.path.slice(1) : m.path.slice(-1)) {
          if (!live) return;
          at[m.seat] = cell;
          setShown(at.slice());
          stand(cell);
          if (m.walk) pawns.current[m.seat]?.animate?.([{ transform: "none" }, { transform: "translateY(-20px)" }, { transform: "none" }], { duration: HOP_MS - 20 });
          await pause(m.walk ? HOP_MS : SLIDE_MS);
        }
        if (!live) return;
        if (m.walk && st.what) {
          setSaid({ cell: at[st.seat], kind: st.what });
          haptic.hit(st.what === "back" || st.what === "down" ? "heavy" : "light");
          await pause(320);
        }
      }
      if (!live) return;
      await pause(250);
      if (!live) return;
      setSaid(null);
      setBusy(false);
      stand(g.at[g.turn]);
    })();
    return () => {
      live = false;
      clearInterval(spin);
    };
    // the step number says everything: other changes of the table do not replay it
  }, [n]);

  // ---- camera ----
  const k = whole ? Math.min(size.w / W, (size.h - TOP - LOW) / H) : Math.max(1, size.w / W);
  const keep = (x: number, y: number) => ({
    x: whole ? (size.w - W * k) / 2 : Math.min(0, Math.max(size.w - W * k, x)),
    y: whole ? TOP + (size.h - TOP - LOW - H * k) / 2 : Math.min(TOP, Math.max(size.h - LOW - H * k, y)),
  });
  const [fx, fy] = pts[focus - 1];
  const eye = keep(pan?.x ?? size.w / 2 - fx * k, pan?.y ?? (size.h + TOP - LOW) / 2 - fy * k);
  const place = (p: { x: number; y: number }) => `translate3d(${p.x}px, ${p.y}px, 0) scale(${k})`;
  const drag = useRef<{ x: number; y: number; from: { x: number; y: number }; to: { x: number; y: number } | null } | null>(null);
  const down = (e: PointerEvent) => {
    if (whole) return;
    drag.current = { x: e.clientX, y: e.clientY, from: eye, to: null };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || !world.current) return;
    d.to = keep(d.from.x + e.clientX - d.x, d.from.y + e.clientY - d.y);
    world.current.style.transition = "none";
    world.current.style.transform = place(d.to);
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (world.current) world.current.style.transition = "";
    if (d?.to) setPan(d.to);
  };

  // ---- what to say ----
  const mine = !watching && !g.over && g.seats[g.turn].id === me();
  const nameOf = (i: number) => (g.seats[i].id === me() ? "Siz" : g.seats[i].name);
  const st = g.last;
  const choosing = !busy && !g.over && !!g.options;
  const left = GOAL - g.at[g.turn];
  let title = "";
  let note = "";
  if (rolling || (busy && st)) {
    title = rolling && !busy ? "Siz" : nameOf(st!.seat);
    note = rolling ? "Tosh aylanyapti" : st!.text || `${st!.die} tushdi`;
  } else if (g.over) title = "Marra!";
  else if (choosing) [title, note] = mine ? [MAP[g.map].event, MAP[g.map].ask] : [nameOf(g.turn), "Tanlayapti"];
  else if (mine) [title, note] = left <= 6 ? [`Marraga ${left} qoldi`, "Oshib ketsa, orqaga qaytasiz"] : ["Navbat sizda", "6 tushsa, yana tashlaysiz"];
  else [title, note] = [nameOf(g.turn), "Tosh tashlaydi"];

  const roll = async () => {
    setRolling(Date.now());
    haptic.hit("light");
    if (!(await attempt(act({ type: "roll" })))) setRolling(0);
  };
  const same = (i: number) => shown.map((c, j) => ({ c, j })).filter((o) => o.c === shown[i]).map((o) => o.j);

  return (
    <main className="trail">
      <Back onBack={exit} />
      <div className="sight" ref={view} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <div className="world" ref={world} style={{ transform: place(eye), backgroundImage: `url(${file(`${g.map}-s`)})` }}>
          <img className="ground" src={file(g.map)} alt={`${MAP[g.map].name} taxtasi`} draggable={false} />
          {!g.over && <i className="spot" style={{ transform: `translate3d(${pts[shown[g.turn] - 1][0]}px, ${pts[shown[g.turn] - 1][1]}px, 0)` }} />}
          {g.seats.map((s, i) => {
            const here = same(i);
            const nth = here.indexOf(i) - (here.length - 1) / 2;
            const [x, y] = pts[shown[i] - 1];
            return <span key={s.id} className={`pawn ${slide ? "slide" : ""}`} style={{ transform: `translate3d(${x + nth * 22}px, ${y + nth * 6}px, 0)`, zIndex: Math.round(y + nth * 6) }}><img ref={(el) => void (pawns.current[i] = el)} src={file(`p${i}`)} alt={s.name} draggable={false} /></span>;
          })}
          {said && <b className={`said k-${said.kind}`} style={{ left: pts[said.cell - 1][0], top: pts[said.cell - 1][1] }}>{SAID[said.kind]}</b>}
        </div>
      </div>
      <ul className="runners" style={{ gridTemplateColumns: `repeat(${g.seats.length}, minmax(0, 1fr))` }}>
        {g.seats.map((s, i) => (
          <li key={s.id} className={`${i === g.turn && !g.over ? "on" : ""} ${s.away ? "away" : ""}`}>
            <span className="row"><Pawn seat={i} /><strong>{shown[i]}</strong></span>
            <span className="who">{nameOf(i)}{g.waits[i] ? ", kutadi" : ""}</span>
            <u><i style={{ transform: `scaleX(${shown[i] / GOAL})` }} /></u>
          </li>
        ))}
      </ul>
      {!(choosing && mine) && <div className={`tools ${whole ? "flat" : ""}`}>
        <button onClick={() => (haptic.tap(), setPan(null), setWhole(!whole))} aria-pressed={whole} aria-label="Butun taxta"><Icon name="fit" size={22} /></button>
        <button onClick={() => (haptic.tap(), setHelp(true))} aria-label="Kataklar nima qiladi">?</button>
      </div>}
      <div className={`dock ${choosing && mine ? "ask" : ""}`}>
        <img className={`die ${rolling ? "spin" : ""}`} src={file(`d${die}`)} alt={`Tosh: ${die}`} draggable={false} />
        <div role="status"><h2>{title}</h2><p>{note}</p></div>
        {choosing && mine && (
          <div className={`picks ${g.map}`}>
            {g.options!.map((o) => <button key={o.id} onClick={() => (haptic.hit("light"), attempt(act({ type: "pick", id: o.id })))}>{g.map === "ipak" && <img src={file("chest")} alt="" />}{o.label}</button>)}
          </div>
        )}
        {mine && !choosing && !busy && <Button disabled={!!rolling} onClick={roll}>Tashlash</Button>}
        {!busy && !g.over && <Timer deadline={g.deadline} total={g.total} />}
      </div>
      {help && <Squares map={g.map} onClose={() => setHelp(false)} />}
    </main>
  );
}
