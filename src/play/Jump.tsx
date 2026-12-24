import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { MAX_HOLD, Run, SPEED, isOn, type Landing, type Tile } from "@/modules/arcade/rules/jump";
import { api, clockSkew, me } from "./api";
import { deliver } from "./outbox";
import type { TableProps } from "./Room";
import { haptic } from "./tg";
import { Back, Button, NIGHT, Plate, Seconds, attempt, layer, newRunId, sprite, toast, useCanvas, useTint } from "./ui";

type Rgb = [number, number, number];
/** Glazed tiles at night: the top, its lighter middle, both walls, the ornament. */
const TONES: { top: string; mid: string; left: Rgb; right: Rgb; line: string; art: "star" | "frame" | "rosette" }[] = [
  { top: "#238a79", mid: "#35ab96", left: [28, 116, 104], right: [15, 76, 70], line: "#b4eadb", art: "star" },
  { top: "#2c4aa6", mid: "#3f63c8", left: [36, 64, 143], right: [21, 42, 102], line: "#ecc46a", art: "frame" },
  { top: "#c99a4c", mid: "#e2bb72", left: [160, 116, 52], right: [112, 77, 30], line: "#6a4210", art: "rosette" },
  { top: "#a8452f", mid: "#c65f45", left: [134, 52, 36], right: [92, 33, 24], line: "#f6d79c", art: "star" },
  { top: "#5b3a8c", mid: "#7450ab", left: [74, 46, 118], right: [48, 29, 82], line: "#ecc46a", art: "rosette" },
];
const DEPTH = 280; // walls fade into the night
const PAWN = { w: 40, h: 67 };
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2);

interface Anim {
  run: Run;
  charge: number; // ms held, or -1
  t: number; // flight progress 0..1, or -1
  fly: number; // seconds this flight takes
  left: number; // the tile it started from
  push: number; // how far that tile was pressed down, 0..1
  pull: { a: number; r: number; h: number; age: number; teal: boolean }[]; // sparks drawn to the pawn while it gathers power
  from: { x: number; y: number };
  how: Landing;
  gained: number;
  fall: number;
  land: number; // seconds since landing
  cam: { x: number; y: number };
  floats: { x: number; y: number; text: string; age: number }[];
  dust: { x: number; y: number; vx: number; vy: number; age: number }[]; // screen units around a world point
  ring: { x: number; y: number; r: number; age: number } | null; // a landing in the centre
  pressed: number; // when the finger came down
  born: number; // seconds since the next pillar rose
  side: 1 | -1; // jumping to the right or to the left
  height: number;
  quiet: number; // seconds without any motion: then the last picture simply stays
  size: string;
}
const freshAnim = (seed: number): Anim => ({ run: new Run(seed), charge: -1, t: -1, fly: 0.4, left: 0, push: 0, pull: [], from: { x: 0, y: 0 }, how: "stay", gained: 0, fall: 0, land: 9, cam: { x: 0, y: 0 }, floats: [], dust: [], ring: null, pressed: 0, born: 9, side: 1, height: 0, quiet: 0, size: "" });

/** The course grows up-right and up-left on an isometric plane. */
const iso = (x: number, y: number) => ({ x: (x - y) * 0.866, y: -(x + y) * 0.5 });

/** An eight-pointed star of two crossed squares; `inner` pulls its notches in. */
function star(c: CanvasRenderingContext2D, r: number, inner = 0.765) {
  c.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8;
    const q = i % 2 ? r * inner : r;
    c.lineTo(Math.cos(a) * q, Math.sin(a) * q);
  }
  c.closePath();
}
const ring = (c: CanvasRenderingContext2D, r: number) => {
  c.beginPath();
  c.arc(0, 0, r, 0, Math.PI * 2);
};

