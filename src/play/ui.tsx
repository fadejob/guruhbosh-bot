import { useEffect, useRef, useState, type ReactNode } from "react";
import { clockSkew } from "./api";
import { haptic, tgApp } from "./tg";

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

export function Back({ onBack, label = "Chiqish", dark }: { onBack: () => void; label?: string; dark?: boolean }) {
  useBack(onBack);
  return (
    <button className={`back ${dark ? "on-dark" : ""}`} onClick={onBack} aria-label={label}>
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
    </button>
  );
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

export function Avatar({ name, id, size = 40 }: { name: string; id: string; size?: number }) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0) * 137) % 360;
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.42, background: `hsl(${h} 48% 46%)` }}>
      {[...name][0]?.toUpperCase() ?? "?"}
    </span>
  );
}

export function Sheet({ title, children, onClose }: { title?: string; children: ReactNode; onClose?: () => void }) {
  return (
    <div className="shade" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        {title && <h2>{title}</h2>}
        {children}
      </div>
    </div>
  );
}

export function Button({ children, onClick, kind = "main", disabled }: { children: ReactNode; onClick: () => unknown; kind?: "main" | "soft" | "ghost"; disabled?: boolean }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      className={`btn ${kind}`}
      disabled={disabled || busy}
      onClick={async () => {
        haptic.tap();
        const r = onClick();
        if (r instanceof Promise) {
          setBusy(true);
          await r.finally(() => setBusy(false));
        }
      }}
    >
      {children}
    </button>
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

/** Full-size canvas with a paced loop; `draw` gets seconds since the last frame and CSS-pixel sizes. */
export function useCanvas(draw: (c: CanvasRenderingContext2D, dt: number, w: number, h: number) => void) {
  const ref = useRef<HTMLCanvasElement>(null);
  const fn = useRef(draw);
  fn.current = draw;
  useEffect(() => {
    const el = ref.current!;
    const c = el.getContext("2d", { alpha: false })!;
    let w = 0;
    let h = 0;
    const fit = () => {
      const ratio = Math.min(2, devicePixelRatio || 1);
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
      const dt = Math.min(0.05, (t - last) / 1000); // a paused tab must not jump ahead
      last = t;
      if (w && h) fn.current(c, dt, w, h);
      id = requestAnimationFrame(loop);
    });
    return () => {
      cancelAnimationFrame(id);
      ro.disconnect();
    };
  }, []);
  return ref;
}

export const newRunId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
