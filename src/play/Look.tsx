/**
 * Standing in the middle of a room and looking all around: six square pictures make a cube around the eye (plain CSS 3D, no library).
 * A sharper wide picture with everything that can be touched lies on its front, taken from the very same point, so the two match.
 * A finger or a mouse turns the head, two fingers or the wheel bring things nearer, and the phone itself can be turned.
 */
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import { haptic, tgApp } from "./tg";

const RAD = Math.PI / 180;
const FACES = { f: "", r: "rotateY(-90deg)", b: "rotateY(180deg)", l: "rotateY(90deg)", u: "rotateX(-90deg)", d: "rotateX(90deg)" };
export type Face = keyof typeof FACES;
const [NEAR, FAR, UP] = [30, 78, 58];

export interface LookHandle {
  /** turn towards a place on the front picture, in parts of it */
  toPoint(x: number, y: number): void;
  turn(deg: number): void;
}
interface Props {
  handle?: Ref<LookHandle>;
  className?: string;
  face: (f: Face) => string;
  /** how the front picture was taken, in degrees */
  hfov: number;
  pitch: number;
  /** where to begin, in parts of the front picture */
  start: number;
  front: ReactNode;
  /** on the wall behind; the box is as large as the wall of the cube */
  behind?: ReactNode;
  children?: ReactNode;
}
const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function Look({ handle, className = "", face, hfov, pitch: tilt, start, front, behind, children }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const cube = useRef<HTMLDivElement>(null);
  const [wide] = useState(() => Math.round(Math.min(3200, Math.max(1280, 3840 / devicePixelRatio)))); // the front in CSS pixels: one picture pixel per screen pixel
  const away = wide / 2 / Math.tan((hfov / 2) * RAD);
  const half = Math.ceil(Math.hypot(away, wide / 2) * 1.02);
  // The walls are drawn as large as their pictures and then scaled up: drawn at full size they were thousands of pixels
  // across on a sharp screen, six times over, and every turn of the head had to paint them again.
  const [side] = useState(() => Math.round(Math.min(1024, Math.max(512, 2048 / devicePixelRatio))));
  const grow = (half + 4) / side;
  const yawAt = useCallback((x: number) => Math.atan(((x - 0.5) * wide) / away) / RAD, [wide, away]);
  const at = useRef({ yaw: yawAt(start), pitch: tilt, fov: 58, vy: 0, vp: 0, to: null as { yaw: number; pitch: number } | null });
  const awake = useRef<() => void>(() => undefined);
  const moved = useRef(false);

  useEffect(() => {
    const el = box.current!;
    const s = at.current;
    let raf = 0;
    let last = 0;
    let size = { w: el.clientWidth, h: el.clientHeight };
    const paint = () => {
      const p = size.h / 2 / Math.tan((s.fov / 2) * RAD);
      el.style.perspective = `${p}px`;
      el.style.setProperty("--k", (away / p).toFixed(3)); // marks keep their size on the screen
      cube.current!.style.transform = `translateZ(${p}px) rotateX(${s.pitch.toFixed(3)}deg) rotateY(${s.yaw.toFixed(3)}deg)`;
    };
    const step = (t: number) => {
      const dt = Math.min(50, t - (last || t));
      last = t;
      let on = false;
      if (s.to) {
        const [dy, dp] = [wrap(s.to.yaw - s.yaw), s.to.pitch - s.pitch];
        const k = still() ? 1 : 1 - Math.exp(-dt / 170);
        s.yaw += dy * k;
        s.pitch += dp * k;
        if (Math.abs(dy) + Math.abs(dp) < 0.05) s.to = null;
        else on = true;
      } else if (Math.abs(s.vy) + Math.abs(s.vp) > 0.002) {
        s.yaw += s.vy * dt;
        s.pitch += s.vp * dt;
        s.vy *= Math.exp(-dt / 260);
        s.vp *= Math.exp(-dt / 260);
        on = true;
      }
      s.pitch = Math.max(-UP, Math.min(UP, s.pitch));
      paint();
      raf = on ? requestAnimationFrame(step) : 0;
      if (!on) last = 0;
    };
    awake.current = () => void (raf ||= requestAnimationFrame(step));
    const ro = new ResizeObserver(() => ((size = { w: el.clientWidth, h: el.clientHeight }), paint()));
    ro.observe(el);
    paint();

    // ---- fingers, mouse, wheel ----
    const down = new Map<number, { x: number; y: number }>();
    let far = 0;
    let gap = 0;
    let stamp = 0;
    const press = (e: PointerEvent) => {
      if (e.button > 0) return;
      down.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (down.size === 1) { far = 0; moved.current = false; stamp = e.timeStamp; }
      s.to = null;
      s.vy = s.vp = 0;
      gap = 0;
    };
    const move = (e: PointerEvent) => {
      const was = down.get(e.pointerId);
      if (!was) return;
      const [dx, dy] = [e.clientX - was.x, e.clientY - was.y];
      was.x = e.clientX;
      was.y = e.clientY;
      if (down.size === 2) {
        const [a, b] = [...down.values()];
        const now = Math.hypot(a.x - b.x, a.y - b.y);
        if (gap) s.fov = Math.max(NEAR, Math.min(FAR, (s.fov * gap) / now));
        gap = now;
        moved.current = true;
      } else {
        far += Math.abs(dx) + Math.abs(dy);
        moved.current ||= far > 8;
        const k = s.fov / size.h;
        const dt = Math.max(8, e.timeStamp - stamp);
        s.yaw -= dx * k;
        s.pitch += dy * k;
        [s.vy, s.vp] = still() ? [0, 0] : [(-dx * k) / dt, (dy * k) / dt];
      }
      stamp = e.timeStamp;
      const [vy, vp] = [s.vy, s.vp];
      s.vy = s.vp = 0;
      awake.current();
      if (down.size === 1) glide = { vy, vp };
    };
    let glide = { vy: 0, vp: 0 };
    const up = (e: PointerEvent) => {
      if (!down.delete(e.pointerId)) return;
      gap = 0;
      if (down.size) return;
      if (e.timeStamp - stamp < 60 && moved.current) Object.assign(s, glide);
      glide = { vy: 0, vp: 0 };
      awake.current();
      setTimeout(() => (moved.current = false)); // after the click that ends the drag
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      s.fov = Math.max(NEAR, Math.min(FAR, s.fov * Math.exp(e.deltaY / 900)));
      awake.current();
    };
    const key = (e: KeyboardEvent) => {
      const by = { ArrowLeft: [-25, 0], ArrowRight: [25, 0], ArrowUp: [0, 15], ArrowDown: [0, -15] }[e.key];
      if (!by || (e.target as HTMLElement).closest?.("input, textarea")) return;
      s.to = { yaw: (s.to?.yaw ?? s.yaw) + by[0], pitch: Math.max(-UP, Math.min(UP, (s.to?.pitch ?? s.pitch) + by[1])) };
      awake.current();
    };
    el.addEventListener("pointerdown", press);
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
    el.addEventListener("wheel", wheel, { passive: false });
    addEventListener("keydown", key);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      el.removeEventListener("pointerdown", press);
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", up);
      el.removeEventListener("wheel", wheel);
      removeEventListener("keydown", key);
    };
  }, [away]);

  const turn = useCallback((deg: number) => {
    const s = at.current;
    s.to = { yaw: (s.to?.yaw ?? s.yaw) + deg, pitch: s.pitch * 0.4 + tilt * 0.6 };
    awake.current();
  }, [tilt]);
  useImperativeHandle(handle, () => ({
    turn,
    toPoint(x, y) {
      const down = ((y - 0.5) * wide * 9) / 16;
      at.current.to = { yaw: yawAt(x), pitch: tilt - Math.atan(down / away) / RAD };
      awake.current();
    },
  }), [turn, yawAt, tilt, wide, away]);

  const [gyro, setGyro] = useGyro(useCallback((yaw: number, pitch: number) => {
    const s = at.current;
    s.yaw += yaw;
    s.pitch += pitch;
    awake.current();
  }, []));

  return (
    <div className={`look ${className}`} ref={box} onClickCapture={(e) => moved.current && (e.stopPropagation(), e.preventDefault())}>
      <div className="look-cube" ref={cube}>
        {(Object.keys(FACES) as Face[]).map((f) => (
          <div key={f} className="look-face" style={{ width: 2 * side, height: 2 * side, margin: `${-side}px`, transform: `${FACES[f]} translateZ(${-half}px) scale(${grow.toFixed(4)})`, ["--kf" as string]: (1 / grow).toFixed(4) }}>
            <img src={face(f)} alt="" draggable={false} />
            {f === "b" && behind}
          </div>
        ))}
        <div className="look-front" style={{ width: wide, height: (wide * 9) / 16, margin: `${(-wide * 9) / 32}px ${-wide / 2}px`, transform: `rotateX(${-tilt}deg) translateZ(${-away}px)` }}>{front}</div>
      </div>
      {children}
      <button className="pan left" onClick={() => turn(-50)} aria-label="Chapga qarash">‹</button>
      <button className="pan right" onClick={() => turn(50)} aria-label="O'ngga qarash">›</button>
      {gyro !== null && <button className={`gyro ${gyro ? "on" : ""}`} aria-pressed={gyro} onClick={() => (haptic.tap(), setGyro(!gyro))}>{gyro ? "Barmoq bilan" : "Telefonni burib"}</button>}
    </div>
  );
}

