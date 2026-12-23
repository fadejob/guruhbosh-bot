/** Close-ups of the dome: the eyepiece of the telescope and the observing book. */
import { useEffect, useMemo, useRef, useState } from "react";
import { SKY, TEMPLATE } from "@/modules/arcade/escape/covers";
import { Button, pixelRatio } from "../ui";
import { haptic } from "../tg";
import { Caption, Magnifier } from "./Archive";
import { Shot, at, calm, pic, useDrag, useStation } from "./kit";
import { RECT } from "./rects";
import { sound } from "./sound";

/** The same dim stars on every phone of the team. */
function field(seed: number, n: number) {
  let a = seed >>> 0;
  const rnd = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const tints = ["255,214,178", "255,244,232", "205,220,255", "182,204,255"];
  return Array.from({ length: n }, () => ({ x: rnd() * SKY.w, y: rnd() * SKY.h, m: 0.12 + 0.5 * rnd() ** 3, c: tints[Math.floor(rnd() * 4)], p: rnd() * 6.3 }));
}
const NEAR = 0.105; // how close a star must be to its ring, in parts of the radius

export function Telescope() {
  const { g, act, tryAct } = useStation();
  const sky = g.sky!;
  const found = g.freq !== null;
  const map = g.flags.includes("template");
  const el = useRef<HTMLCanvasElement>(null);
  const v = useRef({ x: SKY.w / 2, y: SKY.h / 2, z: 1.3, f: 0.12 });
  const [ui, setUi] = useState({ z: 1.3, f: 0.12, lit: 0 });
  const stars = useMemo(() => {
    const dim = field(sky.seed, 460);
    const bright = field(sky.seed + 7, sky.stars.length);
    return { dim, bright: sky.stars.map(([x, y], i) => ({ x, y, m: 0.86 + bright[i].m * 0.2, c: bright[i].c, p: bright[i].p })) };
  }, [sky.seed, sky.stars]);
  const state = useRef({ found, map, focus: sky.focus });
  state.current = { found, map, focus: sky.focus };
  const send = useRef(act);
  send.current = act;

  useEffect(() => {
    const c = el.current!.getContext("2d")!;
    const back = new Image();
    let soft: HTMLCanvasElement | null = null;
    back.onload = () => {
      soft = document.createElement("canvas");
      soft.width = 96;
      soft.height = 64;
      soft.getContext("2d")!.drawImage(back, 0, 0, 96, 64);
    };
    back.src = pic("sky");
    let id = 0;
    let last = 0;
    let still = 0;
    let key = "";
    let shown = -1;
    let asked = 0;
    const quiet = calm();
    const loop = (t: number) => {
      id = requestAnimationFrame(loop);
      if (t - last < 30) return; // 30 pictures a second are plenty for a sky
      last = t;
      const ratio = pixelRatio();
      const size = Math.round(el.current!.clientWidth * ratio);
      if (!size) return;
      if (el.current!.width !== size) el.current!.width = el.current!.height = size;
      const s = v.current;
      const R = size / 2;
      const world = SKY.view / s.z; // radius of the circle in the sky
      const k = R / world;
      const blur = Math.min(1, Math.abs(s.f - state.current.focus) / 0.34);
      c.globalCompositeOperation = "source-over";
      c.fillStyle = "#03060d";
      c.fillRect(0, 0, size, size);
      if (back.complete && back.naturalWidth) {
        const u = back.naturalHeight;
        const put = (img: CanvasImageSource, q: number, alpha: number) => {
          c.globalAlpha = alpha;
          c.drawImage(img, (s.x - world) * q, (s.y - world) * q, world * 2 * q, world * 2 * q, 0, 0, size, size);
        };
        put(back, u, 1);
        if (soft) put(soft, 64, Math.min(1, blur * 2.2));
        c.globalAlpha = 1;
      }
      c.globalCompositeOperation = "lighter";
      const grow = Math.sqrt(s.z);
      for (const list of [stars.dim, stars.bright])
        for (const q of list) {
          const x = R + (q.x - s.x) * k;
          const y = R + (q.y - s.y) * k;
          if (x < -40 || y < -40 || x > size + 40 || y > size + 40) continue;
          const wink = quiet ? 1 : 0.86 + 0.14 * Math.sin(t / 260 + q.p * 5);
          const r = (0.5 + q.m * 1.5) * ratio * grow;
          const wide = r + blur * 15 * ratio * grow * (0.4 + q.m * 0.6);
          const a = Math.min(1, (q.m * 1.15 * wink * (r + 1.5 * ratio) ** 2) / (wide + 1.5 * ratio) ** 2);
          if (blur > 0.1) {
            // out of focus a star is a pale disc with a brighter rim
            c.fillStyle = `rgba(${q.c},${a * 0.75})`;
            c.beginPath();
            c.arc(x, y, wide, 0, 7);
            c.fill();
            c.strokeStyle = `rgba(${q.c},${a * 0.6})`;
            c.lineWidth = ratio;
            c.stroke();
            continue;
          }
          const glow = c.createRadialGradient(x, y, 0, x, y, wide * 3.6);
          glow.addColorStop(0, `rgba(255,255,255,${a})`);
          glow.addColorStop(0.2, `rgba(${q.c},${a * 0.72})`);
          glow.addColorStop(1, `rgba(${q.c},0)`);
          c.fillStyle = glow;
          c.beginPath();
          c.arc(x, y, wide * 3.6, 0, 7);
          c.fill();
          if (q.m > 0.8) {
            c.strokeStyle = `rgba(${q.c},${a * 0.34})`;
            c.lineWidth = 0.8 * ratio;
            c.beginPath();
            for (const [dx, dy] of [[1, 0], [0, 1]]) { c.moveTo(x - dx * wide * 6, y - dy * wide * 6); c.lineTo(x + dx * wide * 6, y + dy * wide * 6); }
            c.stroke();
          }
        }
      c.globalCompositeOperation = "source-over";
      // the reticle
      c.strokeStyle = "rgba(226,196,130,.42)";
      c.lineWidth = ratio;
      c.beginPath();
      for (const q of [0.33, 0.66]) { c.moveTo(R + R * q, R); c.arc(R, R, R * q, 0, 7); }
      for (const [dx, dy] of [[1, 0], [0, 1]]) for (const e of [1, -1]) { c.moveTo(R + dx * e * R * 0.07, R + dy * e * R * 0.07); c.lineTo(R + dx * e * R * 0.95, R + dy * e * R * 0.95); }
      c.stroke();
      let lit = 0;
      if (state.current.map) {
        c.setLineDash([5 * ratio, 5 * ratio]);
        c.strokeStyle = "rgba(255,150,96,.6)";
        c.beginPath();
        TEMPLATE.forEach(([x, y], i) => c[i ? "lineTo" : "moveTo"](R + x * R, R + y * R));
        c.stroke();
        c.setLineDash([]);
        for (const [x, y] of TEMPLATE) {
          const hit = blur < 0.2 && stars.bright.some((q) => Math.hypot((q.x - s.x) / world - x, (q.y - s.y) / world - y) < NEAR);
          if (hit) lit++;
          c.strokeStyle = hit ? "#8fe6b0" : "rgba(255,150,96,.95)";
          c.lineWidth = (hit ? 2.6 : 1.6) * ratio;
          c.beginPath();
          c.arc(R + x * R, R + y * R, R * 0.085, 0, 7);
          c.stroke();
        }
      }
      const now = `${s.x.toFixed(4)} ${s.y.toFixed(4)} ${s.z.toFixed(3)} ${s.f.toFixed(3)}`;
      if (now !== key) { key = now; still = t; }
      if (lit !== shown) {
        if (lit > shown && shown >= 0) sound.tick();
        shown = lit;
        setUi((u) => ({ ...u, lit }));
      }
      if (lit === TEMPLATE.length && !state.current.found && t - still > 1000 && t - asked > 1500) {
        asked = t;
        void send.current({ type: "sky", x: s.x, y: s.y, z: s.z, f: s.f }).then(() => (sound.found(), haptic.end("success")), () => undefined);
      }
    };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  }, [stars]);

  const set = (z: number, f: number) => {
    v.current.z = Math.min(SKY.zoom[1], Math.max(SKY.zoom[0], z));
    v.current.f = Math.min(1, Math.max(0, f));
    setUi((u) => ({ ...u, z: v.current.z, f: v.current.f }));
  };
  const from = useRef({ x: 0, y: 0 });
  const pan = useDrag(
    {
      start: () => void (from.current = { x: v.current.x, y: v.current.y }),
      move: (p) => {
        const w = (SKY.view / v.current.z) * 2;
        v.current.x = Math.min(SKY.w, Math.max(0, from.current.x - p.dx * w));
        v.current.y = Math.min(SKY.h, Math.max(0, from.current.y - p.dy * w));
      },
    },
    ".eyepiece",
  );
  return (
    <>
      <div className="eyepiece" data-drop="telescope" {...pan} onWheel={(e) => set(v.current.z * (e.deltaY < 0 ? 1.05 : 0.95), v.current.f)}>
        <canvas ref={el} aria-label="Teleskop orqali osmon" />
        {found && <output>Radio carrier frequency<b>{g.freq} MHz</b></output>}
      </div>
      <div className="wheels">
        <Knurl label="Kattalashtirish" note={`${(ui.z * 40).toFixed(0)}x`} value={(ui.z - 1) / 3} onChange={(x) => set(1 + x * 3, v.current.f)} />
        <Knurl label="Fokus" note="" value={ui.f} onChange={(x) => set(v.current.z, x)} />
      </div>
      <Caption text={found ? "Teleskop signal manbasini ko'rsatdi" : map ? (ui.lit ? `${ui.lit} ta yulduz o'z halqasida` : "Xaritadagi to'rt yulduz shaklini osmondan toping") : g.items.includes("map") ? "Osmonda yuzlab yulduz. Qaysi biri kerak? Balki xaritada bordir" : "Osmonda yuzlab yulduz"}>
        {!map && g.items.includes("map") && <Button kind="line" onClick={() => tryAct({ type: "use", item: "map", on: "telescope" }).then((ok) => ok && sound.paper())}>Xaritani qo'llash</Button>}
      </Caption>
    </>
  );
}

/** A knurled brass ring seen from the side, turned with the thumb. */
export function Knurl({ label, note, value, onChange }: { label: string; note: string; value: number; onChange: (v: number) => void }) {
  const from = useRef(value);
  const tooth = useRef(0);
  const drag = useDrag(
    {
      start: () => void (from.current = value),
      move: (p) => {
        const next = Math.min(1, Math.max(0, from.current + p.dx * 0.8));
        if (Math.round(next * 40) !== tooth.current) {
          tooth.current = Math.round(next * 40);
          sound.tick();
        }
        onChange(next);
      },
    },
    ".knurl",
  );
  return (
    <div className="knurl" role="slider" tabIndex={0} aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)} onKeyDown={(e) => { const d = e.key === "ArrowRight" ? 0.01 : e.key === "ArrowLeft" ? -0.01 : 0; if (d) onChange(Math.min(1, Math.max(0, value + d))); }} {...drag}>
      <i style={{ backgroundPositionX: `${value * 420}px, 0, 0` }} />
      <span>{label}{note && <b>{note}</b>}</span>
    </div>
  );
}

