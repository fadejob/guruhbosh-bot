import { useEffect, useRef, useState } from "react";
import { MAX_HOLD, Run, SPEED, type Landing, type Tile } from "@/modules/arcade/rules/jump";
import { api, clockSkew, me } from "./api";
import type { TableProps } from "./Room";
import { haptic } from "./tg";
import { Back, Button, attempt, newRunId, toast, useCanvas } from "./ui";

const HUES: [top: string, left: string, right: string][] = [
  ["#ffffff", "#cfc8f6", "#b1a7ec"],
  ["#ffd873", "#eeb434", "#d59819"],
  ["#ff9d86", "#ea6f55", "#cf5239"],
  ["#8fe3c4", "#55bd96", "#3b9f7a"],
  ["#9ccbff", "#5f9fe6", "#4482c9"],
];
const BG_TOP = "#6c5fd6";
const BG_LOW = "#4a3eb0";
const DEPTH = 74;
const FLY = 0.42; // seconds in the air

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
  shake: number;
}
const freshAnim = (seed: number): Anim => ({ run: new Run(seed), charge: -1, t: -1, from: { x: 0, y: 0 }, how: "stay", gained: 0, fall: 0, land: 9, cam: { x: 0, y: 0 }, floats: [], shake: 0 });

/** The course grows up-right and up-left on an isometric plane. */
const iso = (x: number, y: number) => ({ x: (x - y) * 0.866, y: -(x + y) * 0.5 });

function drawTile(c: CanvasRenderingContext2D, t: Tile, sx: number, sy: number, k: number, press: number, target: boolean) {
  const [top, left, right] = HUES[t.hue];
  const rx = t.r * 1.2247 * k;
  const ry = t.r * 0.7071 * k;
  const y = sy + press * k;
  const d = DEPTH * k - press * k;
  if (t.round) {
    c.fillStyle = left;
    c.beginPath();
    c.ellipse(sx, y + d, rx, ry, 0, 0, Math.PI);
    c.lineTo(sx - rx, y);
    c.lineTo(sx + rx, y);
    c.fill();
    c.fillStyle = right;
    c.beginPath();
    c.ellipse(sx, y + d, rx, ry, 0, 0, Math.PI / 2);
    c.lineTo(sx, y);
    c.lineTo(sx + rx, y);
    c.fill();
    c.fillStyle = top;
    c.beginPath();
    c.ellipse(sx, y, rx, ry, 0, 0, Math.PI * 2);
    c.fill();
  } else {
    const w = t.r * 1.732 * k; // half diagonal of the square's top face
    const h = t.r * k;
    const quad = (color: string, p: number[]) => {
      c.fillStyle = color;
      c.beginPath();
      c.moveTo(p[0], p[1]);
      for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
      c.fill();
    };
    quad(left, [sx - w, y, sx, y + h, sx, y + h + d, sx - w, y + d]);
    quad(right, [sx + w, y, sx, y + h, sx, y + h + d, sx + w, y + d]);
    quad(top, [sx, y - h, sx + w, y, sx, y + h, sx - w, y]);
  }
  if (target) {
    c.fillStyle = "rgba(43,35,80,.22)";
    c.beginPath();
    c.ellipse(sx, y, rx * 0.2, ry * 0.2, 0, 0, Math.PI * 2);
    c.fill();
  }
}

