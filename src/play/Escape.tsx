/** Escape room: the list of parts, the station with its rooms, and the end. The answers live on the server; only types come from the rules. */
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as Press, type ReactNode } from "react";
import { HINT_COST, ITEMS, PARTS, PART_IDS, ROOM_IDS, ROOM_NAMES, SPOTS, type ItemId, type PartId, type RoomId, type SpotId } from "@/modules/arcade/escape/covers";
import type { EscapeView, Flag } from "@/modules/arcade/rules/escape";
import { api, clockSkew, me } from "./api";
import { ReadyButton } from "./Detective";
import { Ambient } from "./escape/Ambient";
import { BlueprintView, Desk, GlobeView, MapTable, MapView, Orrery, Wall } from "./escape/Archive";
import { Exit, Radio, Telegraph, Terminal } from "./escape/Control";
import { Atlas, Telescope } from "./escape/Dome";
import { myGoal } from "./escape/goals";
import { StationProvider, at, pic, type Station } from "./escape/kit";
import { RECT, type Rect } from "./escape/rects";
import { isMuted, setMuted, sound, speak, storm } from "./escape/sound";
import { Cabinet, Panel } from "./escape/Workshop";
import { Look, type LookHandle } from "./Look";
import type { TableProps } from "./Room";
import { haptic } from "./tg";
import { Back, Button, Plate, attempt, toast, useTint } from "./ui";
import "./escape.css";

const DARK = "#0a100d";

// ---- before a game ----
export function EscapeMenu({ onExit, onOpen, onRoom }: { onExit: () => void; onOpen: (id: PartId) => Promise<void>; onRoom: (id: string) => void }) {
  useTint(DARK);
  const [code, setCode] = useState("");
  const join = () => attempt(api<{ room: string }>("code", { code }).then((r) => onRoom(r.room)));
  return (
    <main className="setup esc-menu">
      <Back onBack={onExit} />
      {PART_IDS.map((id) => {
        const p = PARTS[id];
        return (
          <article key={id}>
            <img src={p.cover} alt="" />
            <div>
              <p className="part">{p.no}-qism</p>
              <h1>{p.name}</h1>
              <p className="how">{p.motto} {p.blurb}</p>
              <p className="facts"><span>{p.level}</span><span>2–5 kishi, birga</span><span>{p.minutes} daqiqa</span></p>
              <Button onClick={() => onOpen(id)}>Jamoa yig'ish</Button>
            </div>
          </article>
        );
      })}
      <form className="code-form" onSubmit={(e) => (e.preventDefault(), code.length === 6 && void join())}>
        <input inputMode="numeric" autoComplete="off" maxLength={6} placeholder="Xona kodi" aria-label="Xona kodi" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
        <Button kind="line" disabled={code.length !== 6} onClick={join}>Kirish</Button>
      </form>
      <p className="later">Keyingi qismlar keyinroq qo'shiladi</p>
    </main>
  );
}

// ---- the game ----
const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
function Clock({ deadline, recovery }: { deadline: number; recovery: boolean }) {
  const left = () => Math.max(0, deadline - (Date.now() + clockSkew));
  const [ms, setMs] = useState(left);
  useEffect(() => {
    const id = setInterval(() => setMs(Math.max(0, deadline - (Date.now() + clockSkew))), 250);
    return () => clearInterval(id);
  }, [deadline]);
  return <strong className={recovery ? "extra" : ms < 180_000 ? "low" : ""} role="timer">{clock(Math.ceil(ms / 1000) * 1000)}</strong>;
}

