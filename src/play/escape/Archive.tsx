/** Close-ups of the archive: the desk, the globe, the wall chart, the ringed instrument, and the map itself. */
import { useCallback, useEffect, useRef, useState } from "react";
import { ITEMS, MAP_SIZE, PIECE_IDS, TABLE, type PieceId } from "@/modules/arcade/escape/covers";
import { Button } from "../ui";
import { haptic } from "../tg";
import { globe, type Globe } from "./globe";
import { Find, Shot, angleAt, at, nearer, pic, useBusy, useDrag, useLatest, useStation } from "./kit";
import { RECT } from "./rects";
import { sound } from "./sound";

const allPieces = (taken: string[]) => PIECE_IDS.every((id) => taken.includes(id));

export function Desk() {
  const { g, act, open } = useStation();
  const moved = g.flags.includes("folder");
  const [off, setOff] = useState({ x: 0, y: 0 });
  const drag = useDrag({
    start: () => !moved && (sound.paper(), true),
    move: (p) => setOff({ x: p.dx, y: p.dy }),
    end: (p) => {
      if (Math.hypot(p.dx, p.dy) < 0.16) return setOff({ x: 0, y: 0 });
      sound.paper();
      haptic.tap();
      void act({ type: "move", id: "folder" }).catch(() => setOff({ x: 0, y: 0 }));
    },
  });
  // where it was let go; for a teammate it simply lies aside
  const lies = moved && !off.x && !off.y ? { x: -0.3, y: 0.16 } : off;
  return (
    <>
      <Shot src="c-desk">
        <Find id="map_a" src="map_a" label="Xarita bo'lagini olish" style={{ left: "44%", top: "40%", width: "17%" }} turn={24} />
        <Find id="lens" src="s-lens" label="Lupani olish" style={{ left: "72%", top: "47%", width: "13%" }} turn={-38} />
        <div className={`folder ${moved ? "moved" : ""}`} style={{ translate: `${(lies.x / 0.42) * 100}% ${((lies.y * 1.25) / 0.42 / 1.12) * 100}%` }} {...drag}>
          <img src={pic("s-folder")} alt="Charm jild" draggable={false} />
        </div>
      </Shot>
      <Caption text={!moved ? "Eski charm jild. Tagida nimadir bordek" : !allPieces(g.taken) ? "Xaritaning yirtilgan bo'lagi. Qolganlari shu xonada bo'lishi kerak" : g.flags.includes("map") ? "Xarita tiklandi" : "Uchala bo'lak ham qo'lingizda"}>
        {allPieces(g.taken) && <Button onClick={() => open(g.flags.includes("map") ? "map" : "table")}>{g.flags.includes("map") ? "Xaritani ko'rish" : "Bo'laklarni yig'ish"}</Button>}
      </Caption>
    </>
  );
}

export const Caption = ({ text, children }: { text: string; children?: React.ReactNode }) => (
  <div className="caption">
    <p>{text}</p>
    {children}
  </div>
);

export function GlobeView() {
  const { g, act } = useStation();
  const done = g.flags.includes("globe");
  const canvas = useRef<HTMLCanvasElement>(null);
  const ball = useRef<Globe | null>(null);
  const pos = useRef({ lon: -60, tilt: 12, from: 0, tiltFrom: 0, v: 0 });
  const [flat, setFlat] = useState(false);
  const [lon, setLon] = useState(-60); // only the flat map is drawn by React
  const paint = useCallback(() => (ball.current ? ball.current.draw(pos.current.lon, pos.current.tilt) : setLon(pos.current.lon)), []);
  useEffect(() => {
    ball.current = globe(canvas.current!, pic("globe.jpg"), paint);
    if (!ball.current) setFlat(true);
    const ro = new ResizeObserver(paint);
    ro.observe(canvas.current!);
    return () => {
      ro.disconnect();
      ball.current?.stop();
    };
  }, [paint]);
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const settle = () => {
    const p = pos.current;
    if (!done) void act({ type: "globe", lon: p.lon }).then(() => (sound.drawer(), haptic.end("success")), () => undefined);
  };
  const last = useRef({ x: 0, t: 0 });
  const drag = useDrag({
    start: (p) => {
      cancelAnimationFrame(frame.current);
      Object.assign(pos.current, { from: pos.current.lon, tiltFrom: pos.current.tilt, v: 0 });
      last.current = { x: p.x, t: performance.now() };
    },
    move: (p) => {
      const now = performance.now();
      const s = pos.current;
      s.v = Math.max(-0.16, Math.min(0.16, ((last.current.x - p.x) * 210) / Math.max(8, now - last.current.t)));
      last.current = { x: p.x, t: now };
      s.lon = s.from - p.dx * 210;
      s.tilt = Math.max(-35, Math.min(55, s.tiltFrom + p.dy * 150));
      paint();
    },
    end: () => {
      let t0 = performance.now();
      if (t0 - last.current.t > 70) pos.current.v = 0; // held still before it was let go
      const spin = (t: number) => {
        const dt = Math.min(40, t - t0);
        t0 = t;
        pos.current.lon += pos.current.v * dt;
        pos.current.v *= 0.94;
        paint();
        if (Math.abs(pos.current.v) > 0.004) frame.current = requestAnimationFrame(spin);
        else settle();
      };
      frame.current = requestAnimationFrame(spin);
    },
  });
  const [x0, y0, x1, y1] = RECT["c-globe"].sphere;
  return (
    <>
      <Shot src={done ? "c-globe-open" : "c-globe"} under={done ? undefined : "c-globe-open"}>
        <div className="sphere" style={at([x0, y0, x1, y1])} {...drag} role="img" aria-label="Globus, aylantiring">
          <canvas ref={canvas} />
          {flat && <i style={{ backgroundImage: `url(${pic("globe.jpg")})`, backgroundPositionX: `calc(50% - ${lon / 1.8}%)` }} />}
        </div>
        {done && <Find id="map_b" src="map_b" label="Xarita bo'lagini olish" style={{ left: "44%", top: "77%", width: "11%" }} turn={86} />}
      </Shot>
      <Caption text={done ? "Taglikdagi yashirin tortma ochildi" : "Globus hali ham yengil aylanadi. Kimdir unga qizil yulduzcha chizib qo'ygan"} />
    </>
  );
}