function drawPawn(c: CanvasRenderingContext2D, x: number, y: number, k: number, squash: number, spin: number, alpha: number) {
  c.save();
  c.globalAlpha = alpha;
  c.translate(x, y - 22 * k);
  c.rotate(spin);
  c.translate(0, 22 * k);
  const h = 1 - squash * 0.42;
  c.scale(k * (1 + squash * 0.22), k * h);
  c.fillStyle = "#2b2350";
  c.beginPath();
  c.moveTo(-12, -3);
  c.quadraticCurveTo(-9, -28, 0, -32);
  c.quadraticCurveTo(9, -28, 12, -3);
  c.ellipse(0, -3, 12, 6, 0, 0, Math.PI);
  c.fill();
  c.beginPath();
  c.arc(0, -40, 10.5, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "rgba(255,255,255,.28)";
  c.beginPath();
  c.arc(-3.5, -43, 3, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

/** The playing field. `live` false = input is ignored. */
function Field({ seed, live, onScore, onEnd }: { seed: number; live: boolean; onScore: (run: Run) => void; onEnd: (run: Run) => void }) {
  const a = useRef<Anim>(freshAnim(seed));
  const ref = useCanvas((c, dt, w, h) => {
    const s = a.current;
    const { run } = s;
    const k = Math.min(1.25, w / 400);
    if (s.charge >= 0) s.charge = Math.min(MAX_HOLD, s.charge + dt * 1000);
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
    const at = (x: number, y: number) => {
      const p = iso(x, y);
      return { x: w / 2 + (p.x - s.cam.x) * k, y: h * 0.56 + (p.y - s.cam.y) * k };
    };
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, BG_TOP);
    g.addColorStop(1, BG_LOW);
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);

    const squash = s.charge >= 0 ? Math.min(1, s.charge / 750) : s.land < 0.16 ? Math.sin((s.land / 0.16) * Math.PI) * 0.35 : 0;
    // the pawn: on its tile, in the air, or falling past the edge
    let px = run.x;
    let py = run.y;
    let lift = 0;
    let spin = 0;
    if (s.t >= 0) {
      px = s.from.x + (run.x - s.from.x) * s.t;
      py = s.from.y + (run.y - s.from.y) * s.t;
      lift = 4 * 92 * s.t * (1 - s.t);
      const dir = iso(run.x - s.from.x, run.y - s.from.y).x >= 0 ? 1 : -1;
      spin = s.how === "stay" ? 0 : dir * s.t * Math.PI * 2;
    }
    const pawn = at(px, py);
    const pawnDepth = s.fall ? run.x + run.y : Infinity;
    let drawn = false;
    const paint = () => {
      drawn = true;
      if (!s.fall && !lift) {
        c.fillStyle = "rgba(43,35,80,.25)";
        c.beginPath();
        c.ellipse(pawn.x, pawn.y, 15 * k, 8 * k, 0, 0, Math.PI * 2);
        c.fill();
      }
      const drop = s.fall ? 620 * s.fall * s.fall : 0;
      drawPawn(c, pawn.x, pawn.y + (squash && s.charge >= 0 ? squash * 9 * k : 0) - lift * k + drop * k, k, squash, spin, s.fall ? Math.max(0, 1 - s.fall * 1.6) : 1);
    };
    const standing = s.t >= 0 && s.how !== "fall" && s.how !== "stay" ? run.index - 1 : run.index;
    for (let i = run.index + 1; i >= Math.max(0, run.index - 4); i--) {
      const t = run.course.tile(i);
      if (!drawn && s.fall && t.x + t.y < pawnDepth) paint();
      const p = at(t.x, t.y);
      if (p.y > h + 80 * k) continue;
      drawTile(c, t, p.x, p.y, k, i === standing && s.charge >= 0 ? squash * 9 : 0, i === run.index + 1 && s.t < 0);
    }
    if (!drawn) paint();
    c.textAlign = "center";
    s.floats = s.floats.filter((f) => (f.age += dt) < 0.8);
    for (const f of s.floats) {
      const p = at(f.x, f.y);
      c.globalAlpha = 1 - f.age / 0.8;
      c.fillStyle = "#fff";
      c.font = `800 ${24 * k}px system-ui, sans-serif`;
      c.fillText(f.text, p.x, p.y - (62 + f.age * 46) * k);
      c.globalAlpha = 1;
    }
  });

  const down = (e: React.PointerEvent) => {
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
  return <canvas ref={ref} className="field" onPointerDown={down} onPointerUp={up} onPointerCancel={up} onContextMenu={(e) => e.preventDefault()} />;
}

const newSeed = () => Math.floor(Math.random() * 2 ** 31);

export function JumpSolo({ onExit, onDuel, best }: { onExit: () => void; onDuel: () => Promise<void>; best: number }) {
  const [seed, setSeed] = useState(newSeed);
  const [score, setScore] = useState(0);
  const [over, setOver] = useState<{ score: number; points?: number; record?: boolean } | null>(null);
  const [top, setTop] = useState(best);
  useEffect(() => setTop((t) => Math.max(t, best)), [best]);
  const end = (run: Run) => {
    setOver({ score: run.score });
    api<{ points: number; best: number; record: boolean }>("solo", { game: "jump", run: newRunId(), data: { seed, holds: run.holds } }).then(
      (r) => {
        setOver({ score: run.score, points: r.points, record: r.record && run.score > 0 });
        setTop(r.best);
        if (r.record && run.score > 0) haptic.end("success");
      },
      (e) => toast((e as Error).message),
    );
  };
  return (
    <main className="arcade">
      <Field key={seed} seed={seed} live={!over} onScore={(r) => setScore(r.score)} onEnd={end} />
      <Back onBack={onExit} dark />
      <div className="hud"><b>{score}</b>{top > 0 && <span>Rekord {top}</span>}</div>
      {!score && !over && <p className="tip">Bosib turing va qo'yib yuboring. O'rtaga tushsa, ball ko'payadi.</p>}
      {over && (
        <div className="result">
          <h2>{over.record ? `Yangi rekord: ${over.score}` : `${over.score} ball`}</h2>
          {!!over.points && <p className="gain">Reytingga +{over.points}</p>}
          <Button onClick={() => { setSeed(newSeed()); setScore(0); setOver(null); }}>Yana</Button>
          <div className="row">
            <Button kind="soft" onClick={onDuel}>Duel ochish</Button>
            <Button kind="soft" disabled={!top} onClick={() => attempt(api("brag", { game: "jump" }).then(() => toast("Guruhga yuborildi")))}>Maqtanish</Button>
          </div>
        </div>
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
  const [now, setNow] = useState(() => Date.now() + clockSkew);
  const [attemptNo, setAttemptNo] = useState(0);
  const best = useRef<{ score: number; holds: number[] }>({ score: 0, holds: [] });
  const [mine, setMine] = useState(0);
  const sentAt = useRef(0);
  const closed = useRef(false);
  const left = Math.ceil((g.startAt + g.length - now) / 1000);
  const wait = Math.ceil((g.startAt - now) / 1000);
  const live = !watching && !g.over && wait <= 0 && left > 0;

  useEffect(() => {
    if (g.over) return;
    const id = setInterval(() => setNow(Date.now() + clockSkew), 200);
    return () => clearInterval(id);
  }, [g.over]);
  useEffect(() => {
    if (watching || left > 0 || closed.current) return;
    closed.current = true;
    void attempt(act({ type: "run", holds: best.current.holds, done: true }));
  }, [left, watching, act]);

  const score = (run: Run) => {
    if (run.score <= best.current.score || closed.current) return;
    best.current = { score: run.score, holds: run.holds.slice() };
    setMine(run.score);
    if (Date.now() - sentAt.current < 1500) return;
    sentAt.current = Date.now();
    void act({ type: "run", holds: best.current.holds }).catch(() => undefined);
  };
  const table = g.seats.map((s) => ({ ...s, score: s.id === me() ? Math.max(mine, g.scores[s.id] ?? 0) : (g.scores[s.id] ?? 0) })).sort((a, b) => b.score - a.score);
  return (
    <main className="arcade">
      <Field key={attemptNo} seed={g.seed} live={live} onScore={score} onEnd={() => setAttemptNo((n) => n + 1)} />
      <Back onBack={exit} dark />
      <div className="hud"><b>{g.over ? 0 : Math.max(0, Math.min(left, g.length / 1000))}</b><span>soniya</span></div>
      <ul className="race">{table.map((s) => <li key={s.id} className={s.id === me() ? "me" : ""}><span>{s.name}</span><b>{s.score}</b></li>)}</ul>
      {wait > 0 && !g.over && <div className="count" key={wait}>{wait}</div>}
    </main>
  );
}
