"use client";
import { BOT_NAME } from "@/modules/arcade/rules/types";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { ApiError, OFFLINE, api, insist, keepHome, lastHome, me, signIn, type BoardRow, type HomeData, type OpenTable, type RoomView, type Session } from "./api";
import { Art, BoardArt } from "./Art";
import { flush } from "./outbox";
import { isStale, keepApp } from "./keep";
import { savedGame, type Fresh } from "./saved";
import { Icon } from "./icons";
import { applyTheme, haptic, initData, paintChrome, tgApp, themeColor } from "./tg";
import type { RoomGame } from "@/modules/arcade/rules/types";
import type { Mode } from "@/modules/arcade/rules/xo";
import type { ZkBrief, ZkView } from "@/modules/zakovat/view";
import { Back, Button, NIGHT, Notice, Plate, Toaster, attempt, toast, useTint } from "./ui";

const loadRoom = () => import("./Room");
const loadJump = () => import("./Jump");
const loadPong = () => import("./Pong");
const loadCheckers = () => import("./Checkers");
const loadXo = () => import("./Xo");
const loadDetective = () => import("./Detective");
const loadEscape = () => import("./Escape");
const loadZakovat = () => import("./Zakovat");
const files: (() => Promise<unknown>)[] = [];
/** A screen in its own file. Once that file is here it is drawn at once; `dynamic` alone would still show an empty screen for a moment. */
function late<M, P extends object>(load: () => Promise<M>, pick: (m: M) => ComponentType<P>): ComponentType<P> {
  let here: ComponentType<P> | null = null;
  const take = () => load().then((m) => (here = pick(m)));
  const Waits = dynamic(take, { ssr: false }) as ComponentType<P>;
  files.push(take);
  return function Late(props: P) {
    const [Now] = useState(() => here ?? Waits);
    return <Now {...props} />;
  };
}
const Room = late(loadRoom, (m) => m.Room);
const XoMenu = late(loadXo, (m) => m.XoMenu);
const XoAi = late(loadXo, (m) => m.XoAi);
const CheckersAi = late(loadCheckers, (m) => m.CheckersAi);
const Jump = late(loadJump, (m) => m.JumpSolo);
const Pong = late(loadPong, (m) => m.Pong);
/** So many of them are games that run on the phone; the rest need the server anyway and come after. */
const PHONE = files.length;
const DetectiveMenu = late(loadDetective, (m) => m.DetectiveMenu);
const EscapeMenu = late(loadEscape, (m) => m.EscapeMenu);
const Zakovat = late(loadZakovat, (m) => m.Zakovat);
/** The real Zakovat: the server keeps the questions, the clock and the answers. */
const zakovatSource = { load: () => api<ZkView>("zk"), spin: () => api<ZkView>("zk_spin"), answer: (choice: number) => api<ZkView>("zk_answer", { choice }) };

type Screen = { at: "home" } | { at: "board" } | { at: "room"; id: string | null; fresh?: Fresh } | { at: "jump" } | { at: "pong" } | { at: "checkers" } | { at: "checkers_ai" } | { at: "xo" } | { at: "xo_ai"; mode: Mode } | { at: "zakovat" } | { at: "detective" } | { at: "escape" } | { at: "imperiya" };
export const NAMES: Record<string, string> = { uno: "UNO", mafia: "Mafiya", checkers: "Shashka", duel: "Sakrash dueli", jump: "Sakrash", pong: "Ping-pong", trail: "Xodilka", xo: "X-O", detective: "Detektiv", escape: "Escape Room", pongduel: "Ping-pong dueli", imperiya: "IMPERIYA" };