export function Wall() {
  const { g, act } = useStation();
  const done = g.flags.includes("frame");
  const [deg, setDeg] = useState(0);
  const drag = useDrag({
    start: () => !done && (sound.paper(), true),
    move: (p) => setDeg(Math.max(-62, Math.min(62, -p.dx * 95))),
    end: () => {
      if (Math.abs(deg) < 26) return setDeg(0);
      haptic.tap();
      sound.notch();
      void act({ type: "move", id: "frame" }).catch(() => setDeg(0));
    },
  });
  const nail = RECT["c-wall"].nail;
  const angle = done ? (deg < 0 ? -58 : 58) : deg;
  return (
    <>
      <Shot src="c-wall">
        <Find id="map_c" src="map_c" label="Xarita bo'lagini olish" style={{ left: "42%", top: "41.5%", width: "14%" }} turn={-7} />
        <div className={`frame-pic ${done ? "moved" : ""}`} style={{ rotate: `${angle}deg`, transformOrigin: `${nail[0] * 100}% ${nail[1] * 100}%` }} {...drag}>
          <img src={pic("s-frame")} alt="Devordagi yulduzlar jadvali" draggable={false} />
        </div>
      </Shot>
      <Caption text={done ? "Jadval ortida tokcha bor ekan" : "Jadval mixga osilgan, biroz qiyshiq turibdi"} />
    </>
  );
}

const RADII = [[0.335, 0.45], [0.21, 0.325], [0.09, 0.2]];
export function Orrery() {
  const { g, act } = useStation();
  const done = g.flags.includes("orrery");
  const shot = done ? "c-orrery-open" : "c-orrery";
  const [x0, y0, x1, y1] = RECT[shot].disc;
  const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
  const unit = (x1 - x0) / 1.05;
  return (
    <>
      <Shot src={shot} under={done ? undefined : "c-orrery-open"}>
        {RADII.map(([inner, outer], i) => <Ring key={i} i={i} cx={cx} cy={cy} size={(2 * outer + 0.01) * unit} hole={inner / outer} steps={g.rings[i]} done={done} send={act} />)}
        {done && (
          <div className="drawer">
            <Find id="blueprint" src="blueprint" label="Elektr chizmasini olish" style={{ left: "51%", top: "38%", width: "20%" }} turn={-4} />
            <Find id="key" src="s-key" label="Jez kalitni olish" style={{ left: "34%", top: "14%", width: "7.5%" }} turn={68} />
          </div>
        )}
      </Shot>
      <Caption text={done ? "Tortma ochiq" : "Uch halqa va tepada bitta ko'rsatkich. Belgilarni tartib bilan keltirish kerak"} />
    </>
  );
}

