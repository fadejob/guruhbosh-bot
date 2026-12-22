import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { MAX_HOLD, Run, SPEED, type Landing, type Tile } from "@/modules/arcade/rules/jump";
import { api, clockSkew, me } from "./api";
import type { TableProps } from "./Room";
import { haptic } from "./tg";
import { Back, Button, Plate, Seconds, attempt, layer, newRunId, sprite, toast, useCanvas, useTint } from "./ui";

type Rgb = [number, number, number];
/** Stone and wood in evening light: top, left wall, right wall, inlay. */
const TONES: { top: string; left: Rgb; right: Rgb; line: string }[] = [
  { top: "#e3c08a", left: [185, 138, 80], right: [143, 101, 53], line: "#a47c46" },
  { top: "#cfd3d8", left: [152, 160, 169], right: [116, 125, 136], line: "#a3abb4" },
  { top: "#d9ab72", left: [168, 118, 64], right: [128, 86, 44], line: "#96693a" },
  { top: "#bcc3cb", left: [135, 145, 157], right: [100, 111, 124], line: "#8d97a2" },
  { top: "#ece3cf", left: [190, 180, 158], right: [150, 140, 119], line: "#b3a88e" },
];
const DEPTH = 420; // walls fade into the haze
const FLY = 0.42; // seconds in the air
const PAWN = { w: 40, h: 67 };

interface Anim {
  run: Run;
  charge: number; // ms held, or -1
  t: number; // flight progress 0..1, or -1
  from: { x: number; y: number };
  how: Landing;
  gained: number;
  fall: number;
  land: number; // seconds since landing
  cam: { x: number; y: number };
  floats: { x: number; y: number; text: string; age: number }[];
  quiet: number; // seconds without any motion: then the last picture simply stays
  size: string;
}
const freshAnim = (seed: number): Anim => ({ run: new Run(seed), charge: -1, t: -1, from: { x: 0, y: 0 }, how: "stay", gained: 0, fall: 0, land: 9, cam: { x: 0, y: 0 }, floats: [], quiet: 0, size: "" });

/** The course grows up-right and up-left on an isometric plane. */
const iso = (x: number, y: number) => ({ x: (x - y) * 0.866, y: -(x + y) * 0.5 });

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
      fade.addColorStop(0.35, `rgba(${r},${g},${b},.8)`);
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
    const outline = (s: number) => {
      c.beginPath();
      if (t.round) c.ellipse(0, 0, w * s, h * s, 0, 0, Math.PI * 2);
      else {
        c.moveTo(0, -h * s);
        c.lineTo(w * s, 0);
        c.lineTo(0, h * s);
        c.lineTo(-w * s, 0);
        c.closePath();
      }
    };
    c.fillStyle = tone.top;
    outline(1);
    c.fill();
    c.strokeStyle = tone.line;
    c.lineWidth = 1.5 * k;
    outline(0.76);
    c.stroke();
  });
}