/** The glazed top, drawn flat between -1 and 1; the caller lays it down. */
function paintTop(c: CanvasRenderingContext2D, tone: (typeof TONES)[number], round: boolean) {
  const glaze = c.createRadialGradient(-0.2, -0.2, 0.1, 0, 0, 1.35);
  glaze.addColorStop(0, tone.mid);
  glaze.addColorStop(1, tone.top);
  c.fillStyle = glaze;
  c.strokeStyle = c.fillStyle;
  if (round) ring(c, 1);
  else {
    c.beginPath();
    c.rect(-1, -1, 2, 2);
  }
  c.fill();
  c.strokeStyle = c.fillStyle = tone.line;
  c.lineJoin = "round";
  const line = (width: number) => {
    c.lineWidth = width;
    c.stroke();
  };
  for (const [s, width] of [[0.88, 0.035], [0.78, 0.018]]) {
    if (round) ring(c, s);
    else {
      c.beginPath();
      c.rect(-s, -s, s * 2, s * 2);
    }
    line(width);
  }
  if (round) {
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8;
      c.beginPath();
      c.arc(Math.cos(a) * 0.66, Math.sin(a) * 0.66, 0.045, 0, Math.PI * 2);
      c.fill();
    }
    ring(c, 0.53);
    line(0.025);
  } else
    for (const [x, y] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      c.beginPath(); // a small triangle fills each corner
      c.moveTo(x * 0.7, y * 0.7);
      c.lineTo(x * 0.7, y * 0.44);
      c.lineTo(x * 0.44, y * 0.7);
      c.fill();
    }
  if (tone.art === "star") {
    star(c, round ? 0.45 : 0.6);
    line(0.045);
    star(c, round ? 0.3 : 0.4);
    line(0.022);
  } else if (tone.art === "frame") {
    c.save();
    c.rotate(Math.PI / 4);
    const s = round ? 0.32 : 0.42;
    c.beginPath();
    c.rect(-s, -s, s * 2, s * 2);
    line(0.04);
    c.restore();
    star(c, s, 0.5);
    line(0.022);
  } else {
    for (let i = 0; i < 8; i++) {
      c.save();
      c.rotate((i * Math.PI) / 4);
      c.beginPath();
      c.ellipse(round ? 0.27 : 0.36, 0, round ? 0.16 : 0.22, 0.085, 0, 0, Math.PI * 2);
      line(0.03);
      c.restore();
    }
  }
  star(c, 0.13);
  c.fill();
}

/** The night behind the pillars: one picture, painted once per screen size. */
const paintSky = (w: number, h: number) =>
  layer(w, h, (c) => {
    const night = c.createLinearGradient(0, 0, 0, h);
    night.addColorStop(0, "#131f47");
    night.addColorStop(0.5, "#0c1433");
    night.addColorStop(1, "#050814");
    c.fillStyle = night;
    c.fillRect(0, 0, w, h);
    const glow = c.createRadialGradient(w / 2, h * 0.36, 0, w / 2, h * 0.36, h * 0.42);
    glow.addColorStop(0, "rgba(38,120,120,.34)");
    glow.addColorStop(1, "rgba(38,120,120,0)");
    c.fillStyle = glow;
    c.fillRect(0, 0, w, h);
    c.strokeStyle = "#9db4ff";
    c.lineWidth = 1;
    for (let y = 0, row = 0; y < h * 0.72; y += 40, row++)
      for (let x = row % 2 ? 40 : 0; x <= w; x += 80) {
        c.globalAlpha = 0.09 * (1 - y / (h * 0.72));
        c.save();
        c.translate(x, y);
        star(c, 15);
        c.stroke();
        star(c, 7);
        c.stroke();
        c.restore();
      }
  });

