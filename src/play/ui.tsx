import { useEffect, useRef, useState, type ReactNode } from "react";
import { clockSkew, me } from "./api";
import { Icon, type IconName } from "./icons";
import { haptic, paintChrome, tgApp } from "./tg";

/** Telegram's own back button; the page needs no header for it. */
export function useBack(onBack: () => void) {
  const ref = useRef(onBack);
  ref.current = onBack;
  useEffect(() => {
    const f = () => ref.current();
    let tries = 0;
    let shown = false;
    const show = () => {
      const b = tgApp()?.BackButton;
      if (!b) return ++tries < 40 ? void (timer = window.setTimeout(show, 150)) : undefined;
      shown = true;
      b.onClick(f);
      b.show();
    };
    let timer = 0;
    show();
    return () => {
      clearTimeout(timer);
      const b = tgApp()?.BackButton;
      if (shown && b) {
        b.offClick(f);
        b.hide();
      }
    };
  }, []);
}

/** The visible arrow is only for a plain browser; inside Telegram its own header has one. */
export function Back({ onBack }: { onBack: () => void }) {
  useBack(onBack);
  return <button className="back" onClick={onBack} aria-label="Orqaga"><Icon name="back" /></button>;
}

/** The night sky behind draughts and the jumping game, as the colour of Telegram's header. */
export const NIGHT = "#0f1a3c";
export function useTint(color: string) {
  useEffect(() => paintChrome(color), [color]);
}

// ---- time ----
const secondsLeft = (deadline: number) => (deadline ? Math.max(0, Math.ceil((deadline - (Date.now() + clockSkew)) / 1000)) : 0);
const spoken = (s: number) => (s >= 60 ? `${Math.floor(s / 60)} daqiqa ${s % 60} soniya` : `${s} soniya`);

/** Counts down by itself, so the table around it does not re-render every second. */
export function Seconds({ deadline, words }: { deadline: number; words?: boolean }) {
  const [left, setLeft] = useState(() => secondsLeft(deadline));
  useEffect(() => {
    setLeft(secondsLeft(deadline));
    if (!deadline) return;
    const id = setInterval(() => setLeft(secondsLeft(deadline)), 250);
    return () => clearInterval(id);
  }, [deadline]);
  return <>{words ? spoken(left) : left}</>;
}

/** Time bar; the browser animates it by itself, nothing re-renders. */
export function Timer({ deadline, total }: { deadline: number; total: number }) {
  if (!deadline) return <div className="timer" />;
  const left = Math.max(0, Math.min(total, deadline - (Date.now() + clockSkew)));
  return (
    <div className="timer">
      <i key={deadline} style={{ animationDuration: `${total}ms`, animationDelay: `${left - total}ms` }} />
    </div>
  );
}

// ---- people ----
const PLATES = ["#1f5c5c", "#7a5a1e", "#3a4a86", "#5a3768", "#55595e", "#3d6630", "#8a4320"];
const isBot = (id: string) => id.startsWith("bot");
/** A player: square plate with the first letter in a colour of their own; the computer has a chip. */
export function Plate({ id, name, size = 40 }: { id: string; name: string; size?: number }) {
  let h = 7;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return (
    <span className="plate" style={{ width: size, height: size, fontSize: size * 0.62, background: isBot(id) ? "#34383d" : id === me() ? "#8f1d2d" : PLATES[h % PLATES.length] }}>
      {isBot(id) ? <Icon name="chip" size={size * 0.6} /> : ([...name][0]?.toUpperCase() ?? "?")}
    </span>
  );
}

// ---- controls ----
type Kind = "main" | "line" | "red";
export function Button({ children, onClick, kind = "main", icon, disabled }: { children: ReactNode; onClick: () => unknown; kind?: Kind; icon?: IconName; disabled?: boolean }) {
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);
  return (
    <button
      className={`btn ${kind}`}
      disabled={disabled || busy}
      onClick={async () => {
        haptic.tap();
        const r = onClick();
        if (!(r instanceof Promise)) return;
        setBusy(true);
        await r.catch(() => undefined);
        if (alive.current) setBusy(false);
      }}
    >
      {icon && <Icon name={icon} size={20} />}
      {children}
    </button>
  );
}