export function App() {
  const [screen, setScreen] = useState<Screen>({ at: "home" });
  const [s, setS] = useState<Session | null>(null);
  const [problem, setProblem] = useState<{ text: string; offline: boolean } | null>(null);

  const fresh = useRef(false); // the sign-in answer already holds the menu

  const enter = useCallback(async (group?: string) => {
    setProblem(null);
    try {
      const got = await signIn(group);
      fresh.current = !got.room && !got.toZakovat;
      setS(got);
      void flush(); // results that were waiting for a connection
      if (got.room) setScreen({ at: "room", id: got.room });
      else if (got.toZakovat) setScreen({ at: "zakovat" });
    } catch (e) {
      setProblem({ text: (e as Error).message, offline: e instanceof ApiError && e.status === OFFLINE });
    }
  }, []);

  useEffect(() => {
    applyTheme();
    setS((now) => now ?? lastHome()); // the menu is on screen at once; the server's answer replaces it
    void enter();
    let tries = 0;
    const hello = () => {
      const app = tgApp();
      if (!app) return void (++tries < 40 && setTimeout(hello, 100));
      if (initData()) document.documentElement.dataset.tg = "1";
      app.ready();
      app.expand();
      app.disableVerticalSwipes?.();
      paintChrome();
    };
    hello();
    // fetch the games while the person looks at the menu
    const id = setTimeout(async () => {
      await Promise.all(files.slice(0, PHONE).map((f) => f())).catch(() => undefined);
      await Promise.all(files.slice(PHONE).map((f) => f())).catch(() => undefined);
      void keepApp(() => renew.current()); // then the app itself and the pictures stay on the phone
    }, 300);
    return () => clearTimeout(id);
  }, [enter]);

  // the connection is back: go on by itself
  const cut = !!problem?.offline;
  useEffect(() => {
    if (!cut) return;
    const again = () => void enter();
    const id = setTimeout(again, 5000);
    addEventListener("online", again);
    return () => {
      clearTimeout(id);
      removeEventListener("online", again);
    };
  }, [cut, problem, enter]);

  const menu = screen.at === "home" || screen.at === "board";
  useEffect(() => {
    if (menu) paintChrome(themeColor());
  }, [menu]);

  useEffect(() => {
    if (s?.token) keepHome(s); // next time the menu opens with these numbers
  }, [s]);

  /** A newer version has come to the phone: the menu opens again with it, a game is never interrupted. */
  const renew = useRef<() => void>(() => undefined);
  const idle = screen.at === "home";
  renew.current = () => {
    if (idle && isStale()) location.reload();
  };
  useEffect(() => renew.current(), [idle]);

  const goHome = useCallback(() => setScreen({ at: "home" }), []);
  const token = s?.token;
  useEffect(() => {
    if (screen.at !== "home" || !token) return;
    let live = true;
    const merge = (part: Partial<HomeData>) => {
      if (!live) return;
      // nothing new: the menu is not drawn again
      setS((old) => (old && (Object.keys(part) as (keyof HomeData)[]).some((k) => JSON.stringify(old[k]) !== JSON.stringify(part[k])) ? { ...old, ...part } : old));
    };
    if (!fresh.current) void api<HomeData>("home").then(merge, () => undefined);
    fresh.current = false;
    // only the list of open tables changes while the menu is on screen
    const id = setInterval(() => document.hidden || void api<{ rooms: OpenTable[] }>("rooms").then(merge, () => undefined), 5000);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [screen.at, token]);

  const open = async (type: string, option?: string, rival?: boolean) => {
    if (type !== "detective" && type !== "escape" && type !== "pongduel") return setScreen({ at: "room", id: null, fresh: { type: type as RoomGame, option, rival } }); // on screen at once, see table.ts
    await attempt(insist<RoomView>("create", { type, option, rival }).then((r) => setScreen({ at: "room", id: r.id })));
  };

  return (
    <div className="app">
      {screen.at === "room" && <Room key={screen.id ?? screen.fresh?.type} id={screen.id} fresh={screen.fresh ?? null} onExit={goHome} />}
      {screen.at === "jump" && <Jump onExit={goHome} onDuel={() => open("duel", undefined, true)} best={s?.stats.best.jump ?? 0} />}
      {screen.at === "pong" && <Pong onExit={goHome} onDuel={() => open("pongduel")} best={s?.stats.best.pong ?? 0} />}
      {screen.at === "checkers" && <CheckersMenu onExit={goHome} onFriend={() => open("checkers")} onStart={() => setScreen({ at: "checkers_ai" })} />}
      {screen.at === "checkers_ai" && <CheckersAi onExit={goHome} />}
      {screen.at === "xo" && <XoMenu onExit={goHome} onFriend={(mode) => open("xo", mode)} onStart={(mode) => setScreen({ at: "xo_ai", mode })} />}
      {screen.at === "xo_ai" && <XoAi mode={screen.mode} onExit={goHome} />}
      {screen.at === "detective" && <DetectiveMenu onExit={goHome} onOpen={(id) => open("detective", id)} onRoom={(id) => setScreen({ at: "room", id })} />}
      {screen.at === "escape" && <EscapeMenu onExit={goHome} onOpen={(id) => open("escape", id)} onRoom={(id) => setScreen({ at: "room", id })} />}
      {screen.at === "imperiya" && <ImperiyaPreview onExit={goHome} />}
      {screen.at === "zakovat" && <Zakovat source={zakovatSource} onExit={goHome} />}
      {/* the menu stays in place behind a game, so coming back shows it at once instead of building it again */}
      <div style={{ display: screen.at === "home" ? "contents" : "none" }}>
        {problem?.offline && !s ? (
          <Notice art={<Icon name="offline" size={210} />} title="Internet uzildi" note="Ulanish tiklangach, shu yerdan davom etasiz.">
            <Button onClick={() => enter()}>Qayta urinish</Button>
          </Notice>
        ) : (
          <Home s={s} problem={problem} shown={screen.at === "home"} onGroup={enter} go={setScreen} open={open} />
        )}
      </div>
      {menu && (
        <>
          {screen.at === "board" && <Board s={s} onPlay={goHome} />}
          <nav className="tabs">
            {(["home", "board"] as const).map((t) => (
              <button key={t} className={screen.at === t ? "on" : ""} aria-current={screen.at === t ? "page" : undefined} onClick={() => (haptic.tap(), setScreen({ at: t }))}>
                <Icon name={t === "home" ? "games" : "board"} size={22} />
                {t === "home" ? "O'yinlar" : "Reyting"}
              </button>
            ))}
          </nav>
        </>
      )}
      <Toaster />
    </div>
  );
}

function Home({ s, problem, shown, onGroup, go, open }: { s: Session | null; problem: { text: string; offline: boolean } | null; shown: boolean; onGroup: (g?: string) => Promise<void>; go: (x: Screen) => void; open: (type: string) => Promise<void> }) {
  const best = s?.stats.best ?? {};
  const locked = !!problem && !problem.offline; // without a connection the games against the computer still run
  const table = (type: string) => (locked ? () => toast(problem.text) : () => open(type));
  const left = useMemo(() => (shown && s ? savedGame() : null), [shown, s]);
  const tiles: GameTile[] = [
    { id: "uno", sub: "2-8 kishi", run: table("uno") },
    { id: "detective", sub: "4 ta ish, 2-5 kishi", run: () => go({ at: "detective" }) },
    { id: "escape", sub: "2-5 kishi, birga", note: "Tashlandiq rasadxonadan 22 daqiqada chiqing.", run: () => go({ at: "escape" }) },
    { id: "trail", sub: "2-6 kishi", run: table("trail") },
    { id: "xo", sub: "2 kishi yoki yakka", run: () => go({ at: "xo" }) },
    { id: "mafia", sub: "5-12 kishi", run: table("mafia") },
    { id: "checkers", sub: "2 kishi yoki yakka", run: () => go({ at: "checkers" }) },
    { id: "jump", sub: best.jump ? `Rekord ${best.jump}` : "Yakka yoki duel", run: () => go({ at: "jump" }) },
    { id: "pong", sub: best.pong ? `Rekord ${best.pong} zarba` : "Yakka yoki duel", run: () => go({ at: "pong" }) },
    { id: "imperiya", sub: "Strategiya, iqtisodiyot", note: "O'z shahringni qur, iqtisodiyotingni rivojlantir va raqiblaringdan kuchliroq imperiya yarat.", status: "coming_soon", run: () => go({ at: "imperiya" }) },
  ];
  return (
    <main className="home">
      <header>
        <div>
          <h1>{s ? s.stats.points : "\u00a0"}</h1>
          <p>{!s ? "\u00a0" : s.stats.points ? `ball, guruhda ${s.stats.rank}-o'rin` : "ball. Birinchi o'yinni boshlang"}</p>
        </div>
        {s && s.groups.length > 1 ? (
          <label className="group">
            <select value={s.gid} onChange={(e) => void onGroup(e.target.value)} aria-label="Guruh">
              {s.groups.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}
            </select>
            <Icon name="pick" size={20} />
          </label>
        ) : (
          <span className="group">{s?.groups.find((g) => g.id === s.gid)?.title}</span>
        )}
      </header>
      {problem && (
        <div className="strip">
          <p>{problem.offline ? "Internet yo'q. Bot bilan o'yinlar ishlayveradi." : problem.text}</p>
          <button className="go" onClick={() => void onGroup()}>Qayta urinish</button>
        </div>
      )}
      {s?.zakovat && <ZakovatStrip z={s.zakovat} onOpen={() => go({ at: "zakovat" })} />}
      {left && (
        <div className="strip">
          <p><b>{NAMES[left.tape.type]}</b>Bot bilan o'yiningiz to'xtab turibdi</p>
          <button className="go" onClick={() => (haptic.tap(), go({ at: "room", id: left.room, fresh: { type: left.tape.type, option: left.tape.option, resume: true } }))}>Davom</button>
        </div>
      )}
      {s?.rooms.filter((r) => r.id !== left?.room).map((r) => <OpenRoom key={r.id} r={r} mine={r.players.some((p) => p.id === s.me.id)} onOpen={() => go({ at: "room", id: r.id })} />)}
      <div className="tiles">{tiles.map((t) => <Tile key={t.id} {...t} />)}</div>
    </main>
  );
}

/** The week's Zakovat on the menu: open, coming, or waiting for its results. */
function ZakovatStrip({ z, onOpen }: { z: ZkBrief; onOpen: () => void }) {
  const day = (ms: number) => new Intl.DateTimeFormat("uz-UZ", { weekday: "long", hour: "2-digit", minute: "2-digit" }).format(ms);
  const [title, note, go] =
    z.state === "open"
      ? ["Zakovat ochiq", z.left ? `${z.left} ta savolingiz bor` : "Ulushingiz tayyor", z.left ? "Kirish" : "Ko'rish"]
      : z.state === "closed"
        ? ["Zakovat yopildi", `Natija ${day(z.resultsAt)}`, "Ko'rish"]
        : ["Zakovat yakshanba", z.texts ? `${z.texts} ta matn yig'ildi` : "Matnlar yig'ilmoqda", "Ko'rish"];
  return (
    <div className={`strip zk-strip ${z.state}`}>
      <span className="zk-mark" aria-hidden>Z</span>
      <p><b>{title}</b>{note}</p>
      <button className="go" onClick={() => (haptic.tap(), onOpen())}>{go}</button>
    </div>
  );
}

function OpenRoom({ r, mine, onOpen }: { r: OpenTable; mine: boolean; onOpen: () => void }) {
  const playing = r.status === "playing";
  return (
    <div className="strip">
      <span className="faces">{r.players.slice(0, 3).map((p) => <Plate key={p.id} id={p.id} name={p.name} size={30} />)}</span>
      <p><b>{NAMES[r.type]}</b>{mine ? "o'yiningiz ochiq" : playing ? "o'yin ketyapti" : `${r.host} kutyapti`}</p>
      <button className="go" onClick={() => (haptic.tap(), onOpen())}>{mine ? "Qaytish" : playing ? "Ko'rish" : "Qo'shilish"}</button>
    </div>
  );
}

/** A game on the menu. One that is "coming_soon" only opens its preview: the server has no such game. */
type GameTile = { id: string; sub: string; note?: string; status?: "coming_soon"; run: () => unknown };

function Tile({ id, sub, note, status, run }: GameTile) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      className={`tile ${id} ${busy ? "busy" : ""}`}
      disabled={busy}
      onClick={async () => {
        haptic.tap();
        const r = run();
        if (!(r instanceof Promise)) return;
        setBusy(true);
        await r;
        setBusy(false);
      }}
    >
      <Art id={id} />
      <b>{NAMES[id]}</b>
      <span className="sub">{sub}</span>
      {note && <span className="note">{note}</span>}
      {status === "coming_soon" && <span className="soon">Tez kunda</span>}
    </button>
  );
}

