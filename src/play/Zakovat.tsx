"use client";
/**
 * Zakovat: the round table of the TV game. The spinning top picks a sector nobody has played, the question is read for
 * 20 seconds, then the four options come for 25 more. Right answers are never shown here; they come out in the group.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ANSWER_MS, LAND_MS, QUESTION_MS, READ_MS, TURN_MS, hopsBetween, type ZkView } from "@/modules/zakovat/view";
import { arrowAt, pushMs, sectorAt, spinTarget, type Push } from "./spin";
import { Back, Button, toast, useTint } from "./ui";
import { haptic } from "./tg";

export interface ZkSource {
  load(): Promise<ZkView>;
  spin(): Promise<ZkView>;
  answer(choice: number): Promise<ZkView>;
}

const STUDIO = "#0a0d12";
const LETTERS = ["A", "B", "C", "D"];
const WEEKDAYS = ["yakshanba", "dushanba", "seshanba", "chorshanba", "payshanba", "juma", "shanba"];

/** "2 kun 5 soat", "3 soat 12 daqiqa", "40 daqiqa" (pure). */
export function untilText(ms: number): string {
  const m = Math.max(1, Math.ceil(ms / 60_000));
  const [d, h, min] = [Math.floor(m / 1440), Math.floor((m % 1440) / 60), m % 60];
  if (d) return h ? `${d} kun ${h} soat` : `${d} kun`;
  if (h) return min ? `${h} soat ${min} daqiqa` : `${h} soat`;
  return `${min} daqiqa`;
}
const dayTime = (t: number) => {
  const d = new Date(t);
  return `${WEEKDAYS[d.getDay()]} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/**
 * Server clock minus this phone's, measured the moment each answer arrives. Measured later (on a render, or by a screen that
 * opens seconds after the answer came) it would be off by however long the answer had waited.
 */
const skews = new WeakMap<ZkView, number>();
const stamp = (v: ZkView) => (skews.set(v, v.now - Date.now()), v);
const useSkew = (view: ZkView | null) => (view && skews.get(view)) ?? 0;

/** Every answer from the server is stamped on arrival. */
function stamped(source: ZkSource): ZkSource {
  return { load: () => source.load().then(stamp), spin: () => source.spin().then(stamp), answer: (c) => source.answer(c).then(stamp) };
}

/** The server's time, ticking, so every countdown agrees with the server. */
function useNow(view: ZkView | null, every = 250) {
  const skew = useRef(0);
  skew.current = useSkew(view);
  const [now, setNow] = useState(() => Date.now() + skew.current);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() + skew.current), every);
    return () => clearInterval(id);
  }, [every]);
  return now;
}

type Phase = "idle" | "turning" | "hopping" | "landed";
/** The preview page can freeze a push at any moment. */
export interface Still {
  stopAt: number;
  n: number;
  at: number;
}

export function Zakovat({ source: raw, onExit, still }: { source: ZkSource; onExit: () => void; still?: Still }) {
  const source = useMemo(() => stamped(raw), [raw]);
  const [view, setView] = useState<ZkView | null>(null);
  const [angle, setAngle] = useState(0); // where the arrow rests; it only ever turns forward
  const [push, setPush] = useState<Push | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  useTint(STUDIO);

  const load = useCallback(() => source.load().then(setView, (e) => toast((e as Error).message)), [source]);
  useEffect(() => void load(), [load]);

  const aim = (from: number, stopAt: number, n: number, total: number): Push => ({ from, to: spinTarget(from, stopAt, total), stopAt, n, hops: hopsBetween(stopAt, n, total), total });

  useEffect(() => {
    if (!still || !view || push) return;
    const p = aim(0, still.stopAt, still.n, view.total);
    setPush(p);
    setPhase(still.at >= pushMs(p) ? "landed" : still.at >= TURN_MS ? "hopping" : "turning");
  }, [still, view, push]);

  const spin = async () => {
    try {
      const v = await source.spin();
      const q = v.current;
      if (!q) return setView(v);
      haptic.hit("medium");
      setPush(aim(angle, q.stopAt, q.n, v.total));
      setPhase("turning");
      setView(v);
    } catch (e) {
      haptic.end("error");
      toast((e as Error).message);
    }
  };

  const hopping = useCallback(() => setPhase("hopping"), []);
  const stopped = useCallback((at: number) => {
    setAngle(at);
    setPhase("landed");
    haptic.end("success");
    setTimeout(() => setPhase("idle"), LAND_MS);
  }, []);

  const q = view?.current;
  const asking = !!q && q.choice === null && phase === "idle" && !still;
  return (
    <main className="zk">
      <Back onBack={onExit} />
      {!view ? (
        <div className="zk-wait" aria-busy="true" />
      ) : asking ? (
        <Question view={view} source={source} onView={setView} onDone={load} />
      ) : (
        <Table view={view} angle={angle} push={phase === "idle" ? null : push} phase={phase} still={still?.at} onHop={hopping} onStop={stopped} onSpin={spin} />
      )}
    </main>
  );
}

// ---- the table ----
interface WheelMotion {
  angle: number;
  push: Push | null;
  phase: Phase;
  still?: number;
  onHop: () => void;
  onStop: (angle: number) => void;
}

function Table({ view: real, onSpin, ...motion }: WheelMotion & { view: ZkView; onSpin: () => Promise<void> }) {
  const { push, phase } = motion;
  const now = useNow(real, 30_000);
  // until the arrow has stopped, the table looks as it did before the push: nothing gives the sector away
  const view = push ? { ...real, taken: real.taken.filter((n) => n !== push.n), mine: real.mine.filter((n) => n !== push.n) } : real;
  const free = view.total - view.taken.length;
  const left = Math.max(0, view.quota - view.mine.length);
  const open = view.state === "open";

  let note: string;
  let action: string | null = null;
  if (view.state === "soon") note = `O'yin yakshanba 00:00 da ochiladi. ${untilText(view.opensAt - now)} qoldi.`;
  else if (view.state === "closed") note = `O'yin yopildi. Javoblar ${dayTime(view.resultsAt)} da guruhda e'lon qilinadi.`;
  else if (push && phase === "hopping") note = `${push.stopAt}-sektor o'ynalgan. Strelka o'ngdagi ishlanmagan sektorga o'tyapti…`;
  else if (push && phase === "landed") note = `${push.n}-sektor. Savol ochilmoqda…`;
  else if (!left) note = `Ulushingizni ishladingiz. To'g'ri javoblar ${dayTime(view.resultsAt)} da e'lon qilinadi.`;
  else if (!free) note = "Hamma sektorlar o'ynaldi. Bu safar sizga savol qolmadi.";
  else {
    note = `Sizga yana ${left} ta savol. Har biriga 45 soniya: 20 soniya savol, keyin variantlar.`;
    action = "Pirildoqni aylantirish";
  }

  return (
    <div className="zk-table">
      <header>
        <small>Yakshanba o'yini</small>
        <h1>Zakovat</h1>
        <p>Bilimdonlar <i>va</i> Zarda jamoasi</p>
      </header>
      <Wheel view={view} {...motion} />
      <dl className="zk-stats">
        <div><dt>{open || view.state === "closed" ? "Savollar" : "Matnlar"}</dt><dd>{open || view.state === "closed" ? view.total : view.texts}</dd></div>
        <div><dt>Ishlandi</dt><dd>{view.taken.length}</dd></div>
        <div><dt>Siz</dt><dd>{view.mine.length}<small>/{view.quota || "–"}</small></dd></div>
      </dl>
      <footer>
        <p className="zk-note">{note}</p>
        {(action || push) && <Button onClick={onSpin} disabled={!!push}>{push ? (phase === "landed" ? `${push.n}-sektor` : "Aylanyapti…") : action}</Button>}
      </footer>
    </div>
  );
}

