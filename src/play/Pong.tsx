import { BOT_NAME } from "@/modules/arcade/rules/types";
import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { GOAL, TOUCH, ballAt, flightTime, isOver, meets, serveLegs, strikePower, strokeLegs, youServe, type Leg } from "@/modules/arcade/rules/pong";
import { api, soloLevel } from "./api";
import { deliver } from "./outbox";
import { Rackets } from "./Art";
import { haptic } from "./tg";
import { Back, Button, Finale, attempt, layer, newRunId, sprite, toast, useCanvas, useTint } from "./ui";

/** Table: x from -1 to 1, y from 0 (you) to 1 (computer), h = height over the table. */
interface Shot {
  legs: Leg[];
  t: number;
  arrive: number; // when the ball reaches the receiver's end
  x0: number;
  y0: number; // how far over the table it was struck
  x1: number; // where it gets there; the ball never turns on its way
  up: boolean; // flies towards the computer
  missed: boolean;
}
interface State {
  shot: Shot | null;
  pause: number;
  mine: number;
  his: number;
  rally: number; // your returns in this rally
  best: number;
  hits: number;
  px: number; // your racket
  py: number; // how far forward it is held, 0 = your end of the table
  vx: number;
  flick: number; // speed of the finger lately, in half-widths of the table per second
  seen: { x: number; y: number; t: number; v: number } | null; // last place of the finger
  power: number; // of the last stroke
  tx: number;
  ty: number;
  ax: number; // computer's racket
  pz: number; // height of both rackets
  az: number;
  aim: number;
  swing: number;
  aswing: number;
  began: number;
  over: boolean;
}
const LEVELS = [
  { speed: 1.0, slip: 0.24, pace: 1.0, wide: 0.45 },
  { speed: 1.55, slip: 0.157, pace: 0.88, wide: 0.7 },
  { speed: 2.3, slip: 0.102, pace: 0.76, wide: 0.9 },
];
export const FRONT = 0.3; // your racket goes this far forward: the ball bounces there, and only after the bounce may it be struck
export const PAST = -0.25; // a missed ball leaves the picture here; the perspective ends a little further on
export const NEAR = 0.8; // your end and the vanishing line, as shares of the screen height
export const HORIZON = 0.2;
export const HAND = 0.2; // height of the ball in the server's hand
export const TOSS = 0.5; // seconds from throwing the ball up to striking it on its way down
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const fresh = (): State => ({ shot: null, pause: 0.8, mine: 0, his: 0, rally: 0, best: 0, hits: 0, px: 0, py: 0, vx: 0, flick: 0, seen: null, power: 1, tx: 0, ty: 0, ax: 0, pz: 0.1, az: 0.13, aim: 0, swing: 9, aswing: 9, began: Date.now(), over: false });

type Point = { x: number; y: number };
export interface Scene {
  w: number;
  h: number;
  half: number;
  at: (x: number, y: number, z?: number) => Point & { k: number };
  back: HTMLCanvasElement; // room and table
  net: HTMLCanvasElement;
  red: HTMLCanvasElement;
  black: HTMLCanvasElement;
  still: boolean; // the empty table is already on screen: a menu above it costs no frames
}

/** Everything that stands still, painted once per screen size. */
export function buildScene(w: number, h: number): Scene {
  const near = h * NEAR;
  const horizon = h * HORIZON;
  const half = Math.min(w * 0.45, h * 0.3);
  const at = (x: number, y: number, z = 0) => {
    const k = 1 / (1 + 1.1 * y);
    return { x: w / 2 + x * half * k, y: horizon + (near - horizon) * (k - 0.24) * 1.315 - z * half * 1.5 * k, k };
  };
  const back = layer(w, h, (c) => {
    c.fillStyle = "#0b0f14";
    c.fillRect(0, 0, w, h);
    const glow = c.createRadialGradient(w / 2, h * 0.34, 0, w / 2, h * 0.34, h * 0.55);
    glow.addColorStop(0, "#2c3c4b");
    glow.addColorStop(1, "rgba(11,15,20,0)");
    c.fillStyle = glow;
    c.fillRect(0, 0, w, h);
    const path = (pts: Point[]) => {
      c.beginPath();
      pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
      c.closePath();
    };
    const table = [at(-1, 0), at(1, 0), at(1, 1), at(-1, 1)];
    const [a, b] = table;
    c.fillStyle = "#08203c";
    path([a, b, { x: b.x, y: b.y + 11 }, { x: a.x, y: a.y + 11 }]);
    c.fill();
    const top = c.createLinearGradient(0, table[2].y, 0, a.y);
    top.addColorStop(0, "#0f3a70");
    top.addColorStop(1, "#164f93");
    c.fillStyle = top;
    path(table);
    c.fill();
    c.strokeStyle = "#f3f1ec";
    c.lineJoin = "miter";
    c.lineWidth = 3;
    c.stroke();
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(at(0, 0).x, at(0, 0).y);
    c.lineTo(at(0, 1).x, at(0, 1).y);
    c.stroke();
  });
  const net = layer(w, h, (c) => {
    const l = at(-1.08, 0.5);
    const r = at(1.08, 0.5);
    const top = half * 0.17 * l.k;
    c.fillStyle = "rgba(8,16,26,.62)";
    c.fillRect(l.x, l.y - top, r.x - l.x, top);
    c.fillStyle = "#f3f1ec";
    c.fillRect(l.x, l.y - top - 2, r.x - l.x, 3);
  });
  const size = half * 0.5;
  return { still: false, w, h, half, at, back, net, red: sprite("/play/racket-red.svg", size, size * 1.6), black: sprite("/play/racket-black.svg", size, size * 1.6) };
}