function CheckersMenu({ onExit, onFriend, onStart }: { onExit: () => void; onFriend: () => Promise<void>; onStart: () => void }) {
  useTint(NIGHT);
  return (
    <main className="setup wood">
      <Back onBack={onExit} />
      <div className="hero"><BoardArt /></div>
      <h1>Shashka</h1>
      <footer>
        <Button onClick={onStart}>Boshlash</Button>
        <Button kind="line" icon="friends" onClick={onFriend}>Do'st bilan o'ynash</Button>
      </footer>
    </main>
  );
}

/** Imperiya is only announced: a cover and what it will be, with nothing to start. */
function ImperiyaPreview({ onExit }: { onExit: () => void }) {
  useTint("#0c1a14");
  return (
    <main className="setup empire">
      <Back onBack={onExit} />
      <div className="empire-cover"><Art id="imperiya" /></div>
      <span className="soon">Tez kunda</span>
      <h1>{NAMES.imperiya}</h1>
      <p className="motto">Kichik shahardan buyuk imperiyagacha</p>
      <p className="how">Har bir qaroring muhim. Shaharni rejalashtir, resurslaringni boshqar, iqtisodiyotingni rivojlantir va o'z imperiyangni yarat. Kelajakda boshqa o'yinchilar bilan ham kuch sinashishing mumkin.</p>
      <ul>
        <li><h2>Shahar qurish</h2><p>O'z hududingni rivojlantir.</p></li>
        <li><h2>Iqtisodiyot</h2><p>Mablag' va resurslarni boshqar.</p></li>
        <li><h2>Raqobat</h2><p>Boshqa imperiyalar bilan bellash.</p></li>
      </ul>
    </main>
  );
}

