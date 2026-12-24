"use client";
import { BOT_NAME } from "@/modules/arcade/rules/types";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, OFFLINE, api, insist, keepHome, lastHome, me, signIn, type BoardRow, type HomeData, type OpenTable, type RoomView, type Session } from "./api";
import { Art, BoardArt } from "./Art";
import { Icon } from "./icons";
import { applyTheme, haptic, initData, paintChrome, tgApp, themeColor } from "./tg";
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
const Room = dynamic(() => loadRoom().then((m) => m.Room), { ssr: false });
const Jump = dynamic(() => loadJump().then((m) => m.JumpSolo), { ssr: false });
const Pong = dynamic(() => loadPong().then((m) => m.Pong), { ssr: false });
const CheckersAi = dynamic(() => loadCheckers().then((m) => m.CheckersAi), { ssr: false });
const XoMenu = dynamic(() => loadXo().then((m) => m.XoMenu), { ssr: false });
const XoAi = dynamic(() => loadXo().then((m) => m.XoAi), { ssr: false });
const DetectiveMenu = dynamic(() => loadDetective().then((m) => m.DetectiveMenu), { ssr: false });
const EscapeMenu = dynamic(() => loadEscape().then((m) => m.EscapeMenu), { ssr: false });
const Zakovat = dynamic(() => loadZakovat().then((m) => m.Zakovat), { ssr: false });
/** The real Zakovat: the server keeps the questions, the clock and the answers. */
const zakovatSource = { load: () => api<ZkView>("zk"), spin: () => api<ZkView>("zk_spin"), answer: (choice: number) => api<ZkView>("zk_answer", { choice }) };

type Screen = { at: "home" } | { at: "board" } | { at: "room"; id: string } | { at: "jump" } | { at: "pong" } | { at: "checkers" } | { at: "checkers_ai" } | { at: "xo" } | { at: "xo_ai"; mode: Mode } | { at: "zakovat" } | { at: "detective" } | { at: "escape" } | { at: "imperiya" };
export const NAMES: Record<string, string> = { uno: "UNO", mafia: "Mafiya", checkers: "Shashka", duel: "Sakrash dueli", jump: "Sakrash", pong: "Ping-pong", trail: "Xodilka", xo: "X-O", detective: "Detektiv", escape: "Escape Room", imperiya: "IMPERIYA" };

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
    const id = setTimeout(() => void Promise.all([loadRoom(), loadJump(), loadPong(), loadCheckers(), loadXo()]).catch(() => undefined), 600);
    return () => clearTimeout(id);
  }, [enter]);

  const menu = screen.at === "home" || screen.at === "board";
  useEffect(() => {
    if (menu) paintChrome(themeColor());
  }, [menu]);

  useEffect(() => {
    if (s?.token) keepHome(s); // next time the menu opens with these numbers
  }, [s]);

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
    await attempt(insist<RoomView>("create", { type, option, rival }).then((r) => setScreen({ at: "room", id: r.id })));
  };

  return (
    <div className="app">
      {screen.at === "room" && <Room id={screen.id} onExit={goHome} />}
      {screen.at === "jump" && <Jump onExit={goHome} onDuel={() => open("duel", undefined, true)} best={s?.stats.best.jump ?? 0} />}
      {screen.at === "pong" && <Pong onExit={goHome} best={s?.stats.best.pong ?? 0} />}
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
          <Home s={s} problem={problem?.text ?? ""} onGroup={enter} go={setScreen} open={open} />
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

function Home({ s, problem, onGroup, go, open }: { s: Session | null; problem: string; onGroup: (g?: string) => Promise<void>; go: (x: Screen) => void; open: (type: string) => Promise<void> }) {
  const best = s?.stats.best ?? {};
  const locked = !!problem;
  const table = (type: string) => (locked ? () => toast(problem) : () => open(type));
  const tiles: GameTile[] = [
    { id: "uno", sub: "2-8 kishi", run: table("uno") },
    { id: "detective", sub: "4 ta ish, 2-5 kishi", run: () => go({ at: "detective" }) },
    { id: "escape", sub: "2-5 kishi, birga", note: "Tashlandiq rasadxonadan 22 daqiqada chiqing.", run: () => go({ at: "escape" }) },
    { id: "trail", sub: "2-6 kishi", run: table("trail") },
    { id: "xo", sub: "2 kishi yoki yakka", run: () => go({ at: "xo" }) },
    { id: "mafia", sub: "5-12 kishi", run: table("mafia") },
    { id: "checkers", sub: "2 kishi yoki yakka", run: () => go({ at: "checkers" }) },
    { id: "jump", sub: best.jump ? `Rekord ${best.jump}` : "Yakka yoki duel", run: () => go({ at: "jump" }) },
    { id: "pong", sub: best.pong ? `Rekord ${best.pong} zarba` : `${BOT_NAME}ga qarshi`, run: () => go({ at: "pong" }) },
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
          <p>{problem}</p>
          <button className="go" onClick={() => void onGroup()}>Qayta urinish</button>
        </div>
      )}
      {s?.zakovat && <ZakovatStrip z={s.zakovat} onOpen={() => go({ at: "zakovat" })} />}
      {s?.rooms.map((r) => <OpenRoom key={r.id} r={r} mine={r.players.some((p) => p.id === s.me.id)} onOpen={() => go({ at: "room", id: r.id })} />)}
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