export function Pong({ onExit, onDuel, best }: { onExit: () => void; onDuel?: () => void; best: number }) {
  useTint("#0b0f14");
  const scene = useRef<Scene | null>(null);
  const [level, setLevel] = useState(1); // set at the start of every game
  const [phase, setPhase] = useState<"menu" | "play" | "over">("menu");
  const [score, setScore] = useState([0, 0]);
  const [rally, setRally] = useState(0);
  const [end, setEnd] = useState<{ won: boolean; rally: number; points?: number; best?: number; record?: boolean } | null>(null);
  const st = useRef<State>(fresh());

  const send = (s: State, up: boolean, legs: Leg[], x0: number, x1: number, y0 = 0) => {
    s.shot = { legs, t: 0, arrive: flightTime(legs), x0, x1, y0, up, missed: false };
    s.hits++;
    const L = LEVELS[level];
    // a hard ball is hard to reach for the computer as well
    if (up) s.aim = x1 + (Math.random() * 2 - 1) * L.slip * (1 + s.hits * 0.02) * (1 + Math.max(0, s.power - 1) * 1.7);
  };
  const pace = (s: State) => 0.8 * LEVELS[level].pace * Math.max(0.72, 1 - s.hits * 0.012);
  const ballOf = (f: Shot, t = f.t) => {
    const p = ballAt(f.legs, t);
    return { x: f.x0 + (f.x1 - f.x0) * p.y, y: f.up ? f.y0 + (1 - f.y0) * p.y : 1 - p.y, z: p.z };
  };
  const point = (s: State, mine: boolean) => {
    if (mine) s.mine++;
    else s.his++;
    s.shot = null;
    s.pause = 0.9;
    s.rally = 0;
    s.hits = 0;
    haptic.end(mine ? "success" : "error");
    setScore([s.mine, s.his]);
    setRally(0);
    if (isOver(s.mine, s.his)) {
      s.over = true;
      setPhase("over");
      const mine = { won: s.mine > s.his, rally: s.best };
      setEnd(mine);
      deliver<{ points: number; best: number; record: boolean }>("solo", newRunId(), { game: "pong", data: { mine: s.mine, his: s.his, rally: s.best, ms: Date.now() - s.began } }).then(
        (r) => setEnd((x) => (x === mine ? { ...mine, ...r } : x)), // it may come during the next game
        (e) => toast((e as Error).message),
      );
    }
  };

  const ref = useCanvas((c, dt, w, h) => {
    const s = st.current;
    const L = LEVELS[level];
    // ---- motion ----
    if (phase === "play" && !s.over) {
      const k = 1 - Math.exp(-dt * 38);
      const ox = s.px;
      const oy = s.py;
      s.px += (s.tx - s.px) * k;
      s.py += ((!s.shot && youServe(s.mine, s.his) ? 0 : s.ty) - s.py) * k; // a serve is struck from behind the end line
      s.vx = s.vx * 0.7 + ((s.px - ox) / dt) * 0.3;
      s.flick *= Math.exp(-dt * 6); // a flick just before the contact still counts
      s.swing += dt;
      s.aswing += dt;
      const goal = s.shot?.up ? s.aim : 0;
      s.ax += clamp((goal - s.ax) * Math.min(1, dt * 14), -L.speed * dt, L.speed * dt);
      if (!s.shot) {
        s.pause -= dt;
        if (s.pause <= 0) {
          const mineServes = youServe(s.mine, s.his);
          s.power = mineServes ? clamp(strikePower(s.flick), 0.85, 1.4) : 0.95 + Math.random() * 0.1 * (level + 1);
          const legs = serveLegs(HAND, pace(s) / s.power);
          if (mineServes) send(s, true, legs, clamp(s.px, -0.9, 0.9), clamp(s.px * -0.5, -0.6, 0.6));
          else send(s, false, legs, s.ax, (Math.random() * 2 - 1) * 0.5);
          if (mineServes) s.swing = 0;
          else s.aswing = 0;
          haptic.hit("light");
        }
      } else {
        const b = s.shot;
        const was = b.t;
        b.t += dt;
        const arrive = b.arrive;
        if (b.up) {
          const contact = b.legs[b.legs.length - 1].z1;
          if (was < arrive && b.t >= arrive) {
            if (Math.abs(s.ax - b.x1) <= TOUCH) {
              s.aswing = 0;
              // a stronger computer plays away from your racket, and a smash comes back faster than a soft ball
              const away = s.px > 0 ? -1 : 1;
              s.power = clamp(0.95 + Math.random() * 0.12 * level + (s.power - 1) * 0.35, 0.8, 1.25);
              send(s, false, strokeLegs(contact, pace(s), s.power), b.x1, clamp((Math.random() < 0.35 + level * 0.2 ? away * Math.random() : Math.random() * 2 - 1) * L.wide, -0.92, 0.92));
            } else b.missed = true;
          }
        } else if (!b.missed) {
          // the racket meets the ball where it is held, but never before the ball has bounced
          const till = Math.min(b.t, arrive);
          const met = meets([ballOf(b, was), ballOf(b, till)], [{ x: ox, y: oy }, { x: s.px, y: s.py }], 1 - b.legs[b.legs.length - 1].from);
          if (met !== null) {
            const ball = ballOf(b, was + (till - was) * met);
            s.pz = Math.max(0.08, ball.z); // the blade is seen where it struck
            s.swing = 0;
            s.rally++;
            s.best = Math.max(s.best, s.rally);
            setRally(s.rally);
            // sideways motion and the contact point steer; the ball flies as fast as the finger struck
            s.power = strikePower(s.flick);
            const y0 = clamp(ball.y, 0, FRONT);
            send(s, true, strokeLegs(Math.max(0.12, ball.z), pace(s) * (1 - y0), s.power), ball.x, clamp((ball.x - s.px) * 2.2 + s.vx * 0.16 + ball.x * 0.25, -0.92, 0.92), y0);
            haptic.hit(s.power > 1.3 ? "heavy" : s.power < 0.95 ? "light" : "medium");
          } else if (b.t >= arrive) b.missed = true;
        }
        if (b.t > arrive + 0.45) point(s, b.up);
      }
      // the racket that is about to strike meets the ball at its height
      const f = s.shot;
      const last = f?.legs[f.legs.length - 1];
      const rise = 1 - Math.exp(-dt * 18);
      s.pz += ((f && last && !f.up && !f.missed && f.t >= f.arrive - last.t ? Math.max(0.08, ballOf(f).z) : 0.1) - s.pz) * rise;
      s.az += ((f && last && f.up && !f.missed && f.arrive - f.t < 0.22 ? last.z1 : 0.13) - s.az) * rise;
    }
    // ---- picture ----
    let sc = scene.current;
    if (!sc || sc.w !== w || sc.h !== h) sc = scene.current = buildScene(w, h);
    const { at, half, back, net, red, black } = sc;
    if (phase !== "play" && sc.still) return;
    c.drawImage(back, 0, 0, w, h);
    sc.still = phase !== "play";
    if (sc.still) return;
    const racket = (pic: HTMLCanvasElement, x: number, y: number, z: number, swing: number, lean: number) => {
      const p = at(x, y, z);
      const rw = half * 0.46 * p.k;
      const kick = swing < 0.18 ? Math.sin((swing / 0.18) * Math.PI) * s.power : 0;
      const far = y > 0.5;
      c.save();
      c.translate(p.x, p.y - kick * rw * 0.25 * (far ? -1 : 1));
      c.rotate((far ? Math.PI : 0) + clamp(lean, -0.5, 0.5) - 0.12);
      c.drawImage(pic, -rw / 2, -rw * 0.48, rw, rw * 1.6); // turned around the middle of the blade
      c.restore();
    };
    racket(black, s.ax, 1.04, s.az, s.aswing, 0);

    let ball: { x: number; y: number; z: number } | null = null;
    if (s.shot) ball = ballOf(s.shot);
    else {
      // held in the open hand, then thrown straight up before the strike
      const u = clamp(1 - s.pause / TOSS, 0, 1);
      const z = HAND + 1.4 * u * (1 - u);
      ball = youServe(s.mine, s.his) ? { x: clamp(s.px, -0.9, 0.9), y: 0, z } : { x: s.ax, y: 1, z };
    }
    const paintBall = () => {
      if (!ball || (ball.y > 1 && ball.z < 0) || ball.y < PAST) return; // behind the far edge of the table, or already past you
      const g = at(ball.x, ball.y);
      const p = at(ball.x, ball.y, ball.z);
      const r = half * 0.058 * p.k;
      if (ball.y >= 0 && ball.y <= 1 && Math.abs(ball.x) <= 1 && ball.z >= 0) {
        c.fillStyle = "rgba(0,0,0,.3)";
        c.beginPath();
        c.ellipse(g.x, g.y, r * 1.1, r * 0.5, 0, 0, Math.PI * 2);
        c.fill();
      }
      c.fillStyle = "#f6f3ea";
      c.beginPath();
      c.arc(p.x, p.y, r, 0, Math.PI * 2);
      c.fill();
    };
    if (ball && ball.y > 0.5) paintBall();
    c.drawImage(net, 0, 0, w, h);
    if (ball && ball.y <= 0.5) paintBall();
    racket(red, s.px, s.py, s.pz, s.swing, s.vx * 0.12);
  });

  const move = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const s = st.current;
    const half = Math.min(r.width * 0.45, r.height * 0.3);
    const was = e.type === "pointerdown" ? null : s.seen;
    const ms = was ? e.timeStamp - was.t : 0;
    if (was && ms > 0) {
      const v = Math.max(0, was.y - e.clientY) + Math.abs(e.clientX - was.x) * 0.3; // towards the net counts most
      const speed = ms > 120 ? 0 : was.v * 0.4 + ((v / half / ms) * 1000) * 0.6;
      s.flick = Math.max(s.flick, speed);
      s.seen = { x: e.clientX, y: e.clientY, t: e.timeStamp, v: speed };
    } else if (!was) s.seen = { x: e.clientX, y: e.clientY, t: e.timeStamp, v: 0 };
    s.tx = clamp((e.clientX - r.left - r.width / 2) / half, -1.15, 1.15);
    // the same perspective as on screen, backwards: the racket stands under the finger
    const depth = ((e.clientY - r.top) / r.height - HORIZON) / (NEAR - HORIZON) / 1.315 + 0.24;
    s.ty = clamp((1 / Math.max(0.3, depth) - 1) / 1.1, 0, FRONT);
  };
  const start = () => {
    st.current = fresh();
    setLevel(soloLevel("pong"));
    setScore([0, 0]);
    setRally(0);
    setEnd(null);
    setPhase("play");
  };
  const yours = youServe(score[0], score[1]);
  return (
    <main className="arcade hall">
      <canvas ref={ref} className="field" onPointerDown={move} onPointerMove={move} />
      <Back onBack={onExit} />
      <div className="score">
        <p className={yours ? "serves" : ""}><b>{score[0]}</b><span>Siz</span></p>
        {rally > 2 && <p className="mid"><b>{rally}</b><span>zarba</span></p>}
        <p className={yours ? "" : "serves"}><b>{score[1]}</b><span>{BOT_NAME}</span></p>
      </div>
      {phase === "menu" && (
        <section className="setup hall cover">
          <Rackets />
          <p className="how">{GOAL} ochkogacha, 2 ochko farq bilan. Raketka barmog'ingiz ortidan yuradi, oldinga ham. Yuqoriga qancha tez siltasangiz, to'p shuncha tez uchadi, sekin tegsangiz, sekin.{best > 0 && ` Rekord ${best} zarba.`}</p>
          <footer>
            {onDuel && <Button kind="line" onClick={onDuel}>Do'st bilan duel</Button>}
            <Button onClick={start}>{BOT_NAME}ga qarshi</Button>
          </footer>
        </section>
      )}
      {end && (
        <Finale kind="hall" art={<Rackets />} title={end.won ? "Yutdingiz" : `${BOT_NAME} yutdi`} note={`Eng uzun o'yin ${end.rally} zarba${end.record ? ", yangi rekord" : ""}.`} gain={end.points} actions={
          <>
            <Button kind="line" onClick={onExit}>Chiqish</Button>
            <Button onClick={start}>Yana</Button>
          </>
        }>
          <Button kind="line" disabled={!(end.best ?? best)} onClick={() => attempt(api("brag", { game: "pong" }).then(() => toast("Guruhga yuborildi")))}>Guruhda maqtanish</Button>
        </Finale>
      )}
    </main>
  );
}