const BOARDS = ["all", "uno", "detective", "escape", "trail", "xo", "mafia", "checkers", "jump", "pong"];
const cache = new Map<string, BoardRow[]>();

function Board({ s, onPlay }: { s: Session | null; onPlay: () => void }) {
  const [game, setGame] = useState("all");
  const [period, setPeriod] = useState("all");
  const [credits, setCredits] = useState(false);
  const key = `${s?.gid}:${game}:${period}`;
  const [loaded, setLoaded] = useState<{ key: string; rows: BoardRow[] } | null>(null);
  const rows = loaded?.key === key ? loaded.rows : cache.get(key);
  useEffect(() => {
    let live = true;
    api<{ rows: BoardRow[] }>("board", { game, period }).then(
      (r) => {
        cache.set(key, r.rows);
        if (live) setLoaded({ key, rows: r.rows });
      },
      (e) => live && toast((e as Error).message),
    );
    return () => void (live = false);
  }, [key, game, period]);

  const top = rows?.[0];
  const share = (r: BoardRow) => `${top?.value ? Math.max(4, Math.round((r.value / top.value) * 100)) : 4}%`;
  const wins = (r: BoardRow) => r.note ?? (r.wins ? `${r.wins} g'alaba` : `${r.games} o'yin`);
  return (
    <main className="board">
      <header>
        <h1>Reyting</h1>
        <div className="period">
          {[["all", "Jami"], ["day", "Bugun"]].map(([id, t]) => <button key={id} className={period === id ? "on" : ""} onClick={() => setPeriod(id)}>{t}</button>)}
        </div>
      </header>
      <div className="chips">
        {BOARDS.map((g) => <button key={g} className={game === g ? "on" : ""} onClick={() => setGame(g)}>{g === "all" ? "Hammasi" : NAMES[g]}</button>)}
      </div>
      {rows && !top && (
        <Notice art={<Trophy />} title="Kubok hali egasiz" note="Birinchi o'yinni yutgan odam shu yerda turadi.">
          <Button onClick={onPlay}>O'yin tanlash</Button>
        </Notice>
      )}
      {top && (
        <div className="leader">
          <i>1</i>
          <Plate id={top.id} name={top.name} size={46} />
          <span><b>{top.id === me() && !top.note ? "Siz" : top.name}</b><small>{wins(top)}</small></span>
          <strong>{top.value}</strong>
        </div>
      )}
      <ol>
        {rows?.slice(1).map((r, i) => (
          <li key={r.note ? i : r.id} className={r.id === me() ? "me" : ""}>
            <i>{i + 2}</i>
            <Plate id={r.id} name={r.name} size={34} />
            <b>{r.id === me() && !r.note ? "Siz" : r.name}{r.note && <small>{r.note}</small>}</b>
            <strong>{r.value}</strong>
            <u style={{ width: share(r) }} />
          </li>
        ))}
      </ol>
      <button className="credits" onClick={() => setCredits(!credits)} aria-expanded={credits}>Mualliflar</button>
      {credits && <p className="credits-text">Siluetlar: Lorc, Delapouite va boshqalar, game-icons.net, CC BY 3.0, rangi o'zgartirilgan. Ikonkalar: Google Material Symbols, Apache 2.0. 3D modellar va teksturalar: Poly Haven, CC0. Globus: Natural Earth. Shriftlar: Sofia Sans va Onest, OFL.</p>}
    </main>
  );
}

const Trophy = () => <img className="ink" src="/play/trophy.svg" alt="" />;
