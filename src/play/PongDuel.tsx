/**
 * Ping-pong between two people, live. The two phones talk straight to each other over one shared channel; each judges only
 * its own end (did my racket meet the ball?), sends every stroke as a flight to the other phone, and reports a point it lost
 * to the server, which keeps the score and the result. Everybody sees their own end at the bottom: the other side is mirrored.
 */
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { TOUCH, ballAt, flightTime, meets, serveLegs, strikePower, strokeLegs, youServe, type Leg } from "@/modules/arcade/rules/pong";
import { clockSkew, liveSettings, me } from "./api";
import { connect } from "./live";
import { FRONT, HAND, HORIZON, NEAR, PAST, TOSS, buildScene, type Scene } from "./Pong";
import type { TableProps } from "./Room";
import { haptic } from "./tg";
import { Back, Button, Notice, attempt, useCanvas, useTint } from "./ui";

interface DuelView {
  seats: { id: string; name: string }[];
  score: [number, number];
  startAt: number;
  over: boolean;
  goal: number;
}
interface Shot {
  legs: Leg[];
  t: number;
  arrive: number;
  x0: number;
  x1: number;
  y0: number;
  up: boolean; // mine, flying away from me
  missed: boolean;
}
/** A stroke as it travels between the phones, in the striker's own picture. */
interface Wire {
  legs: Leg[];
  x0: number;
  x1: number;
  y0: number;
  power: number;
  n: number; // the point it belongs to
}
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const PACE = 0.8 * 0.88;

