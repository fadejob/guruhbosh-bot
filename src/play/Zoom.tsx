/** A picture that can be looked at closely: two fingers, a double tap or the button; one finger moves around by plain scrolling. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { haptic } from "./tg";

const MAX = 3.5;

/** `under` draws the same window of the picture itself, on a canvas below; the still picture hides once it says it is ready. */
export function Zoom({ src, alt, className, children, under }: { src: string; alt: string; className: string; children?: ReactNode; under?: (box: RefObject<HTMLDivElement | null>, ready: () => void) => ReactNode }) {
  const [live, setLive] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const [z, setZ] = useState(1);
  const now = useRef(1);
  const hold = useRef<{ fx: number; fy: number; x: number; y: number } | null>(null); // the point of the picture that stays under the fingers
  const lastTap = useRef(0);

  const zoomTo = useCallback((next: number, x: number, y: number) => {
    const el = box.current!;
    const to = Math.min(MAX, Math.max(1, next));
    if (to === now.current) return;
    hold.current = { fx: (el.scrollLeft + x) / el.scrollWidth, fy: (el.scrollTop + y) / el.scrollHeight, x, y };
    now.current = to;
    setZ(to);
  }, []);
  useLayoutEffect(() => {
    const el = box.current!;
    const h = hold.current;
    if (!h) el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2; // begins in the middle
    else {
      el.scrollLeft = h.fx * el.scrollWidth - h.x;
      el.scrollTop = h.fy * el.scrollHeight - h.y;
    }
  }, [z]);
  useEffect(() => {
    const el = box.current!;
    let from: { gap: number; z: number } | null = null;
    const gap = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const down = (e: TouchEvent) => void (from = e.touches.length === 2 ? { gap: gap(e.touches), z: now.current } : null);
    const move = (e: TouchEvent) => {
      if (!from || e.touches.length !== 2) return;
      e.preventDefault(); // otherwise the whole page would zoom or scroll
      const r = el.getBoundingClientRect();
      zoomTo((from.z * gap(e.touches)) / from.gap, (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left, (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top);
    };
    el.addEventListener("touchstart", down, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    return () => {
      el.removeEventListener("touchstart", down);
      el.removeEventListener("touchmove", move);
    };
  }, [zoomTo]);

  const tap = (e: React.MouseEvent) => {
    const twice = e.timeStamp - lastTap.current < 320;
    lastTap.current = twice ? 0 : e.timeStamp;
    if (!twice) return;
    const r = box.current!.getBoundingClientRect();
    zoomTo(now.current > 1 ? 1 : 2.4, e.clientX - r.left, e.clientY - r.top);
  };
  const press = () => {
    haptic.tap();
    const el = box.current!;
    zoomTo(now.current >= MAX ? 1 : now.current * 1.6, el.clientWidth / 2, el.clientHeight / 2);
  };
  return (
    <div className={`zoom ${className} ${live ? "live" : ""}`}>
      {under?.(box, () => setLive(true))}
      <div className="zoom-box" ref={box}>
        <div style={{ height: `${z * 100}%` }}>
          <img src={src} alt={alt} draggable={false} onClick={tap} />
          {children}
        </div>
      </div>
      <button className="zoom-btn" onClick={press}>{z >= MAX ? "Asl holiga" : "Yaqinroq"}</button>
    </div>
  );
}