/** Difficulty as a typographic list. */
export function Levels({ value, onChange, notes }: { value: number; onChange: (level: number) => void; notes: [string, string, string] }) {
  return (
    <div className="levels" role="radiogroup" aria-label="Qiyinlik">
      {["Oson", "O'rta", "Qiyin"].map((name, i) => (
        <button key={name} role="radio" aria-checked={value === i} className={value === i ? "on" : ""} onClick={() => (haptic.tap(), onChange(i))}>
          <b>{name}</b>
          <small>{notes[i]}</small>
        </button>
      ))}
    </div>
  );
}

/** Whole-screen message: one picture, one headline, what to do next. */
export function Notice({ art, title, note, children }: { art: ReactNode; title: string; note: string; children?: ReactNode }) {
  return (
    <section className="note-screen" role="status">
      <div className="note-art">{art}</div>
      <h2>{title}</h2>
      <p>{note}</p>
      {children && <footer>{children}</footer>}
    </section>
  );
}

/** The end of a game, over the table. */
export function Finale({ kind, art, title, note, gain, children, actions }: { kind: string; art?: ReactNode; title: string; note?: string; gain?: number; children?: ReactNode; actions: ReactNode }) {
  return (
    <section className={`finale ${kind}`}>
      {art && <div className="finale-art">{art}</div>}
      <div className="finale-body">
        <h2>{title}</h2>
        {note && <p>{note}</p>}
        {!!gain && <b className="gain">+{gain} ball</b>}
        {children}
      </div>
      <footer className="pair">{actions}</footer>
    </section>
  );
}

let toastFn: (t: string) => void = () => undefined;
export const toast = (t: string) => toastFn(t);
export function Toaster() {
  const [t, setT] = useState<{ text: string; n: number } | null>(null);
  useEffect(() => {
    toastFn = (text) => setT({ text, n: Date.now() });
  }, []);
  useEffect(() => {
    if (!t) return;
    const id = setTimeout(() => setT(null), 2400);
    return () => clearTimeout(id);
  }, [t]);
  return t ? <div className="toast" key={t.n} role="status">{t.text}</div> : null;
}
/** Run a server action and show its error as a toast. */
export const attempt = async (p: Promise<unknown>): Promise<boolean> =>
  p.then(
    () => true,
    (e) => {
      haptic.end("error");
      toast((e as Error).message);
      return false;
    },
  );

// ---- canvas ----
/** Full-size canvas with a paced loop; `draw` gets seconds since the last frame and CSS-pixel sizes. */
export function useCanvas(draw: (c: CanvasRenderingContext2D, dt: number, w: number, h: number) => void) {
  const ref = useRef<HTMLCanvasElement>(null);
  const fn = useRef(draw);
  fn.current = draw;
  useEffect(() => {
    const el = ref.current!;
    const c = el.getContext("2d", { alpha: false, desynchronized: true })!;
    let w = 0;
    let h = 0;
    const fit = () => {
      const ratio = pixelRatio();
      if (w === el.clientWidth && h === el.clientHeight) return; // setting the size would wipe the picture
      w = el.clientWidth;
      h = el.clientHeight;
      el.width = Math.round(w * ratio);
      el.height = Math.round(h * ratio);
      c.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    let last = performance.now();
    let id = requestAnimationFrame(function loop(t) {
      const dt = Math.min(0.05, Math.max(0.001, (t - last) / 1000)); // a paused tab must not jump ahead
      last = t;
      id = requestAnimationFrame(loop); // asked for first: one bad frame must not stop the game
      if (w && h) fn.current(c, dt, w, h);
    });
    return () => {
      cancelAnimationFrame(id);
      ro.disconnect();
    };
  }, []);
  return ref;
}
export const pixelRatio = () => Math.min(2, devicePixelRatio || 1);

/** Whatever never changes is painted once and then copied, which costs a phone almost nothing. */
export function layer(w: number, h: number, paint: (c: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const el = document.createElement("canvas");
  const ratio = pixelRatio();
  el.width = Math.max(1, Math.round(w * ratio));
  el.height = Math.max(1, Math.round(h * ratio));
  const c = el.getContext("2d")!;
  c.scale(ratio, ratio);
  paint(c);
  return el;
}
/** A picture turned into pixels once; empty until it has loaded. */
export function sprite(src: string, w: number, h: number): HTMLCanvasElement {
  const el = layer(w, h, () => undefined);
  const img = new Image();
  img.onload = () => el.getContext("2d")!.drawImage(img, 0, 0, w, h);
  img.src = src;
  return el;
}

export const newRunId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