type Sensor = { start(o: object, done?: (ok: boolean) => void): void; stop(): void; alpha: number; beta: number; gamma: number };
/** The way the phone points, as steps in degrees. `null` = this device has no such sensor. */
export function useGyro(on: (yaw: number, pitch: number) => void): [boolean | null, (on: boolean) => void] {
  const [state, setState] = useState<boolean | null>(null);
  useEffect(() => {
    if (matchMedia("(pointer: coarse)").matches && "DeviceOrientationEvent" in window) setState(false);
  }, []);
  useEffect(() => {
    if (!state) return;
    let was: [number, number] | null = null;
    let heard = false;
    const feel = (a: number, b: number, c: number) => {
      const [ca, sa, cb, sb, cg, sg] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(c), Math.sin(c)];
      // where the back of the phone looks: east, north, up
      const [x, y, z] = [-(ca * sg + sa * sb * cg), -(sa * sg - ca * sb * cg), -(cb * cg)];
      const now: [number, number] = [Math.atan2(x, y) / RAD, Math.asin(Math.max(-1, Math.min(1, z))) / RAD];
      if (was && Math.abs(now[1]) < 80) on(wrap(now[0] - was[0]), now[1] - was[1]);
      was = now;
    };
    const own = (e: DeviceOrientationEvent) => {
      if (e.alpha === null || e.beta === null || e.gamma === null) return;
      heard = true;
      feel(e.alpha * RAD, e.beta * RAD, e.gamma * RAD);
    };
    addEventListener("deviceorientation", own);
    // some Telegram clients keep the browser's own events back and offer theirs
    const tg = tgApp() as unknown as { DeviceOrientation?: Sensor; onEvent?(n: string, f: () => void): void; offEvent?(n: string, f: () => void): void } | undefined;
    const theirs = () => tg?.DeviceOrientation && feel(tg.DeviceOrientation.alpha, tg.DeviceOrientation.beta, tg.DeviceOrientation.gamma);
    const wait = setTimeout(() => {
      if (heard || !tg?.DeviceOrientation) return void (heard || setState(null));
      tg.onEvent?.("deviceOrientationChanged", theirs);
      tg.DeviceOrientation.start({ refresh_rate: 20 }, (ok) => ok || setState(null));
    }, 900);
    return () => {
      clearTimeout(wait);
      removeEventListener("deviceorientation", own);
      tg?.offEvent?.("deviceOrientationChanged", theirs);
      if (!heard) tg?.DeviceOrientation?.stop();
    };
  }, [state, on]);
  const ask = async (want: boolean) => {
    const E = DeviceOrientationEvent as unknown as { requestPermission?(): Promise<string> };
    if (want && E.requestPermission && (await E.requestPermission().catch(() => "denied")) !== "granted") return setState(null);
    setState(want);
  };
  return [state, (v) => void ask(v)];
}