/** One pillar as a picture; there are few kinds, so each is painted once and then only copied. */
function paintTower(t: Tile, k: number) {
  const tone = TONES[t.hue % TONES.length];
  const w = (t.round ? t.r * 1.2247 : t.r * 1.732) * k;
  const h = (t.round ? t.r * 0.7071 : t.r) * k;
  const d = DEPTH * k;
  return layer(w * 2 + 2, h * 2 + d + 2, (c) => {
    c.translate(w + 1, h + 1);
    const wall = ([r, g, b]: Rgb) => {
      const fade = c.createLinearGradient(0, 0, 0, d + h);
      fade.addColorStop(0, `rgb(${r},${g},${b})`);
      fade.addColorStop(0.3, `rgba(${r},${g},${b},.72)`);
      fade.addColorStop(1, `rgba(${r},${g},${b},0)`);
      return fade;
    };
    if (t.round) {
      c.fillStyle = wall(tone.left);
      c.beginPath();
      c.moveTo(-w, 0);
      c.ellipse(0, 0, w, h, 0, Math.PI, Math.PI / 2, true);
      c.lineTo(0, d);
      c.lineTo(-w, d);
      c.fill();
      c.fillStyle = wall(tone.right);
      c.beginPath();
      c.moveTo(w, 0);
      c.ellipse(0, 0, w, h, 0, 0, Math.PI / 2);
      c.lineTo(0, d);
      c.lineTo(w, d);
      c.fill();
    } else {
      const quad = (fill: CanvasGradient, side: number) => {
        c.fillStyle = fill;
        c.beginPath();
        c.moveTo(side * w, 0);
        c.lineTo(0, h);
        c.lineTo(0, h + d);
        c.lineTo(side * w, d);
        c.fill();
      };
      quad(wall(tone.left), -1);
      quad(wall(tone.right), 1);
    }
    c.save();
    if (t.round) c.scale(w, h);
    else c.transform(w / 2, h / 2, -w / 2, h / 2, 0, 0); // a square seen from the corner
    paintTop(c, tone, t.round);
    c.restore();
    c.strokeStyle = "rgba(255,255,255,.3)"; // light on the near edge
    c.lineWidth = 1.2 * k;
    c.beginPath();
    if (t.round) c.ellipse(0, 0, w, h, 0, 0, Math.PI);
    else {
      c.moveTo(-w, 0);
      c.lineTo(0, h);
      c.lineTo(w, 0);
    }
    c.stroke();
  });
}

/** A puff of gold dust from under the feet. */
function puff(s: Anim, x: number, y: number, n: number) {
  const p = iso(x, y);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + Math.random() * 0.6;
    const v = 40 + Math.random() * 60;
    s.dust.push({ x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.5 - 30, age: 0 });
  }
}