/** The playing field and the bar that fills while you hold. `live` false = input is ignored. */
function Field({ seed, live, onScore, onEnd }: { seed: number; live: boolean; onScore: (run: Run) => void; onEnd: (run: Run) => void }) {
  const a = useRef<Anim>(freshAnim(seed));
  const power = useRef<HTMLElement>(null);
  const art = useRef<{ k: number; pawn: HTMLCanvasElement; towers: Map<string, HTMLCanvasElement>; sky: { h: number; fill: CanvasGradient } | null } | null>(null);
  const ref = useCanvas((c, dt, w, h) => {
    const s = a.current;
    const { run } = s;
    const k = Math.min(1.25, w / 400);
    let pics = art.current;
    if (!pics || pics.k !== k) pics = art.current = { k, pawn: sprite("/play/pawn.svg", PAWN.w * k, PAWN.h * k), towers: new Map(), sky: null };
    const pawnArt = pics.pawn;
    if (s.charge >= 0) s.charge = Math.min(MAX_HOLD, s.charge + dt * 1000);
    if (power.current) power.current.style.transform = `scaleX(${s.charge > 0 ? s.charge / MAX_HOLD : 0})`;
    s.land += dt;
    if (s.t >= 0) {
      s.t += dt / FLY;
      if (s.t >= 1) {
        s.t = -1;
        s.land = 0;
        if (s.how === "fall") {
          s.fall = 0.001;
          haptic.end("error");
        } else {
          haptic.hit(s.how === "center" ? "medium" : "light");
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
    const moving = s.charge >= 0 || s.t >= 0 || s.land < 0.2 || (s.fall > 0 && s.fall < 1) || s.floats.length > 0 || Math.hypot(aim.x - s.cam.x, aim.y - s.cam.y) > 0.1;
    const size = `${w}x${h}`;
    s.quiet = moving || size !== s.size ? 0 : s.quiet + dt;
    s.size = size;
    if (s.quiet > 2) return; // two spare seconds also cover the pictures that are still loading
    const at = (x: number, y: number) => {
      const p = iso(x, y);
      return { x: w / 2 + (p.x - s.cam.x) * k, y: h * 0.6 + (p.y - s.cam.y) * k };
    };
    let sky = pics.sky;
    if (!sky || sky.h !== h) {
      const fill = c.createLinearGradient(0, 0, 0, h);
      fill.addColorStop(0, "#222d3a");
      fill.addColorStop(0.45, "#3c4b5d");
      fill.addColorStop(0.78, "#8a6a60");
      fill.addColorStop(1, "#c98a5c");
      sky = pics.sky = { h, fill };
    }
    c.fillStyle = sky.fill;
    c.fillRect(0, 0, w, h);

    const squash = s.charge >= 0 ? Math.min(1, s.charge / 750) : s.land < 0.12 ? Math.sin((s.land / 0.12) * Math.PI) * 0.2 : 0;
    // the pawn: on its tile, in the air, or falling past the edge
    let px = run.x;
    let py = run.y;
    let lift = 0;
    if (s.t >= 0) {
      px = s.from.x + (run.x - s.from.x) * s.t;
      py = s.from.y + (run.y - s.from.y) * s.t;
      lift = 4 * 92 * s.t * (1 - s.t);
    }
    const pawn = at(px, py);
    const pawnDepth = s.fall ? run.x + run.y : Infinity;
    let drawn = false;
    const paint = () => {
      drawn = true;
      if (!s.fall && !lift) {
        c.fillStyle = "rgba(23,24,26,.3)";
        c.beginPath();
        c.ellipse(pawn.x + 3 * k, pawn.y + 1 * k, 21 * k, 9 * k, 0, 0, Math.PI * 2);
        c.fill();
      }
      const drop = s.fall ? 620 * s.fall * s.fall : 0;
      const pw = PAWN.w * k * (1 + squash * 0.16);
      const ph = PAWN.h * k * (1 - squash * 0.3);
      c.globalAlpha = s.fall ? Math.max(0, 1 - s.fall * 1.6) : 1;
      c.drawImage(pawnArt, pawn.x - pw / 2, pawn.y + 6 * k - ph - lift * k + drop * k, pw, ph);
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
      c.drawImage(tower, p.x - tw / 2, p.y - th, tw, th * 2 + DEPTH * k);
      if (i === run.index + 1 && s.t < 0) {
        c.strokeStyle = "#c8102e";
        c.lineWidth = 4.5 * k;
        c.beginPath();
        c.ellipse(p.x, p.y, t.r * 0.32 * k, t.r * 0.185 * k, 0, 0, Math.PI * 2);
        c.stroke();
      }
    }
    if (!drawn) paint();
    s.floats = s.floats.filter((f) => (f.age += dt) < 0.8);
    if (!s.floats.length) return;
    c.textAlign = "center";
    c.fillStyle = "#f3f1ec";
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
  };
  const up = () => {
    const s = a.current;
    if (s.charge < 0) return;
    const ms = Math.round(s.charge);
    s.charge = -1;
    if (!live || ms * SPEED < 6) return; // an accidental touch is not a jump
    s.from = { x: s.run.x, y: s.run.y };
    const r = s.run.jump(ms);
    s.how = r.how;
    s.gained = r.gained;
    s.t = 0;
  };
  return (
    <>
      <canvas ref={ref} className="field" onPointerDown={down} onPointerUp={up} onPointerCancel={up} onContextMenu={(e) => e.preventDefault()} />
      <div className="power" aria-hidden><i ref={power} /></div>
    </>
  );
}

const newSeed = () => Math.floor(Math.random() * 2 ** 31);

export function JumpSolo({ onExit, onDuel, best }: { onExit: () => void; onDuel: () => Promise<void>; best: number }) {
  useTint("#222d3a");
  const [seed, setSeed] = useState(newSeed);
  const [score, setScore] = useState(0);
  const [over, setOver] = useState<{ score: number; before: number; points?: number; record?: boolean } | null>(null);
  const [top, setTop] = useState(best);
  useEffect(() => setTop((t) => Math.max(t, best)), [best]);
  const end = (run: Run) => {
    const before = top;
    setOver({ score: run.score, before });
    api<{ points: number; best: number; record: boolean }>("solo", { game: "jump", run: newRunId(), data: { seed, holds: run.holds } }).then(
      (r) => {
        setOver({ score: run.score, before, points: r.points, record: r.record && run.score > 0 });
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
      {!over && <div className="hud"><b>{score}</b>{top > 0 && <span>Rekord {top}</span>}</div>}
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
  useTint("#222d3a");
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