export function PongDuelRoom({ room, act, exit, watching }: TableProps) {
  useTint("#0b0f14");
  const g = room.game as DuelView;
  const mine = Math.max(0, g.seats.findIndex((s) => s.id === me()));
  const him = g.seats[1 - mine];
  const cfg = liveSettings();
  const channel = (room as { duo?: string | null }).duo ?? null;
  const [score, setScore] = useState<[number, number]>(g.score);
  const [peer, setPeer] = useState(false);
  const [counting, setCounting] = useState(() => g.startAt - (Date.now() + clockSkew));
  const scene = useRef<Scene | null>(null);
  const line = useRef<{ send: (event: string, payload: object) => void } | null>(null);
  const st = useRef({
    shot: null as Shot | null,
    pause: 1.2,
    waiting: false, // my ball is over there: the other phone says what became of it
    total: g.score[0] + g.score[1],
    score: g.score as [number, number],
    hits: 0,
    px: 0, py: 0, pz: 0.1, vx: 0, tx: 0, ty: 0, flick: 0, swing: 9, power: 1,
    seen: null as { x: number; y: number; t: number; v: number } | null,
    // the other racket, as the other phone last said, already mirrored
    ox: 0, oy: 1.04, oz: 0.13, gx: 0, gy: 1.04, gz: 0.13, oswing: 9,
    heard: 0, // when the other phone was last heard
    sentAt: 0,
  });

  // the server's score is the truth; it also comes back after a lost connection
  useEffect(() => {
    const s = st.current;
    const total = g.score[0] + g.score[1];
    if (total > s.total || (total === s.total && (g.score[0] !== s.score[0] || g.score[1] !== s.score[1]))) {
      s.total = total;
      s.score = [...g.score] as [number, number];
      s.shot = null;
      s.waiting = false;
      s.pause = 1.2;
      setScore(s.score);
    }
  }, [g.score]);

  useEffect(() => {
    if (counting <= 0) return;
    const t = setTimeout(() => setCounting(g.startAt - (Date.now() + clockSkew)), 250);
    return () => clearTimeout(t);
  }, [counting, g.startAt]);

  const won = (n: number, seat: number) => {
    const s = st.current;
    if (n !== s.total + 1) return;
    s.total = n;
    s.score = [...s.score] as [number, number];
    s.score[seat]++;
    s.shot = null;
    s.waiting = false;
    s.pause = 1.2;
    s.hits = 0;
    setScore(s.score);
    haptic.end(seat === mine ? "success" : "error");
  };

  useEffect(() => {
    if (!cfg || !channel || watching) return;
    const c = connect(cfg, channel, (event, p) => {
      const s = st.current;
      const from = p as { who?: string };
      if (from.who === me()) return;
      s.heard = Date.now();
      setPeer(true);
      if (event === "pos") {
        const q = p as { x: number; y: number; z: number };
        s.gx = -q.x;
        s.gy = Math.max(0.72, 1.04 - q.y);
        s.gz = q.z;
      } else if (event === "shot") {
        const w = p as unknown as Wire;
        if (w.n !== s.total + 1) return; // a stroke of a point already settled
        s.shot = { legs: w.legs, t: 0, arrive: flightTime(w.legs), x0: -w.x0, x1: -w.x1, y0: w.y0, up: false, missed: false };
        s.waiting = false;
        s.oswing = 0;
        s.hits++;
        haptic.hit("light");
      } else if (event === "miss") won((p as { n: number }).n, mine);
    }, () => undefined);
    line.current = c;
    return () => {
      line.current = null;
      c.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg, channel, watching]);

  const say = (event: string, payload: object) => line.current?.send(event, { ...payload, who: me() });
  const strike = (legs: Leg[], x0: number, x1: number, y0: number) => {
    const s = st.current;
    s.shot = { legs, t: 0, arrive: flightTime(legs), x0, x1, y0, up: true, missed: false };
    s.hits++;
    say("shot", { legs, x0, x1, y0, power: s.power, n: s.total + 1 } satisfies Wire);
  };
  const lost = () => {
    const s = st.current;
    const n = s.total + 1;
    say("miss", { n });
    won(n, 1 - mine);
    void attempt(act({ type: "lost", n }));
  };
  const pace = () => PACE * Math.max(0.72, 1 - st.current.hits * 0.012);
  const ballOf = (f: Shot, t = f.t) => {
    const p = ballAt(f.legs, t);
    const y = f.y0 + (1 - f.y0) * p.y;
    return { x: f.x0 + (f.x1 - f.x0) * p.y, y: f.up ? y : 1 - y, z: p.z };
  };

  const ref = useCanvas((c, dt, w, h) => {
    const s = st.current;
    const live = !watching && !g.over && Date.now() + clockSkew >= g.startAt;
    const near = Date.now() - s.heard < 4000;
    // the other racket glides to where it was last seen
    const k = 1 - Math.exp(-dt * 20);
    s.ox += (s.gx - s.ox) * k;
    s.oy += (s.gy - s.oy) * k;
    s.oz += (s.gz - s.oz) * k;
    s.oswing += dt;
    if (live) {
      const f = 1 - Math.exp(-dt * 38);
      const ox = s.px;
      const oy = s.py;
      const serving = youServe(s.score[0], s.score[1]) === (mine === 0);
      s.px += (s.tx - s.px) * f;
      s.py += ((!s.shot && serving ? 0 : s.ty) - s.py) * f;
      s.vx = s.vx * 0.7 + ((s.px - ox) / dt) * 0.3;
      s.flick *= Math.exp(-dt * 6);
      s.swing += dt;
      if (!s.shot) {
        if (serving && !s.waiting && near) {
          s.pause -= dt;
          if (s.pause <= 0) {
            s.power = clamp(strikePower(s.flick), 0.85, 1.4);
            strike(serveLegs(HAND, pace() / s.power), clamp(s.px, -0.9, 0.9), clamp(s.px * -0.5, -0.6, 0.6), 0);
            s.swing = 0;
            haptic.hit("light");
          }
        }
      } else {
        const b = s.shot;
        const was = b.t;
        b.t += dt;
        if (b.up) {
          if (b.t > b.arrive + 0.6) {
            s.shot = null; // over there now; the other phone tells what became of it
            s.waiting = true;
          }
        } else if (!b.missed) {
          const till = Math.min(b.t, b.arrive);
          const met = meets([ballOf(b, was), ballOf(b, till)], [{ x: ox, y: oy }, { x: s.px, y: s.py }], 1 - b.legs[b.legs.length - 1].from);
          if (met !== null) {
            const ball = ballOf(b, was + (till - was) * met);
            s.pz = Math.max(0.08, ball.z);
            s.swing = 0;
            s.power = strikePower(s.flick);
            const y0 = clamp(ball.y, 0, FRONT);
            strike(strokeLegs(Math.max(0.12, ball.z), pace() * (1 - y0), s.power), ball.x, clamp((ball.x - s.px) * 2.2 + s.vx * 0.16 + ball.x * 0.25, -0.92, 0.92), y0);
            haptic.hit(s.power > 1.3 ? "heavy" : s.power < 0.95 ? "light" : "medium");
          } else if (b.t >= b.arrive) b.missed = true;
        }
        if (s.shot && !s.shot.up && s.shot.missed && s.shot.t > s.shot.arrive + 0.45) lost();
      }
      const f2 = s.shot;
      const last = f2?.legs[f2.legs.length - 1];
      s.pz += ((f2 && last && !f2.up && !f2.missed && f2.t >= f2.arrive - last.t ? Math.max(0.08, ballOf(f2).z) : 0.1) - s.pz) * (1 - Math.exp(-dt * 18));
      // my racket to the other phone, about 25 times a second
      const now = performance.now();
      if (now - s.sentAt > 40) {
        s.sentAt = now;
        say("pos", { x: +s.px.toFixed(3), y: +s.py.toFixed(3), z: +s.pz.toFixed(3) });
      }
    }
    // ---- picture ----
    let sc = scene.current;
    if (!sc || sc.w !== w || sc.h !== h) sc = scene.current = buildScene(w, h);
    const { at, half, back, net, red, black } = sc;
    c.drawImage(back, 0, 0, w, h);
    const racket = (pic: HTMLCanvasElement, x: number, y: number, z: number, swing: number, lean: number) => {
      const p = at(x, y, z);
      const rw = half * 0.46 * p.k;
      const kick = swing < 0.18 ? Math.sin((swing / 0.18) * Math.PI) : 0;
      const far = y > 0.5;
      c.save();
      c.translate(p.x, p.y - kick * rw * 0.25 * (far ? -1 : 1));
      c.rotate((far ? Math.PI : 0) + clamp(lean, -0.5, 0.5) - 0.12);
      c.drawImage(pic, -rw / 2, -rw * 0.48, rw, rw * 1.6);
      c.restore();
    };
    racket(black, s.ox, s.oy, s.oz, s.oswing, 0);
    let ball: { x: number; y: number; z: number } | null = null;
    if (s.shot) ball = ballOf(s.shot);
    else if (!s.waiting && live) {
      const u = clamp(1 - s.pause / TOSS, 0, 1);
      const mineServes = youServe(s.score[0], s.score[1]) === (mine === 0);
      ball = mineServes ? { x: clamp(s.px, -0.9, 0.9), y: 0, z: HAND + 1.4 * u * (1 - u) } : { x: s.ox, y: 1, z: HAND };
    }
    const paintBall = () => {
      if (!ball || (ball.y > 1 && ball.z < 0) || ball.y < PAST) return;
      const gp = at(ball.x, ball.y);
      const p = at(ball.x, ball.y, ball.z);
      const r = half * 0.058 * p.k;
      if (ball.y >= 0 && ball.y <= 1 && Math.abs(ball.x) <= 1 && ball.z >= 0) {
        c.fillStyle = "rgba(0,0,0,.3)";
        c.beginPath();
        c.ellipse(gp.x, gp.y, r * 1.1, r * 0.5, 0, 0, Math.PI * 2);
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
      const v = Math.max(0, was.y - e.clientY) + Math.abs(e.clientX - was.x) * 0.3;
      const speed = ms > 120 ? 0 : was.v * 0.4 + ((v / half / ms) * 1000) * 0.6;
      s.flick = Math.max(s.flick, speed);
      s.seen = { x: e.clientX, y: e.clientY, t: e.timeStamp, v: speed };
    } else if (!was) s.seen = { x: e.clientX, y: e.clientY, t: e.timeStamp, v: 0 };
    s.tx = clamp((e.clientX - r.left - r.width / 2) / half, -1.15, 1.15);
    const depth = ((e.clientY - r.top) / r.height - HORIZON) / (NEAR - HORIZON) / 1.315 + 0.24;
    s.ty = clamp((1 / Math.max(0.3, depth) - 1) / 1.1, 0, FRONT);
  };

  const resign = () => attempt(act({ type: "resign" })).then(exit);
  if (!watching && (!cfg || !channel))
    return (
      <main className="wait-screen">
        <Back onBack={exit} />
        <Notice art={<span />} title="Jonli aloqa yoqilmagan" note="Ping-pong dueli uchun serverda jonli kanal (Supabase Realtime) sozlanishi kerak. Hozircha Zardaga qarshi o'ynang." >
          <Button onClick={resign}>Chiqish</Button>
        </Notice>
      </main>
    );
  const serving = youServe(score[0], score[1]) === (mine === 0);
  return (
    <main className="arcade hall">
      <canvas ref={ref} className="field" onPointerDown={move} onPointerMove={move} />
      <Back onBack={exit} />
      <div className="score">
        <p className={serving ? "serves" : ""}><b>{score[mine]}</b><span>Siz</span></p>
        <p className={serving ? "" : "serves"}><b>{score[1 - mine]}</b><span>{him?.name ?? "Raqib"}</span></p>
      </div>
      {!watching && !g.over && (counting > 0 || !peer) && (
        <p className="cut" role="status">{counting > 0 ? `Boshlanishiga ${Math.ceil(counting / 1000)} soniya` : `${him?.name ?? "Raqib"} ulanishini kutyapmiz...`}</p>
      )}
    </main>
  );
}