/**
 * Round table: one sector per question. The arrow is moved frame by frame outside React, so a turn costs no re-render;
 * every sector it passes lights up for a moment and the phone ticks. When it stops on a played sector it moves on clockwise,
 * one sector at a time, to the first free one, and only that one shows as drawn.
 */
export function Wheel({ view, angle, push, phase, still, onHop, onStop }: WheelMotion & { view: ZkView }) {
  const soon = view.state === "soon";
  const count = soon || !view.total ? 13 : view.total;
  const step = 360 / count;
  const point = (deg: number, r: number) => {
    const a = ((deg - 90) * Math.PI) / 180;
    return [r * Math.cos(a), r * Math.sin(a)] as const;
  };
  const xy = (deg: number, r: number) => point(deg, r).map((v) => v.toFixed(2)).join(" ");
  const taken = new Set(view.taken);
  const mine = new Set(view.mine);
  const arrow = useRef<SVGGElement>(null);
  const sectors = useRef<(SVGGElement | null)[]>([]);
  const calls = useRef({ onHop, onStop });
  calls.current = { onHop, onStop };

  const landed = phase === "landed";
  const moving = !!push && !landed && still === undefined;
  useEffect(() => {
    if (!push || !moving) return;
    const t0 = performance.now();
    const end = pushMs(push);
    let lit = 0;
    let tick = 0;
    let hopped = false;
    let id = 0;
    const light = (n: number) => {
      sectors.current[lit - 1]?.classList.remove("pass");
      sectors.current[n - 1]?.classList.add("pass");
      lit = n;
    };
    const frame = (t: number) => {
      const ms = Math.min(end, t - t0);
      const a = arrowAt(push, ms);
      if (arrow.current) arrow.current.style.transform = `rotate(${a}deg)`;
      const n = sectorAt(a, count);
      if (n !== lit) {
        light(n);
        if (t - tick > 45) {
          haptic.tap();
          tick = t;
        }
      }
      if (!hopped && ms >= TURN_MS && push.hops) {
        hopped = true;
        haptic.hit("light");
        calls.current.onHop();
      }
      if (ms < end) id = requestAnimationFrame(frame);
      else {
        light(0);
        calls.current.onStop(a);
      }
    };
    id = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(id);
      light(0);
    };
  }, [push, moving, count]);

  // a frozen moment for the preview page; otherwise where the arrow rests
  const shown = push && still !== undefined ? arrowAt(push, Math.min(still, pushMs(push))) : push && landed ? arrowAt(push, pushMs(push)) : angle;
  const passing = push && still !== undefined && !landed ? sectorAt(shown, count) : 0;
  const gap = Math.min(1.6, step * 0.12);
  return (
    <div className={`zk-wheel ${soon ? "locked" : ""}`}>
      <svg viewBox="-160 -160 320 320" role="img" aria-label={`${count} sektorli stol`}>
        <circle r="156" className="rim" />
        {Array.from({ length: count }, (_, i) => {
          const n = i + 1;
          const [a, b] = [i * step + gap, (i + 1) * step - gap];
          const big = b - a > 180 ? 1 : 0;
          const cls = soon ? "sector" : landed && push?.n === n ? "sector drawn" : mine.has(n) ? "sector mine" : taken.has(n) ? "sector taken" : "sector";
          return (
            <g key={n} ref={(el) => void (sectors.current[i] = el)} className={`${cls}${passing === n ? " pass" : ""}`}>
              <path d={`M ${xy(a, 84)} L ${xy(a, 148)} A 148 148 0 ${big} 1 ${xy(b, 148)} L ${xy(b, 84)} A 84 84 0 ${big} 0 ${xy(a, 84)} Z`} />
            </g>
          );
        })}
        {/* the numbers over every sector, so no sector covers a neighbour's number */}
        {Array.from({ length: count }, (_, i) => {
          const n = i + 1;
          const [tx, ty] = point((i + 0.5) * step, 122);
          const cls = soon ? "num" : landed && push?.n === n ? "num drawn" : mine.has(n) ? "num mine" : taken.has(n) ? "num taken" : "num";
          return <text key={n} x={tx.toFixed(2)} y={ty.toFixed(2)} dy="0.35em" className={cls}>{soon ? "?" : n}</text>;
        })}
        <circle r="78" className="felt" />
        <circle r="70" className="felt-line" />
        <g className="top" ref={arrow} style={{ transform: `rotate(${shown}deg)` }}>
          <circle r="80" className="reach" />
          <path d="M 0 -76 L 7 -14 L 0 -6 L -7 -14 Z" className="arrow" />
          <path d="M 0 30 L 5 10 L -5 10 Z" className="tail" />
          <circle r="16" className="hub" />
          <circle r="5" className="pin" />
        </g>
      </svg>
      {soon && <span className="zk-lock">Yakshanba</span>}
    </div>
  );
}