export function Atlas() {
  const { g, tryAct, held } = useStation();
  const [glass, setGlass] = useState(false);
  const lens = g.items.includes("lens");
  const [x0, y0, x1, y1] = RECT["c-atlas"].page;
  const use = () => {
    if (held && held !== "lens") return void tryAct({ type: "use", item: held, on: "atlas" });
    if (lens) { setGlass(true); sound.take(); }
  };
  const look = (x: number, y: number) => {
    if (g.note || x < x0 || x > x1 || y < y1 - 0.2 || y > y1) return;
    void tryAct({ type: "use", item: "lens", on: "atlas" }).then((ok) => ok && (sound.found(), haptic.end("success")));
  };
  return (
    <>
      <Shot src="c-atlas">
        <span className="faint" style={{ left: `${(x0 + 0.05) * 100}%`, top: `${(y1 - 0.125) * 100}%` }} aria-hidden />
        <button className="hot plain" data-drop="atlas" style={at([x0, y0, x1, y1])} onClick={use} aria-label="Daftar sahifasi" />
        {glass && (
          <Magnifier page="c-atlas" power={2.6} start={{ x: 0.66, y: 0.42 }} onPoint={look} frame=".shot">
            <p className="hidden-ink" style={{ left: `${(x0 + 0.035) * 100}%`, top: `${(y1 - 0.16) * 100}%`, width: "30%" }}>{g.note ?? "· · · · · · · · ·"}</p>
          </Magnifier>
        )}
      </Shot>
      <Caption text={g.note ?? (glass ? "Sahifaning pastini ko'zdan kechiring" : "Direktorning kuzatuv daftari. Chap sahifa bo'sh ko'rinadi")}>{lens && !glass && !g.note && <Button kind="line" onClick={use}>Lupa bilan qarash</Button>}</Caption>
    </>
  );
}