type View = SpotId | "map" | "blueprint" | "table";
const HOT: Record<RoomId, Partial<Record<SpotId, Rect>>> = {
  archive: { desk: RECT.archive.desk, globe: RECT.archive.globe, wall: RECT.archive.wallmap, orrery: RECT.archive.orrery },
  workshop: { cabinet: RECT.workshop.cabinet, panel: RECT.workshop.panel },
  dome: { telescope: RECT.dome.telescope, atlas: RECT.dome.atlas },
  control: { radio: RECT.control.radio, telegraph: RECT.control.telegraph, orion: RECT.control.orion, exit: RECT.control.exit },
};
const VIEWS: Record<Exclude<View, "orion">, () => ReactNode> = { desk: Desk, globe: GlobeView, wall: Wall, orrery: Orrery, cabinet: Cabinet, panel: Panel, telescope: Telescope, atlas: Atlas, radio: Radio, telegraph: Telegraph, exit: Exit, map: MapView, blueprint: BlueprintView, table: MapTable };
const TITLES: Record<"map" | "blueprint" | "table", string> = { map: "Yulduz xaritasi", blueprint: "Elektr chizmasi", table: "Xarita bo'laklari" };
const HEARD: Partial<Record<Flag, () => void>> = { orrery: sound.drawer, power: () => setTimeout(sound.boot, 2300) };
const LOOK: Partial<Record<ItemId, View>> = { map: "map", blueprint: "blueprint", map_a: "table", map_b: "table", map_c: "table" };
/** Where the eye goes first in each room. */
const FOCUS: Record<RoomId, number> = { archive: 0.5, workshop: 0.36, dome: 0.5, control: 0.4 };

const thumb = (id: ItemId) => (id === "lens" ? "s-lens" : id === "key" ? "s-key" : id === "cables" ? "s-cable-t" : id);

