import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type PointerEvent as Press, type ReactNode } from "react";
import type { EscapeView } from "@/modules/arcade/rules/escape";
import type { ItemId, SpotId } from "@/modules/arcade/escape/covers";
import { clockSkew, me } from "../api";
import type { Act } from "../Room";
import { haptic } from "../tg";
import type { Rect } from "./rects";
import { sound } from "./sound";

const PIC = "/play/escape/qutb-7/";
/** Phones keep pictures for a week: raise this (also in escape.css and Art.tsx) whenever they are drawn again. */
const ART = 2;
export const pic = (name: string) => `${PIC}${name}${name.includes(".") ? "" : ".webp"}?v=${ART}`;

/** What every close-up needs from the table. */
export interface Station {
  g: EscapeView;
  act: Act;
  /** like `act`, but a refusal is shown and felt */
  tryAct: (a: object) => Promise<boolean>;
  held: ItemId | null;
  hold: (id: ItemId | null) => void;
  open: (spot: SpotId | "map" | "blueprint" | "table" | null) => void;
  watching: boolean;
}
const Ctx = createContext<Station | null>(null);
export const StationProvider = Ctx.Provider;
export const useStation = () => useContext(Ctx)!;

export const at = ([x0, y0, x1, y1]: Rect): CSSProperties => ({ left: `${x0 * 100}%`, top: `${y0 * 100}%`, width: `${(x1 - x0) * 100}%`, height: `${(y1 - y0) * 100}%` });

/** A 4 by 5 picture as large as fits, with things placed on it in per cent. */
export function Shot({ src, under, children, className = "" }: { src: string; under?: string; children?: ReactNode; className?: string }) {
  return (
    <div className={`shot ${className}`}>
      <img src={pic(src)} alt="" draggable={false} />
      {under !== undefined && <img className="shot-next" src={pic(under)} alt="" draggable={false} />}
      {children}
    </div>
  );
}

export interface Point { x: number; y: number; dx: number; dy: number }
/** Pointer drag measured in parts of the box `box` (the nearest .shot by default). */
export function useDrag(on: { start?: (p: Point, e: Press) => boolean | void; move?: (p: Point) => void; end?: (p: Point, moved: boolean) => void }, box = ".shot") {
  const ref = useRef(on);
  ref.current = on;
  return {
    onPointerDown(e: Press<HTMLElement>) {
      if (e.button > 0) return;
      const frame = (e.currentTarget.closest(box) ?? e.currentTarget).getBoundingClientRect();
      const point = (x: number, y: number, sx: number, sy: number): Point => ({ x: (x - frame.left) / frame.width, y: (y - frame.top) / frame.height, dx: (x - sx) / frame.width, dy: (y - sy) / frame.height });
      const { clientX: sx, clientY: sy, pointerId } = e;
      if (ref.current.start?.(point(sx, sy, sx, sy), e) === false) return;
      e.preventDefault();
      let far = false;
      const move = (m: PointerEvent) => {
        if (m.pointerId !== pointerId) return;
        far ||= Math.hypot(m.clientX - sx, m.clientY - sy) > 6;
        ref.current.move?.(point(m.clientX, m.clientY, sx, sy));
      };
      const up = (m: PointerEvent) => {
        if (m.pointerId !== pointerId) return;
        removeEventListener("pointermove", move);
        removeEventListener("pointerup", up);
        removeEventListener("pointercancel", up);
        ref.current.end?.(point(m.clientX, m.clientY, sx, sy), far);
      };
      addEventListener("pointermove", move);
      addEventListener("pointerup", up);
      addEventListener("pointercancel", up);
    },
  };
}
/** Angle of a point around a middle, in degrees clockwise from the top; `aspect` is height over width. */
export const angleAt = (p: { x: number; y: number }, cx: number, cy: number, aspect = 1.25) => (Math.atan2(p.x - cx, (cy - p.y) * aspect) * 180) / Math.PI;
export const nearer = (d: number) => ((d + 540) % 360) - 180;

/** Something that can be picked up. */
export function Find({ id, src, style, label, turn = 0 }: { id: ItemId; src?: string; style: CSSProperties; label: string; turn?: number }) {
  const { g, tryAct } = useStation();
  if (g.taken.includes(id)) return null;
  return (
    <button className="find" style={{ ...style, rotate: `${turn}deg` }} aria-label={label} onClick={() => (haptic.tap(), void tryAct({ type: "take", id }).then((ok) => ok && sound.take()))}>
      {src && <img src={pic(src)} alt="" draggable={false} />}
    </button>
  );
}

/** Somebody else is moving this now. */
export function useBusy(id: string): string | null {
  const { g } = useStation();
  const h = g.holds[id];
  const [, wake] = useState(0);
  const left = h && h.uid !== me() ? h.until - (Date.now() + clockSkew) : 0;
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => wake((n) => n + 1), left + 50);
    return () => clearTimeout(t);
  }, [left]);
  return left > 0 ? (g.seats.find((s) => s.id === h.uid)?.name ?? null) : null;
}

/** Sends at most one message at a time and always the last one. */
export function useLatest(act: Act) {
  const next = useRef<object | null>(null);
  const run = useRef<Promise<void> | null>(null);
  /** Resolves when everything asked for so far has reached the server. */
  return (a: object, onFail?: (e: Error) => void): Promise<void> => {
    next.current = a;
    return (run.current ??= (async () => {
      while (next.current) {
        const now = next.current;
        next.current = null;
        await act(now).catch((e: Error) => onFail?.(e));
        if (next.current && !("end" in next.current)) await new Promise((r) => setTimeout(r, 120)); // a finger moves far more often than teammates need to see
      }
      run.current = null;
    })());
  };
}
export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