/** The playing field; the pawn itself shows the power while you hold. `live` false = input is ignored. */
function Field({ seed, live, onScore, onEnd }: { seed: number; live: boolean; onScore: (run: Run) => void; onEnd: (run: Run) => void }) {
  const a = useRef<Anim>(freshAnim(seed));
  const art = useRef<{ k: number; pawn: HTMLCanvasElement; towers: Map<string, HTMLCanvasElement>; sky: HTMLCanvasElement | null; skySize: string } | null>(null);
  const ref = useCanvas((c, dt, w, h) => {
    const s = a.current;
    const { run } = s;
    const k = Math.min(1.25, w / 400);
    let pics = art.current;
    if (!pics || pics.k !== k) pics = art.current = { k, pawn: sprite("/play/pawn.svg", PAWN.w * k, PAWN.h * k), towers: new Map(), sky: null, skySize: "" };
    const pawnArt = pics.pawn;
    if (s.charge >= 0) s.charge = Math.max(0, Math.min(MAX_HOLD, performance.now() - s.pressed));
    s.land += dt;
    s.born += dt;
    if (s.t >= 0) {
      s.t += dt / s.fly;
      if (s.t >= 1) {
        s.t = -1;
        s.land = 0;
        if (s.how === "fall") {
          s.fall = 0.001;
          haptic.end("error");
        } else {
          haptic.hit(s.how === "center" ? "medium" : "light");
          puff(s, run.x, run.y, s.how === "center" ? 12 : 7);
          if (s.how === "center") s.ring = { x: run.x, y: run.y, r: run.course.tile(run.index).r, age: 0 };
          if (s.gained) s.floats.push({ x: run.x, y: run.y, text: `+${s.gained}`, age: 0 });
          onScore(run);
        }
      }
    }
    if (s.fall) {
      const was = s.fall;
      s.fall += dt;
      if (was < 0.55 && s.fall >= 0.55) onEnd(run);
    }
    // camera looks between the tile we stand on and the next one
    const here = run.course.tile(run.index);
    const next = run.course.tile(run.index + 1);
    const aim = iso((here.x + next.x) / 2, (here.y + next.y) / 2);
    const ease = 1 - Math.exp(-dt * 5);
    s.cam.x += (aim.x - s.cam.x) * ease;
    s.cam.y += (aim.y - s.cam.y) * ease;
    const moving = s.charge >= 0 || s.t >= 0 || s.land < 0.35 || s.born < 0.35 || (s.fall > 0 && s.fall < 1) || s.floats.length > 0 || s.dust.length > 0 || s.pull.length > 0 || !!s.ring || Math.hypot(aim.x - s.cam.x, aim.y - s.cam.y) > 0.1;
    const size = `${w}x${h}`;
    s.quiet = moving || size !== s.size ? 0 : s.quiet + dt;
    s.size = size;
    if (s.quiet > 2) return; // two spare seconds also cover the pictures that are still loading
    const at = (x: number, y: number) => {
      const p = iso(x, y);
      return { x: w / 2 + (p.x - s.cam.x) * k, y: h * 0.6 + (p.y - s.cam.y) * k };
    };
    if (!pics.sky || pics.skySize !== size) {
      pics.sky = paintSky(w, h);
      pics.skySize = size;
    }
    c.drawImage(pics.sky, 0, 0, w, h);

    const power = s.charge >= 0 ? s.charge / MAX_HOLD : 0;
    const press = easeOut(power);
    const bounce = s.charge < 0 && s.land < 0.24 && !s.fall ? Math.sin((s.land / 0.24) * Math.PI) : 0;
    // the pillar under the pawn gives way while the jump is charged, and swings when the pawn lands
    const sink = (s.charge >= 0 ? power * 14 : s.land < 0.6 && !s.fall ? 9 * Math.sin(s.land * 15) * Math.exp(-s.land * 8) : 0) * k;
    if (s.charge >= 0 && s.pull.length < 24 && Math.random() < dt * 60 * (0.2 + power * 0.7)) s.pull.push({ a: Math.random() * Math.PI * 2, r: 38 + Math.random() * 28, h: 5 + Math.random() * 48, age: 0, teal: Math.random() < 0.3 });
    // the pawn: on its tile, in the air, or falling past the edge
    let px = run.x;
    let py = run.y;
    let lift = 0;
    if (s.t >= 0) {
      px = s.from.x + (run.x - s.from.x) * s.t;
      py = s.from.y + (run.y - s.from.y) * s.t;
      lift = 4 * s.height * s.t * (1 - s.t);
    }
    const pawn = at(px, py);
    const pawnDepth = s.fall ? run.x + run.y : Infinity;
    let drawn = false;
    const paint = () => {
      drawn = true;
      // its shadow stays on the tiles and shrinks as it rises
      if (!s.fall && (isOn(run.course.tile(s.left), px, py) || isOn(here, px, py))) {
        const small = Math.max(0.4, 1 - lift / 110);
        c.fillStyle = "rgba(4,7,18,.42)";
        c.beginPath();
        c.ellipse(pawn.x + 3 * k, pawn.y + 1 * k + sink, 21 * k * small, 9 * k * small, 0, 0, Math.PI * 2);
        c.fill();
      }
      if (s.charge >= 0) {
        // the ring around the feet tightens and lights up with the power
        c.strokeStyle = "#ffd98a";
        c.globalAlpha = 0.3 + power * 0.65;
        c.lineWidth = (2 + power * 2) * k;
        c.beginPath();
        c.ellipse(pawn.x, pawn.y + sink, (36 - 14 * press) * k, (20 - 8 * press) * k, 0, 0, Math.PI * 2);
        c.stroke();
        c.globalAlpha = 1;
      }
      const drop = s.fall ? 1500 * s.fall * s.fall : 0;
      const stretch = s.t >= 0 ? Math.max(0, 1 - s.t * 4) : 0;
      const pw = PAWN.w * k * (1 + press * 0.2 + bounce * 0.1 - stretch * 0.08);
      const ph = PAWN.h * k * (1 - press * 0.4 - bounce * 0.15 + stretch * 0.12);
      c.globalAlpha = s.fall ? Math.max(0, 1 - s.fall * 1.6) : 1;
      const spin = s.t >= 0 ? easeInOut(Math.min(1, Math.max(0, (s.t - 0.08) / 0.84))) : 0;
      const angle = s.side * (s.fall ? Math.min(2.6, s.fall * 7) : spin * Math.PI * 2);
      const footY = pawn.y + 6 * k - lift * k + drop * k + (s.t < 0 && !s.fall ? sink : 0);
      c.save();
      c.translate(pawn.x, footY - ph * 0.45);
      if (angle) c.rotate(angle);
      c.drawImage(pawnArt, -pw / 2, -ph * 0.55, pw, ph);
      c.restore();
      c.globalAlpha = 1;
    };
    for (let i = run.index + 1; i >= Math.max(0, run.index - 4); i--) {
      const t = run.course.tile(i);
      if (!drawn && s.fall && t.x + t.y < pawnDepth) paint();
      const p = at(t.x, t.y);
      if (p.y > h + 80 * k) continue;
      const kind = `${t.r}${t.round ? "o" : "x"}${t.hue}`;
      let tower = pics.towers.get(kind);
      if (!tower) pics.towers.set(kind, (tower = paintTower(t, k)));
      const tw = ((t.round ? t.r * 1.2247 : t.r * 1.732) * k + 1) * 2;
      const th = (t.round ? t.r * 0.7071 : t.r) * k + 1;
      const rise = i === run.index + 1 && s.born < 0.3 ? Math.min(1, 1 - s.born / 0.3) ** 3 : 0; // the next pillar comes up out of the dark
      const since = s.t * s.fly;
      const back = s.t >= 0 && i === s.left ? s.push * 14 * k * Math.exp(-since * 8) * Math.cos(since * 16) : 0; // springs back after the push
      p.y += rise * 70 * k + (i === run.index && s.t < 0 ? sink : 0) + back;
      c.globalAlpha = 1 - rise;
      c.drawImage(tower, p.x - tw / 2, p.y - th, tw, th * 2 + DEPTH * k);
      c.globalAlpha = 1;
      if (i === run.index + 1 && s.t < 0 && !rise) {
        c.strokeStyle = "#ffe29a";
        c.lineWidth = 3 * k;
        c.beginPath();
        c.ellipse(p.x, p.y, t.r * 0.32 * k, t.r * 0.185 * k, 0, 0, Math.PI * 2);
        c.stroke();
      }
    }
    if (s.ring && (s.ring.age += dt) < 0.45) {
      const p = at(s.ring.x, s.ring.y);
      const u = s.ring.age / 0.45;
      c.strokeStyle = "#ffe29a";
      c.lineWidth = 3 * k * (1 - u);
      c.globalAlpha = 1 - u;
      c.beginPath();
      c.ellipse(p.x, p.y, s.ring.r * (0.3 + u) * 1.1 * k, s.ring.r * (0.3 + u) * 0.64 * k, 0, 0, Math.PI * 2);
      c.stroke();
      c.globalAlpha = 1;
    } else s.ring = null;
    if (!drawn) paint();
    s.pull = s.pull.filter((q) => (q.age += dt) < 0.45 && s.charge >= 0);
    for (const q of s.pull) {
      const u = q.age / 0.45;
      const near = 1 - u * u;
      c.globalAlpha = Math.min(1, u * 4) * 0.9;
      c.fillStyle = q.teal ? "#7fe0d2" : "#ffd98a";
      c.beginPath();
      c.arc(pawn.x + Math.cos(q.a) * q.r * near * k, pawn.y + sink + (Math.sin(q.a) * q.r * 0.5 * near - q.h * near - 14 * (1 - near)) * k, (2.4 - u) * k, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
    s.dust = s.dust.filter((d) => (d.age += dt) < 0.45);
    c.fillStyle = "#f3dca6";
    for (const d of s.dust) {
      const u = d.age / 0.45;
      c.globalAlpha = (1 - u) * 0.8;
      const size = (3.4 - 2 * u) * k;
      c.fillRect(w / 2 + (d.x + d.vx * d.age - s.cam.x) * k - size / 2, h * 0.6 + (d.y + d.vy * d.age + 130 * d.age * d.age - s.cam.y) * k - size / 2, size, size);
    }
    c.globalAlpha = 1;
    s.floats = s.floats.filter((f) => (f.age += dt) < 0.8);
    if (!s.floats.length) return;
    c.textAlign = "center";
    c.fillStyle = "#ffe29a";
    c.font = `800 ${30 * k}px ${getComputedStyle(c.canvas).fontFamily}`;
    for (const f of s.floats) {
      const p = at(f.x, f.y);
      c.globalAlpha = 1 - f.age / 0.8;
      c.fillText(f.text, p.x, p.y - (74 + f.age * 30) * k);
    }
    c.globalAlpha = 1;
  });

  const down = (e: ReactPointerEvent) => {
    const s = a.current;
    if (!live || s.t >= 0 || s.run.dead || s.charge >= 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    s.charge = 0;
    s.pressed = e.timeStamp;
  };
  const up = (e: ReactPointerEvent) => {
    const s = a.current;
    if (s.charge < 0) return;
    const ms = Math.round(Math.max(0, Math.min(MAX_HOLD, e.timeStamp - s.pressed))); // the finger's own time, not the time of the last frame
    s.charge = -1;
    if (!live || ms < 1) return;
    s.from = { x: s.run.x, y: s.run.y };
    s.side = s.run.course.tile(s.run.index + 1).x > s.run.course.tile(s.run.index).x ? 1 : -1;
    s.height = 41 + ms * SPEED * 0.18;
    s.fly = 0.4 + ms * SPEED * 0.0007;
    s.left = s.run.index;
    s.push = ms / MAX_HOLD;
    puff(s, s.run.x, s.run.y, 6);
    const r = s.run.jump(ms);
    s.how = r.how;
    s.gained = r.gained;
    if (r.gained) s.born = 0.1 - s.fly; // the pillar after that one starts to rise just before the landing
    s.t = 0;
  };
  return (
    <canvas ref={ref} className="field" onPointerDown={down} onPointerUp={up} onPointerCancel={() => (a.current.charge = -1)} onContextMenu={(e) => e.preventDefault()} />
  );
}

const newSeed = () => Math.floor(Math.random() * 2 ** 31);

export function JumpSolo({ onExit, onDuel, best }: { onExit: () => void; onDuel: () => Promise<void>; best: number }) {
  useTint(NIGHT);
  const [seed, setSeed] = useState(newSeed);
  const [score, setScore] = useState(0);
  const [over, setOver] = useState<{ run: Run; score: number; before: number; points?: number; record?: boolean } | null>(null);
  const [top, setTop] = useState(best);
  useEffect(() => setTop((t) => Math.max(t, best)), [best]);
  const end = (run: Run) => {
    const before = top;
    setOver({ run, score: run.score, before });
    deliver<{ points: number; best: number; record: boolean }>("solo", newRunId(), { game: "jump", data: { seed, holds: run.holds } }).then(
      (r) => {
        setOver((o) => (o?.run === run ? { ...o, points: r.points, record: r.record && run.score > 0 } : o)); // it may come during the next game
        setTop(r.best);
        if (r.record && run.score > 0) haptic.end("success");
      },
      (e) => toast((e as Error).message),
    );
  };
  return (
    <main className="arcade dusk">
      <Field key={seed} seed={seed} live={!over} onScore={(r) => setScore(r.score)} onEnd={end} />
      <Back onBack={onExit} />
      {!over && <div className="hud"><b key={score} className="pop">{score}</b>{top > 0 && <span>Rekord {top}</span>}</div>}
      {!over && !score && <p className="tip">Bosib turing, qo'yib yuboring. O'rtaga tushsa, ball ko'payadi.</p>}
      {over && (
        <section className="over-field">
          <b className="huge">{over.score}</b>
          <h2>{over.record ? "Yangi rekord" : "O'yin tugadi"}</h2>
          <p>{over.record ? (over.before ? `Oldingisi ${over.before} edi.` : "Bu birinchi rekordingiz.") : `Rekord ${Math.max(top, over.score)}.`}{over.points ? ` Reytingga +${over.points} ball.` : ""}</p>
          <footer>
            <Button onClick={() => { setSeed(newSeed()); setScore(0); setOver(null); }}>Yana</Button>
            <div className="pair">
              <Button kind="line" onClick={onDuel}>Duel ochish</Button>
              <Button kind="line" disabled={!top} onClick={() => attempt(api("brag", { game: "jump" }).then(() => toast("Guruhga yuborildi")))}>Maqtanish</Button>
            </div>
          </footer>
        </section>
      )}
    </main>
  );
}

interface DuelView {
  seats: { id: string; name: string }[];
  seed: number;
  startAt: number;
  length: number;
  scores: Record<string, number>;
  over: boolean;
}
export function DuelRoom({ room, act, exit, watching }: TableProps) {
  const g = room.game as DuelView;
  useTint(NIGHT);
  /** before the start, playing, or out of time; only these changes re-render the field */
  const stage = () => {
    const now = Date.now() + clockSkew;
    return now < g.startAt ? "wait" : now < g.startAt + g.length ? "play" : "end";
  };
  const [at, setAt] = useState(stage);
  const [attemptNo, setAttemptNo] = useState(0);
  const best = useRef<{ score: number; holds: number[] }>({ score: 0, holds: [] });
  const [mine, setMine] = useState(0);
  const sentAt = useRef(0);
  const closed = useRef(false);

  useEffect(() => {
    if (g.over) return;
    const now = () => Date.now() + clockSkew;
    const a = setTimeout(() => setAt("play"), Math.max(0, g.startAt - now()));
    const b = setTimeout(() => setAt("end"), Math.max(0, g.startAt + g.length - now()));
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, [g.over, g.startAt, g.length]);
  useEffect(() => {
    if (watching || at !== "end" || g.over || closed.current) return;
    closed.current = true;
    void attempt(act({ type: "run", holds: best.current.holds, done: true }));
  }, [at, watching, act, g.over]);

  const score = (run: Run) => {
    if (run.score <= best.current.score || closed.current) return;
    best.current = { score: run.score, holds: run.holds.slice() };
    setMine(run.score);
    if (Date.now() - sentAt.current < 1000) return;
    sentAt.current = Date.now();
    void act({ type: "run", holds: best.current.holds }).catch(() => undefined);
  };
  const table = g.seats.map((s) => ({ ...s, score: s.id === me() ? Math.max(mine, g.scores[s.id] ?? 0) : (g.scores[s.id] ?? 0) })).sort((a, b) => b.score - a.score);
  const lead = Math.max(1, table[0]?.score ?? 1);
  return (
    <main className="arcade dusk">
      <Field key={attemptNo} seed={g.seed} live={!watching && !g.over && at === "play"} onScore={score} onEnd={() => setAttemptNo((n) => n + 1)} />
      <Back onBack={exit} />
      <ul className="race">
        {table.map((s) => (
          <li key={s.id}>
            <span className="row"><Plate id={s.id} name={s.name} size={30} /><strong>{s.score}</strong></span>
            <span className="who">{s.id === me() ? "Siz" : s.name}</span>
            <u><i style={{ transform: `scaleX(${s.score / lead})` }} /></u>
          </li>
        ))}
      </ul>
      {!g.over && at !== "end" && (
        <div className={`hud ${table.length > 4 ? "low" : ""}`}><b>{at === "wait" ? <Seconds key="wait" deadline={g.startAt} /> : <Seconds key="play" deadline={g.startAt + g.length} />}</b><span>{at === "wait" ? "soniyadan keyin boshlanadi" : "soniya qoldi"}</span></div>
      )}
    </main>
  );
}