export function EscapeTable({ room, act, exit, watching }: TableProps) {
  const g = room.game as EscapeView;
  useTint(DARK);
  const mine = g.seats.find((s) => s.id === me());
  const [here, setHere] = useState<RoomId>(mine?.room ?? "archive");
  const [spot, setSpot] = useState<View | null>(null);
  const [held, hold] = useState<ItemId | null>(null);
  const [sheet, setSheet] = useState<"team" | "hint" | null>(null);
  const [intro, setIntro] = useState(() => Date.now() + clockSkew - g.startAt < 20_000);
  const [mute, setMute] = useState(isMuted);
  const [point, setPoint] = useState<SpotId | null>(null);
  const power = g.flags.includes("power");

  const quiet = useCallback((a: object) => void (watching || act(a).catch(() => undefined)), [act, watching]);
  const tryAct = useCallback(async (a: object) => {
    if (watching) return false;
    try {
      await act(a);
      return true;
    } catch (e) {
      sound.wrong();
      haptic.end("warning");
      toast((e as Error).message);
      return false;
    }
  }, [act, watching]);

  const open = useCallback((v: View | null) => {
    setSpot(v);
    if (v === null || v in SPOTS) quiet({ type: "look", spot: v });
    if (v === "orion") hold(null);
    if (v) sound.tick();
  }, [quiet]);
  const go = (r: RoomId) => {
    haptic.tap();
    if (!g.rooms.includes(r)) return void (sound.wrong(), toast(`${ROOM_NAMES[r]} hali yopiq`));
    sound.notch();
    setSpot(null);
    setHere(r);
    quiet({ type: "go", room: r });
  };
  const goal = watching ? null : myGoal(g, me());
  const toGoal = () => {
    if (!goal) return;
    if (goal.room !== here) go(goal.room);
    else haptic.tap();
    setSpot(null);
    setPoint(goal.spot);
  };

  // a room is done when the next one opens: everybody is taken there, nobody has to guess
  const [moving, setMoving] = useState<RoomId | null>(null);
  const opened = useRef(g.rooms.length);
  const rooms = g.rooms.length;
  useEffect(() => {
    if (rooms <= opened.current) return void (opened.current = rooms);
    opened.current = rooms;
    const next = g.rooms[rooms - 1];
    if (watching || !next) return;
    setMoving(next);
    sound.notch();
    haptic.end("success");
    const t = setTimeout(() => {
      setMoving(null);
      setSpot(null);
      hold(null);
      setHere(next);
      quiet({ type: "go", room: next });
    }, 2400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rooms]);

  // the storm starts with the first touch, as phones allow
  useEffect(() => {
    let stop: (() => void) | undefined;
    const f = () => (stop ??= storm());
    addEventListener("pointerup", f, { once: true });
    return () => {
      removeEventListener("pointerup", f);
      stop?.();
    };
  }, []);

  const flags = useRef(g.flags.length);
  useEffect(() => {
    for (const f of g.flags.slice(flags.current)) HEARD[f]?.();
    flags.current = g.flags.length;
  }, [g.flags]);

  const lastLine = g.chat.at(-1);
  const [read, setRead] = useState(lastLine?.n ?? 0);
  const spoken = useRef(lastLine?.n ?? 0);
  useEffect(() => {
    if (!lastLine) return;
    if (spot === "orion") setRead(lastLine.n);
    if (lastLine.n <= spoken.current) return;
    for (const l of g.chat) if (l.n > spoken.current && l.by === "orion") {
      speak(l.text);
      if (l.spot) setPoint(l.spot);
    }
    spoken.current = lastLine.n;
    if (lastLine.by === "orion") sound.message();
  }, [lastLine, spot, g.chat]);
  const unread = g.chat.filter((l) => l.n > read && l.by === "orion").length;

  const use = async (item: ItemId, on: string) => {
    if (item === on) return;
    if (!(await tryAct({ type: "use", item, on }))) return hold(null);
    hold(null);
    if (on in ITEMS) return open(item.startsWith("map_") ? "table" : [item, on].includes("map") ? "map" : "blueprint");
    if (on === "cabinet" || on === "exit") sound.lock();
    open(on as SpotId);
  };

  const station: Station = useMemo(() => ({ g, act, tryAct, held, hold, open, watching }), [g, act, tryAct, held, open, watching]);
  const Close = spot && spot !== "orion" ? VIEWS[spot] : null;
  const news = g.log.at(-1);
  const who = (id: string) => (id === me() ? "Siz" : (g.seats.find((s) => s.id === id)?.name ?? "?"));

  return (
    <StationProvider value={station}>
      <main className={`esc ${power ? "lit" : "dim"}`}>
        <Back onBack={() => (sheet ? setSheet(null) : spot ? open(null) : exit())} />
        <header className="esc-top">
          <Clock deadline={g.deadline} recovery={g.recovery} />
          <button className="crew" onClick={() => setSheet("team")} aria-label="Jamoa">
            {g.seats.filter((s) => !s.gone).map((s) => <span key={s.id}><Plate id={s.id} name={s.name} size={28} /><small>{ROOM_NAMES[s.room]}</small></span>)}
          </button>
          {!watching && <button className="tool" onClick={() => setSheet("hint")} aria-label="Ishora">?</button>}
          <button className="tool" onClick={() => (setMuted(!mute), setMute(!mute))} aria-label={mute ? "Ovozni yoqish" : "Ovozni o'chirish"} aria-pressed={mute}>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor" />{mute ? <path d="m16.500 9.500 5 5m0-5-5 5" /> : <path d="M16.500 9a4 4 0 0 1 0 6M19 6.500a8 8 0 0 1 0 11" />}</svg>
          </button>
        </header>

        {goal && !moving && (
          <button className="esc-goal" onClick={toGoal}>
            <small>{goal.room === here ? "Sizning vazifangiz" : `Sizning vazifangiz, ${ROOM_NAMES[goal.room]}da`}</small>
            <span>{goal.text}</span>
            <b>{goal.room === here ? "Ko'rsat" : "O'tish"}</b>
          </button>
        )}
        <div className="esc-stage">
          {moving && <div className="esc-move" role="status"><b>{ROOM_NAMES[moving]} ochildi</b><span>Bu xonadagi ish tugadi. Hammangiz {ROOM_NAMES[moving].toLowerCase()}ga o'tyapsiz...</span></div>}
          <Scene key={here} room={here} g={g} power={power} point={point} onSpot={(s) => (haptic.tap(), setPoint(null), held ? void use(held, s) : open(s))} onBack={(r) => (r ? go(r) : (haptic.tap(), sound.wrong(), toast("Bu eshik ortingizdan qulflangan. Chiqish yo'li boshqaruv xonasida")))} onDropHint={!!held} />
          {news && !spot && <p className="esc-news" key={news.n}><b>{who(news.by)}</b> {news.text}</p>}
          {power && spot !== "orion" && (
            <button className="orion-call" onClick={() => open("orion")} aria-label={`ORION${unread ? `, ${unread} ta yangi xabar` : ""}`}>
              <i /><b>ORION</b>{unread > 0 && <em>{unread}</em>}
            </button>
          )}
          {spot && (
            <section className={`close-up ${spot}`} aria-label={spot in SPOTS ? SPOTS[spot as SpotId].name : TITLES[spot as "map"]}>
              <header><h2>{spot in SPOTS ? SPOTS[spot as SpotId].name : TITLES[spot as "map"]}</h2><button onClick={() => open(null)} aria-label="Yopish">✕</button></header>
              {Close ? <Close /> : <Terminal ask={(text) => act({ type: "orion", text })} />}
            </section>
          )}
        </div>

        <nav className="esc-rooms">
          {ROOM_IDS.map((r) => <button key={r} className={`${r === here ? "on" : ""} ${g.rooms.includes(r) ? "" : "shut"}`} aria-current={r === here ? "location" : undefined} onClick={() => go(r)}>{ROOM_NAMES[r]}</button>)}
        </nav>
        {!watching && <Bag g={g} held={held} hold={hold} use={use} look={(id) => LOOK[id] && open(LOOK[id]!)} />}
        {watching && <p className="esc-watch">Tomosha qilyapsiz</p>}

        {sheet === "team" && <Team g={g} watching={watching} tryAct={tryAct} onClose={() => setSheet(null)} who={who} />}
        {sheet === "hint" && <Hints g={g} tryAct={tryAct} onClose={() => setSheet(null)} />}
        {intro && (
          <section className="esc-intro" onClick={() => setIntro(false)}>
            <img src={PARTS[g.part].cover} alt="" />
            <div>
              <h1>QUTB-7</h1>
              <p>Bo'ron sizlarni tashlandiq rasadxonaga haydab kirdi. Po'lat eshik ortingizdan o'zi qulflandi, tok yo'q.</p>
              <p>Arxiv, Ustaxona, Gumbaz va Boshqaruv xonasidan o'tib, asosiy eshikni ochishingiz kerak.</p>
              <ul className="esc-how">
                <li><b>Qarash:</b> ekranni suring, xona 360° aylanadi. Yonib turgan doiralar bosiladigan joylar.</li>
                <li><b>Vazifa:</b> yuqoridagi satr sizga nima qilishni aytadi. Har kimga alohida ish beriladi, bosing, joyini ko'rsatadi.</li>
                <li><b>Buyumlar:</b> pastda turadi va hammaga umumiy. Buyumni bosing, keyin uni ishlatadigan joyni bosing.</li>
                <li><b>Keyingi xona:</b> xonadagi ish tugashi bilan hammangiz o'zi keyingi xonaga o'tasiz.</li>
                <li><b>Qiyin bo'lsa:</b> "?" ishora beradi, tok yongach ORION terminali ham yordam beradi.</li>
              </ul>
              <Button onClick={() => setIntro(false)}>Arxivga kirish</Button>
            </div>
          </section>
        )}
      </main>
    </StationProvider>
  );
}

/** How every wide picture was taken, written by scripts/escape-art/pano.py: the cube of the room is drawn from the same point. */
const VIEW: Record<RoomId, { hfov: number; pitch: number }> = {
  archive: { hfov: 79.0922, pitch: -5.6035 },
  workshop: { hfov: 79.0922, pitch: -4.4235 },
  dome: { hfov: 88.4304, pitch: 8.423 },
  control: { hfov: 79.0922, pitch: -4.3419 },
};
/** The door behind the player leads to where they came from; its middle and size in per cent of the wall behind. */
const BACK: Record<RoomId, { to: RoomId | null; door: [number, number, number, number]; lamps: [number, number][] }> = {
  archive: { to: null, door: [50, 63, 30, 52], lamps: [[21, 40], [79, 40]] },
  workshop: { to: "archive", door: [50, 71, 34, 58], lamps: [[50, 21]] },
  dome: { to: "workshop", door: [50, 61, 20, 42], lamps: [[30, 46], [70, 46]] },
  control: { to: "workshop", door: [50, 70, 36, 60], lamps: [[50, 19]] },
};

/** The room all around the player; the front is the sharp wide picture with everything that can be touched. */
function Scene({ room, g, power, point, onSpot, onBack, onDropHint }: { room: RoomId; g: EscapeView; power: boolean; point: SpotId | null; onSpot: (s: SpotId) => void; onBack: (r: RoomId | null) => void; onDropHint: boolean }) {
  const look = useRef<LookHandle>(null);
  const [sharp, setSharp] = useState(false);
  useEffect(() => {
    if (!point || SPOTS[point].room !== room) return;
    const [x0, y0, x1, y1] = HOT[room][point]!;
    look.current!.toPoint((x0 + x1) / 2, (y0 + y1) / 2);
  }, [point, room]);
  const back = BACK[room];
  return (
    <Look
      handle={look}
      className={`esc-scene ${room}`}
      face={(f) => pic(`${room}-${f}`)}
      {...VIEW[room]}
      start={FOCUS[room]}
      front={
        <>
          <img src={pic(`${room}-s`)} alt="" draggable={false} />
          <img className={`sharp ${sharp ? "on" : ""}`} src={pic(room)} alt="" draggable={false} ref={(i) => void (i?.complete && i.naturalWidth && setSharp(true))} onLoad={() => setSharp(true)} />
          <Lights room={room} g={g} power={power} />
          <Ambient room={room} power={power} />
          {(Object.entries(HOT[room]) as [SpotId, Rect][]).map(([id, r]) => {
            const here = g.seats.filter((s) => s.id !== me() && !s.gone && s.room === room && s.spot === id);
            return (
              <button key={id} className={`esc-spot ${id} ${point === id ? "point" : ""} ${onDropHint ? "dropping" : ""}`} data-drop={id} style={at(r)} onClick={() => onSpot(id)} aria-label={SPOTS[id].name}>
                <i />
                {here.length > 0 && <span>{here.map((s) => <Plate key={s.id} id={s.id} name={s.name} size={26} />)}</span>}
              </button>
            );
          })}
        </>
      }
      behind={
        <>
          {back.lamps.map(([x, y], i) => <i key={i} className={`glow lamp ${i ? "late" : ""}`} style={{ left: `${x}%`, top: `${y}%`, width: "46%" }} />)}
          <button className="back-door" style={{ left: `${back.door[0]}%`, top: `${back.door[1]}%`, width: `${back.door[2]}%`, height: `${back.door[3]}%` }} onClick={() => onBack(back.to)} aria-label={back.to ? `${ROOM_NAMES[back.to]}ga qaytish` : "Kirgan eshik"}><b>{back.to ? ROOM_NAMES[back.to] : "Kirish"}</b></button>
        </>
      }
    />
  );
}

/** Lamps and screens that change with the state of the station. */
function Lights({ room, g, power }: { room: RoomId; g: EscapeView; power: boolean }) {
  if (room === "archive") return <><i className="glow lamp" style={{ left: "26.8%", top: "31%", width: "26%" }} /><i className="glow lamp late" style={{ left: "62%", top: "31%", width: "26%" }} /><i className="glow desk" style={{ left: "40.4%", top: "57%", width: "13%" }} /></>;
  if (room === "workshop") return <><i className={`glow ${power ? "steady" : "lamp"}`} style={{ left: "44.500%", top: "27%", width: "34%" }} />{power && <i className="glow hum" style={{ left: "80%", top: "68%", width: "26%" }} />}</>;
  if (room === "dome") return <i className="glow moonlight" style={{ left: "50%", top: "24%", width: "44%" }} />;
  const r = RECT.control;
  const [x0, y0, x1, y1] = r.orion;
  const last = [...g.chat].reverse().find((l) => l.by === "orion")?.text ?? "";
  const lamps = [power, g.flags.includes("freq"), g.flags.includes("signal")];
  return (
    <>
      <div className="crt" style={{ left: `${(x0 + 0.018) * 100}%`, top: `${(y0 + 0.028) * 100}%`, width: `${(x1 - x0 - 0.036) * 100}%`, height: `${(y1 - y0 - 0.075) * 100}%` }}><b>ORION</b><span>{last}</span></div>
      {lamps.map((on, i) => <i key={i} className={`door-lamp ${on ? "on" : ""}`} style={{ left: `${77.95 + i * 1.72}%`, top: "26.2%" }} />)}
      <i className="glow lamp" style={{ left: "27%", top: "29%", width: "20%" }} />
    </>
  );
}

function Bag({ g, held, hold, use, look }: { g: EscapeView; held: ItemId | null; hold: (id: ItemId | null) => void; use: (item: ItemId, on: string) => Promise<void>; look: (id: ItemId) => void }) {
  const [ghost, setGhost] = useState<{ id: ItemId; x: number; y: number } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  useEffect(() => {
    if (held && !g.items.includes(held)) hold(null);
  }, [held, g.items, hold]);
  const target = (x: number, y: number) => (document.elementFromPoint(x, y)?.closest("[data-drop]") as HTMLElement | null)?.dataset.drop ?? null;
  const press = (e: Press, id: ItemId) => {
    if (e.button > 0) return;
    const [sx, sy, pid] = [e.clientX, e.clientY, e.pointerId];
    let far = false;
    const move = (m: PointerEvent) => {
      if (m.pointerId !== pid) return;
      far ||= Math.hypot(m.clientX - sx, m.clientY - sy) > 9;
      if (!far) return;
      setGhost({ id, x: m.clientX, y: m.clientY });
      const t = target(m.clientX, m.clientY);
      setOver(t === id ? null : t);
    };
    const end = (m: PointerEvent) => {
      if (m.pointerId !== pid) return;
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", end);
      removeEventListener("pointercancel", end);
      setGhost(null);
      setOver(null);
      if (m.type === "pointercancel") return;
      if (far) {
        const t = target(m.clientX, m.clientY);
        if (t && t !== id) void use(id, t);
        return;
      }
      tap(id);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", end);
    addEventListener("pointercancel", end);
  };
  const tap = (id: ItemId) => {
    haptic.tap();
    sound.tick();
    if (held && held !== id) return void use(held, id);
    hold(held === id ? null : id);
  };
  return (
    <section className="bag" aria-label="Buyumlar">
      {held && (
        <p className="bag-note"><b>{ITEMS[held].name}</b> {ITEMS[held].about}{LOOK[held] && <button onClick={() => (look(held), hold(null))}>Ko'rish</button>}</p>
      )}
      <ul>
        {g.items.filter((id) => id !== "cables" || !g.flags.includes("power")).map((id) => (
          <li key={id}>
            <button className={`${held === id ? "on" : ""} ${over === id ? "over" : ""} ${ghost?.id === id ? "gone" : ""}`} data-drop={id} aria-label={ITEMS[id].name} aria-pressed={held === id} onPointerDown={(e) => press(e, id)} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), tap(id))}>
              <img src={pic(thumb(id))} alt="" draggable={false} />
            </button>
          </li>
        ))}
        {!g.items.length && <li className="none">Topilgan buyumlar shu yerda turadi</li>}
      </ul>
      {ghost && <img className="ghost" src={pic(thumb(ghost.id))} alt="" style={{ left: ghost.x, top: ghost.y }} />}
      {over && over in SPOTS && <span className="ghost-name">{SPOTS[over as SpotId].name}</span>}
    </section>
  );
}

function Sheet({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="sheet esc-sheet" role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div>{children}<Button kind="line" onClick={onClose}>Yopish</Button></div>
    </div>
  );
}

function Team({ g, watching, tryAct, onClose, who }: { g: EscapeView; watching: boolean; tryAct: (a: object) => Promise<boolean>; onClose: () => void; who: (id: string) => string }) {
  const voted = g.votes.includes(me());
  return (
    <Sheet label="Jamoa" onClose={onClose}>
      <h2>Jamoa</h2>
      <ul className="crew-list">{g.seats.map((s) => <li key={s.id}><Plate id={s.id} name={s.name} size={34} /><b>{who(s.id)}</b><span>{s.gone ? "chiqib ketdi" : s.spot ? `${ROOM_NAMES[s.room]}, ${SPOTS[s.spot].name.toLowerCase()}` : ROOM_NAMES[s.room]}</span></li>)}</ul>
      {g.log.length > 0 && <><h3>So'nggi harakatlar</h3><ul className="log">{[...g.log].reverse().map((l) => <li key={l.n}><b>{who(l.by)}</b> {l.text}</li>)}</ul></>}
      {g.recovery && !watching && <><p className="how">Vaqt tugagan, tiklash rejimi: oxirigacha yechsa bo'ladi, lekin natija reytingga kirmaydi.</p><Button kind="red" onClick={() => tryAct({ type: "vote", on: !voted })}>{voted ? "Fikrimdan qaytdim" : `O'yinni yakunlash (${g.votes.length}/${Math.floor(g.seats.filter((s) => !s.gone).length / 2) + 1})`}</Button></>}
    </Sheet>
  );
}

function Hints({ g, tryAct, onClose }: { g: EscapeView; tryAct: (a: object) => Promise<boolean>; onClose: () => void }) {
  const left = g.hints.total - g.hints.used;
  return (
    <Sheet label="Ishoralar" onClose={onClose}>
      <h2>Ishoralar</h2>
      {g.hints.told.length ? <ol className="told">{g.hints.told.map((t) => <li key={t}>{t}</li>)}</ol> : <p className="how">Bu bosqichda hali ishora olinmagan. Har biri oldingisidan aniqroq va qimmatroq, ball butun jamoadan ayiriladi.</p>}
      {left > 0 ? <Button onClick={() => tryAct({ type: "hint" })}>{`Ishora olish, −${HINT_COST[g.hints.used]} ball`}</Button> : <p className="how">Bu bosqichning ishoralari shu edi.</p>}
    </Sheet>
  );
}

// ---- the end ----
export function EscapeResult({ room, act, exit }: TableProps) {
  const g = room.game as EscapeView;
  const out = !!g.doneAt;
  const s = g.score;
  useTint(out ? "#2a1c12" : DARK);
  const others = room.seats.filter((x) => x.id !== room.host);
  const allReady = others.every((x) => room.ready?.includes(x.id));
  const seated = room.seats.some((x) => x.id === me());
  const rows: [string, number][] = s ? [["Rasadxonadan chiqish", s.base], ["Vaqt", s.time], ["Yashirin dalil", s.bonus], ["Ishorasiz", s.clean], ["Aniqlik", s.exact], ["Ishoralar", s.hints]] : [];
  return (
    <section className={`finale esc-end ${out ? "out" : "in"}`}>
      <div className="esc-end-pic"><img src={pic(out ? "dawn" : "c-exit")} alt="" /></div>
      <div className="finale-body">
        <h2>{out ? (g.recovery ? "Baribir chiqdingiz" : "Chiqdingiz!") : "Eshik yopiq qoldi"}</h2>
        <p>{out ? (g.recovery ? "Vaqt tugagan edi, shuning uchun natija reytingga kirmaydi." : `Bo'ron tindi. ${clock(g.doneAt! - g.startAt)} ichida, birga.`) : "Bo'ron rasadxonani yana ko'mib tashladi. Keyingi safar tezroq bo'lasiz."}</p>
        {s && !g.recovery && <><strong className="total">{s.total}<small>/1000</small></strong><dl>{rows.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v > 0 ? `+${v}` : v}</dd></div>)}</dl></>}
        {!!room.award?.[me()] && <b className="gain">Reytingga +{room.award[me()]} ball</b>}
        <ul className="crew-end">{g.seats.map((x) => <li key={x.id}><Plate id={x.id} name={x.name} size={34} /><span>{x.id === me() ? "Siz" : x.name}</span></li>)}</ul>
      </div>
      <footer className="pair">
        <Button kind="line" onClick={exit}>Chiqish</Button>
        {room.host === me() ? <Button disabled={room.seats.length < room.min || !allReady} onClick={() => attempt(act({ type: "start" }))}>{room.seats.length < room.min ? "O'yinchi kutilmoqda" : allReady ? "Qayta urinish" : "Hamma tayyor bo'lsin"}</Button> : seated ? <ReadyButton room={room} act={act} /> : null}
      </footer>
    </section>
  );
}