function Ring({ i, cx, cy, size, hole, steps, done, send }: { i: number; cx: number; cy: number; size: number; hole: number; steps: number; done: boolean; send: (a: object) => Promise<void> }) {
  const [deg, setDeg] = useState<number | null>(null);
  const from = useRef({ a: 0, deg: 0, tooth: 0 });
  const latest = useLatest(send);
  const busy = useBusy(`ring${i}`);
  const turned = useRef(steps * 45); // keeps the number of whole turns, so a ring never spins back the long way
  if (nearer(steps * 45 - turned.current)) turned.current += nearer(steps * 45 - turned.current);
  const drag = useDrag({
    start: (p) => {
      if (done || busy) return false;
      from.current = { a: angleAt(p, cx, cy), deg: turned.current, tooth: Math.round(turned.current / 15) };
      void latest({ type: "hold", id: `ring${i}` });
    },
    move: (p) => {
      const now = angleAt(p, cx, cy);
      const f = from.current;
      f.deg += nearer(now - f.a);
      f.a = now;
      const tooth = Math.round(f.deg / 15);
      if (tooth !== f.tooth) {
        f.tooth = tooth;
        sound.tick();
      }
      setDeg(f.deg);
    },
    end: () => {
      const n = Math.round(from.current.deg / 45);
      turned.current = n * 45;
      setDeg(null);
      sound.notch();
      haptic.tap();
      void latest({ type: "ring", i, n: ((n % 8) + 8) % 8, end: true });
    },
  });
  return (
    <div className={`dial-ring ${busy ? "busy" : ""} ${deg !== null ? "turning" : ""}`} style={{ left: `${(cx - size / 2) * 100}%`, top: `${cy * 100}%`, width: `${size * 100}%`, rotate: `${deg ?? turned.current}deg`, zIndex: i + 1, ["--hole" as string]: `${hole * 50}%` }} {...drag}>
      <img src={pic(`s-ring${i}`)} alt={`${i + 1}-halqa`} draggable={false} />
    </div>
  );
}