// ---- one question ----
function Question({ view, source, onView, onDone }: { view: ZkView; source: ZkSource; onView: (v: ZkView) => void; onDone: () => void }) {
  const q = view.current!;
  const now = useNow(view);
  const skew = useSkew(view);
  const t = now - q.startedAt;
  const reading = t < READ_MS;
  const over = t >= QUESTION_MS;
  const [picked, setPicked] = useState<number | null>(null);
  const asked = useRef(false);

  // the options are only sent once the 20 seconds are over
  useEffect(() => {
    if (reading || q.options || asked.current) return;
    asked.current = true;
    void source.load().then(onView, () => (asked.current = false));
  }, [reading, q.options, source, onView]);

  useEffect(() => {
    if (!over || picked !== null) return;
    haptic.end("warning");
    const id = setTimeout(onDone, 1600);
    return () => clearTimeout(id);
  }, [over, picked, onDone]);

  const choose = async (i: number) => {
    if (picked !== null || over) return;
    setPicked(i);
    haptic.hit("medium");
    try {
      const v = await source.answer(i);
      setTimeout(() => onView(v), 1300);
    } catch (e) {
      setPicked(null);
      toast((e as Error).message);
    }
  };

  const secs = Math.max(0, Math.ceil(((reading ? READ_MS : QUESTION_MS) - t) / 1000));
  return (
    <div className="zk-question">
      <header>
        <b>{q.n}-sektor</b>
        <span className="zk-clock" data-phase={reading ? "read" : "answer"}>{over ? 0 : secs}</span>
      </header>
      <Bar key={q.startedAt} startedAt={q.startedAt} skew={skew} />
      <p className="zk-q">{q.question}</p>
      {reading ? (
        <p className="zk-soon">Variantlar {secs} soniyadan keyin chiqadi. Hozircha o'ylang.</p>
      ) : over && picked === null ? (
        <p className="zk-soon">Vaqt tugadi. Bu savol javobsiz qoldi.</p>
      ) : (
        <ol className="zk-options">
          {(q.options ?? ["", "", "", ""]).map((o, i) => (
            <li key={i}>
              <button className={picked === i ? "on" : ""} disabled={picked !== null || !q.options} onClick={() => choose(i)}>
                <i>{LETTERS[i]}</i>
                <span>{o || " "}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
      {picked !== null && <p className="zk-saved" role="status">Javobingiz saqlandi. To'g'risi dushanba kuni ma'lum bo'ladi.</p>}
    </div>
  );
}

/** 45 seconds as one bar with a mark where the options open; the browser animates it by itself. */
function Bar({ startedAt, skew }: { startedAt: number; skew: number }) {
  // measured once per question: measured again on every re-render the bar would jump
  const [gone] = useState(() => Math.min(QUESTION_MS, Date.now() + skew - startedAt));
  return (
    <div className="zk-bar" style={{ ["--read" as string]: `${(READ_MS / QUESTION_MS) * 100}%` }} aria-hidden>
      <i key={startedAt} style={{ animationDuration: `${QUESTION_MS}ms`, animationDelay: `${-gone}ms` }} />
      <u title={`${ANSWER_MS / 1000} soniya`} />
    </div>
  );
}
