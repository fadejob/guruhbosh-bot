"use client";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";
import { api, me, signIn, type BoardRow, type HomeData, type RoomView, type Session } from "./api";
import { Art } from "./Art";
import { applyTheme, haptic, tgApp } from "./tg";
import { Avatar, Button, Sheet, Toaster, attempt, toast } from "./ui";

const loadRoom = () => import("./Room");
const loadJump = () => import("./Jump");
const loadPong = () => import("./Pong");
const loadCheckers = () => import("./Checkers");
const Room = dynamic(() => loadRoom().then((m) => m.Room), { ssr: false });
const Jump = dynamic(() => loadJump().then((m) => m.JumpSolo), { ssr: false });
const Pong = dynamic(() => loadPong().then((m) => m.Pong), { ssr: false });
const CheckersAi = dynamic(() => loadCheckers().then((m) => m.CheckersAi), { ssr: false });

type Screen = { at: "home" } | { at: "board" } | { at: "room"; id: string } | { at: "jump" } | { at: "pong" } | { at: "checkers"; level: number };
export const NAMES: Record<string, string> = { uno: "UNO", mafia: "Mafiya", checkers: "Shashka", duel: "Sakrash dueli", jump: "Sakrash", pong: "Ping-pong" };

export function App() {
  const [screen, setScreen] = useState<Screen>({ at: "home" });
  const [s, setS] = useState<Session | null>(null);
  const [problem, setProblem] = useState("");

  const enter = useCallback(async (group?: string) => {
    setProblem("");
    try {
      const got = await signIn(group);
      setS(got);
      if (got.room) setScreen({ at: "room", id: got.room });
    } catch (e) {
      setProblem((e as Error).message);
    }
  }, []);

  useEffect(() => {
    applyTheme();
    void enter();
    let tries = 0;
    const hello = () => {
      const app = tgApp();
      if (!app) return void (++tries < 40 && setTimeout(hello, 100));
      app.ready();
      app.expand();
      app.disableVerticalSwipes?.();
      const bg = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
      app.setHeaderColor?.(bg);
      app.setBackgroundColor?.(bg);
    };
    hello();
    // fetch the games while the person looks at the menu
    const id = setTimeout(() => void Promise.all([loadRoom(), loadJump(), loadPong(), loadCheckers()]), 600);
    return () => clearTimeout(id);
  }, [enter]);

  const goHome = useCallback(() => setScreen({ at: "home" }), []);
  const refresh = useCallback(async () => {
    const h = await api<HomeData>("home").catch(() => null);
    if (h) setS((old) => (old ? { ...old, ...h } : old));
  }, []);

  // keep the list of open tables fresh while it is on screen
  useEffect(() => {
    if (screen.at !== "home" || !s?.token) return;
    void refresh();
    const id = setInterval(() => document.hidden || void refresh(), 5000);
    return () => clearInterval(id);
  }, [screen.at, s?.token, refresh]);

  const open = async (type: string) => {
    await attempt(api<RoomView>("create", { type }).then((r) => setScreen({ at: "room", id: r.id })));
  };

  return (
    <div className="app">
      {screen.at === "room" && <Room id={screen.id} onExit={goHome} />}
      {screen.at === "jump" && <Jump onExit={goHome} onDuel={() => open("duel")} best={s?.stats.best.jump ?? 0} />}
      {screen.at === "pong" && <Pong onExit={goHome} best={s?.stats.best.pong ?? 0} />}
      {screen.at === "checkers" && <CheckersAi level={screen.level} onExit={goHome} />}
      {(screen.at === "home" || screen.at === "board") && (
        <>
          {screen.at === "home" ? <Home s={s} problem={problem} onGroup={enter} go={setScreen} open={open} /> : <Board s={s} />}
          <nav className="tabs">
            {(["home", "board"] as const).map((t) => (
              <button key={t} className={screen.at === t ? "on" : ""} onClick={() => (haptic.tap(), setScreen({ at: t }))}>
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

function Home({ s, problem, onGroup, go, open }: { s: Session | null; problem: string; onGroup: (g: string) => void; go: (x: Screen) => void; open: (type: string) => Promise<void> }) {
  const [pick, setPick] = useState(false);
  const best = s?.stats.best ?? {};
  const tiles: { id: string; sub: string; run: () => unknown }[] = [
    { id: "uno", sub: "2-8 kishi", run: () => open("uno") },
    { id: "mafia", sub: "5-12 kishi", run: () => open("mafia") },
    { id: "checkers", sub: "Do'st yoki kompyuter", run: () => setPick(true) },
    { id: "jump", sub: best.jump ? `Rekord ${best.jump}` : "Bosib tur, qo'yib yubor", run: () => go({ at: "jump" }) },
    { id: "pong", sub: best.pong ? `Rekord ${best.pong} zarba` : "Kompyuterga qarshi", run: () => go({ at: "pong" }) },
  ];
  const locked = !!problem;
  return (
    <main className="home">
      <header>
        {s && s.groups.length > 1 ? (
          <select value={s.gid} onChange={(e) => onGroup(e.target.value)} aria-label="Guruh">
            {s.groups.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}
          </select>
        ) : (
          <h1>{s?.groups.find((g) => g.id === s.gid)?.title ?? "O'yinlar"}</h1>
        )}
        {s && <p>{s.stats.points ? <><b>{s.stats.points}</b> ball, {s.stats.rank}-o'rin</> : "Hali ball yo'q"}</p>}
      </header>
      {problem && (
        <div className="notice">
          <p>{problem}</p>
          <Button kind="soft" onClick={() => onGroup("")}>Qayta urinish</Button>
        </div>
      )}
      {!!s?.rooms.length && (
        <ul className="rooms">
          {s.rooms.map((r) => {
            const mine = r.players.includes(s.me.id);
            const text = mine ? "Qaytish" : r.status === "playing" ? "Ko'rish" : "Qo'shilish";
            return (
              <li key={r.id}>
                <button onClick={() => (haptic.tap(), go({ at: "room", id: r.id }))}>
                  <i className={`dot ${r.type}`} />
                  <span><b>{NAMES[r.type]}</b> {r.host}, {r.players.length} kishi</span>
                  <em>{text}</em>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="tiles">
        {tiles.map((t) => (
          <Tile key={t.id} id={t.id} sub={t.sub} run={locked && (t.id === "uno" || t.id === "mafia") ? () => toast(problem) : t.run} />
        ))}
      </div>
      {pick && (
        <Sheet title="Shashka" onClose={() => setPick(false)}>
          <Button onClick={() => open("checkers")}>Do'st bilan</Button>
          <p className="hint">Kompyuterga qarshi</p>
          <div className="row">
            {["Oson", "O'rta", "Qiyin"].map((l, i) => <Button key={l} kind="soft" onClick={() => go({ at: "checkers", level: i })}>{l}</Button>)}
          </div>
        </Sheet>
      )}
    </main>
  );
}

function Tile({ id, sub, run }: { id: string; sub: string; run: () => unknown }) {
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
      <b>{NAMES[id]}</b>
      <span>{sub}</span>
      <Art id={id} />
    </button>
  );
}

const BOARDS = ["all", "uno", "mafia", "checkers", "jump", "pong"];
const cache = new Map<string, BoardRow[]>();

function Board({ s }: { s: Session | null }) {
  const [game, setGame] = useState("all");
  const [period, setPeriod] = useState("all");
  const key = `${s?.gid}:${game}:${period}`;
  const [rows, setRows] = useState<BoardRow[] | null>(cache.get(key) ?? null);
  useEffect(() => {
    let live = true;
    setRows(cache.get(key) ?? null);
    api<{ rows: BoardRow[] }>("board", { game, period }).then(
      (r) => {
        cache.set(key, r.rows);
        if (live) setRows(r.rows);
      },
      (e) => live && (setRows([]), toast((e as Error).message)),
    );
    return () => void (live = false);
  }, [key, game, period]);
  const unit = game === "jump" ? "rekord" : game === "pong" ? "zarba" : "ball";
  return (
    <main className="board">
      <div className="seg">
        {[["all", "Jami"], ["day", "Bugun"]].map(([id, t]) => <button key={id} className={period === id ? "on" : ""} onClick={() => setPeriod(id)}>{t}</button>)}
      </div>
      <div className="chips">
        {BOARDS.map((g) => <button key={g} className={game === g ? "on" : ""} onClick={() => setGame(g)}>{g === "all" ? "Hammasi" : NAMES[g]}</button>)}
      </div>
      {rows && !rows.length && <p className="empty">Hali hech kim o'ynamagan. Birinchi bo'ling!</p>}
      <ol>
        {rows?.map((r, i) => (
          <li key={r.id} className={r.id === me() ? "me" : ""}>
            <span className="place">{i + 1}</span>
            <Avatar name={r.name} id={r.id} />
            <span className="who"><b>{r.name}</b><small>{r.games} o'yin{r.wins ? `, ${r.wins} g'alaba` : ""}</small></span>
            <span className="value"><b>{r.value}</b><small>{unit}</small></span>
          </li>
        ))}
      </ol>
    </main>
  );
}