// ---- putting the map together ----
export function MapTable() {
  const { g, open } = useStation();
  const [chosen, setTop] = useState<PieceId>("map_b");
  const loose = g.pieces.filter((p) => !p.set);
  const top = loose.some((p) => p.id === chosen) ? chosen : loose[0]?.id;
  const whole = g.flags.includes("map");
  const turn = useRef<(d: number) => void>(() => undefined);
  return (
    <>
      <div className={`map-table ${whole ? "whole" : ""}`} style={{ aspectRatio: `${TABLE.w} / ${TABLE.h}` }}>
        {whole ? <img className="map-whole" src={pic("map")} alt="Tiklangan yulduz xaritasi" /> : <span className="map-place" aria-hidden />}
        {!whole && g.pieces.map((p) => <PieceView key={p.id} id={p.id} top={top === p.id} onTop={() => setTop(p.id)} turner={top === p.id ? turn : undefined} />)}
      </div>
      <Caption text={whole ? "Yulduz xaritasi tiklandi" : "Bo'lakni suring, chetlarini moslang. Aylantirish uchun tugmalar"}>
        {whole ? <Button onClick={() => open("map")}>Xaritani ko'rish</Button> : <span className="turners"><button onClick={() => turn.current(-15)} aria-label="Chapga aylantirish">↺</button><button onClick={() => turn.current(15)} aria-label="O'ngga aylantirish">↻</button></span>}
      </Caption>
    </>
  );
}

const PIECE_W: Record<PieceId, number> = { map_a: 640, map_b: 650, map_c: 700 };
function PieceView({ id, top, onTop, turner }: { id: PieceId; top: boolean; onTop: () => void; turner?: React.RefObject<(d: number) => void> }) {
  const { g, act } = useStation();
  const p = g.pieces.find((x) => x.id === id)!;
  const [mine, setMine] = useState<{ x: number; y: number; r: number } | null>(null);
  const now = mine ?? p;
  const latest = useLatest(act);
  const busy = useBusy(id);
  const from = useRef({ x: 0, y: 0, a: 0, r: 0, mode: "move" });
  const cur = useRef(now);
  cur.current = now;
  const wasSet = useRef(p.set);
  useEffect(() => {
    if (p.set && !wasSet.current) { sound.notch(); haptic.end("success"); }
    wasSet.current = p.set;
  }, [p.set]);
  const drops = useRef(0);
  const drop = async () => {
    const n = ++drops.current;
    await latest({ type: "piece", id, ...cur.current, end: true });
    if (n === drops.current) setMine(null); // an older answer must not undo a newer turn
  };
  const box = useRef<HTMLDivElement>(null);
  if (turner)
    turner.current = (d) => {
      if (p.set || busy) return;
      const next = { x: cur.current.x, y: cur.current.y, r: cur.current.r + d };
      cur.current = next;
      setMine(next);
      sound.tick();
      void drop();
    };
  const drag = useDrag(
    {
      start: (pt, e) => {
        if (p.set || busy) return false;
        onTop();
        const mode = (e.target as HTMLElement).closest(".knob") ? "turn" : "move";
        from.current = { x: now.x, y: now.y, r: now.r, a: angleAt({ x: pt.x * TABLE.w, y: pt.y * TABLE.h }, now.x, now.y, 1), mode };
        sound.paper();
      },
      move: (pt) => {
        const f = from.current;
        const next = f.mode === "turn" ? { x: f.x, y: f.y, r: f.r + nearer(angleAt({ x: pt.x * TABLE.w, y: pt.y * TABLE.h }, f.x, f.y, 1) - f.a) } : { x: f.x + pt.dx * TABLE.w, y: f.y + pt.dy * TABLE.h, r: f.r };
        cur.current = next;
        setMine(next);
        void latest({ type: "piece", id, ...next });
      },
      end: () => void drop(),
    },
    ".map-table",
  );
  return (
    <div ref={box} className={`scrap ${p.set ? "set" : ""} ${top && !p.set ? "top" : ""} ${busy ? "busy" : ""} ${mine ? "" : "glide"}`} style={{ left: `${(now.x / TABLE.w) * 100}%`, top: `${(now.y / TABLE.h) * 100}%`, width: `${(PIECE_W[id] / TABLE.w) * 100}%`, rotate: `${now.r > 180 && !mine ? now.r - 360 : now.r}deg` }} {...drag}>
      <img src={pic(id)} alt={ITEMS[id].name} draggable={false} />
      {top && !p.set && <i className="knob" aria-hidden />}
      {busy && <small>{busy}</small>}
    </div>
  );
}

// ---- the map under the glass ----
const SMUDGE = { x: 1300, y: 1082 };
/** The magnifier: the brass frame is a picture, the glass shows the page behind it `power` times larger. */
export function Magnifier({ page, power, start, children, onPoint, frame }: { page: string; power: number; start: { x: number; y: number }; children?: React.ReactNode; onPoint: (x: number, y: number) => void; frame: string }) {
  const [p, setP] = useState(start);
  const from = useRef(start);
  const [w, setW] = useState(0);
  const [h, setH] = useState(0);
  const self = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = self.current!.closest(frame) as HTMLElement;
    const ro = new ResizeObserver(() => (setW(el.clientWidth), setH(el.clientHeight)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [frame]);
  const tell = useRef(onPoint);
  tell.current = onPoint;
  // the text comes out only when the glass is held still over it
  useEffect(() => {
    const t = setTimeout(() => tell.current(p.x, p.y), 700);
    return () => clearTimeout(t);
  }, [p]);
  const drag = useDrag({ start: () => void (from.current = p), move: (d) => setP({ x: Math.max(0, Math.min(1, from.current.x + d.dx)), y: Math.max(0, Math.min(1.15, from.current.y + d.dy)) }) }, frame);
  const size = w * 0.42;
  const glass = size * 0.8;
  return (
    <div ref={self} className="magnifier" style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%`, width: size }} {...drag}>
      <div className="glass" style={{ width: glass, height: glass }}>
        <div className="page" style={{ width: w * power, height: h * power, left: glass / 2 - p.x * w * power, top: glass / 2 - p.y * h * power, backgroundImage: `url(${pic(page)})` }}>{children}</div>
      </div>
      <img src={pic("s-lens")} alt="Lupa" draggable={false} />
    </div>
  );
}

export function MapView() {
  const { g, act } = useStation();
  const lens = g.items.includes("lens");
  const look = (x: number, y: number) => {
    if (g.secret || Math.abs(x * MAP_SIZE.w - SMUDGE.x) > 230 || Math.abs(y * MAP_SIZE.h - SMUDGE.y) > 80) return;
    void act({ type: "lens", x: x * MAP_SIZE.w, y: y * MAP_SIZE.h }).then(() => (sound.found(), haptic.end("success")), () => undefined);
  };
  return (
    <>
      <div className="map-view">
        <img src={pic("map")} alt="Yulduz xaritasi: to'rt yulduz siniq o'q shaklida ulangan, pastida yarim oy, uchburchak va o'q belgilari" draggable={false} />
        {lens && (
          <Magnifier page="map" power={3} start={{ x: 0.3, y: 0.62 }} onPoint={look} frame=".map-view">
            {g.secret && <p className="hidden-ink" style={{ left: `${(1050 / MAP_SIZE.w) * 100}%`, top: `${(1010 / MAP_SIZE.h) * 100}%`, width: `${(540 / MAP_SIZE.w) * 100}%` }}>{g.secret}</p>}
          </Magnifier>
        )}
      </div>
      <Caption text={g.secret ?? (lens ? "Lupani xarita ustida yurgizing. Bir joyida siyoh o'chib ketgan" : "Pastki burchakda juda mayda yozuv bor, ko'z ilg'amaydi")} />
    </>
  );
}

export const BlueprintView = () => (
  <>
    <div className="map-view blue"><img src={pic("blueprint")} alt="Elektr chizmasi: generatordan chiqqan sim ikki joyda ayrilib, antenna, teleskop va eshikka boradi" draggable={false} /></div>
    <Caption text="Ustaxona uchun chizilgan: bitta manba, uchta iste'molchi" />
  </>
);
