import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { begin, localRules, replayTape, step, type LocalGame, type Step } from "@/modules/arcade/rules/local";
import { RuleError, withBots, type RoomGame, type Seat } from "@/modules/arcade/rules/types";
import { ApiError, api, clockSkew, gid, me, myName, ownClock, useRoom, type RoomView } from "./api";
import { deliver, flush } from "./outbox";
import { keepGame, savedGame, type Fresh } from "./saved";
import { makeThinker } from "./thinker";
import { newRunId } from "./ui";

/** `local`: this game runs on the phone alone and needs no connection. */
export type { Fresh };
export type TableView = RoomView & { local?: boolean };

const now = () => Date.now() + clockSkew;
const others = (r: RoomView | null) => (r?.seats ?? []).filter((s) => !s.bot && s.id !== me());
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * One table, wherever it is played. With another person at it everything goes through the server as before; as long as only
 * computer players sit there, the phone runs the same rules itself, so every move is instant and the connection may go.
 */
export function useTable(first: string | null, asked: Fresh | null, onGone: (message: string) => void) {
  const [id, setId] = useState(first);
  const run = useRef("");
  const skew = useRef<number | null>(null);
  const [game, setGame] = useState<LocalGame | null>(() => {
    const s = savedGame();
    if (!s || (first ? s.room !== first : !asked?.resume)) return null;
    try {
      const g = replayTape(s.tape, me());
      run.current = s.run;
      skew.current = s.clock - Date.now();
      ownClock(skew.current);
      return g;
    } catch {
      keepGame(null); // from an older version of the rules
      return null;
    }
  });
  const cur = useRef(game);
  const [fresh] = useState<Fresh | null>(() => asked ?? (game ? { type: game.tape.type, option: game.tape.option } : null));
  const [points, setPoints] = useState<number | null>(null);
  const [draft, setDraft] = useState<{ bots?: number; option?: string }>({});
  const [, redraw] = useState(0);
  const room = useRef(id);
  room.current = id;

  const { room: srv, act: ask, offline, take } = useRoom(id, (message) => (cur.current ? setId(null) : onGone(message)));
  const type = (game?.tape.type ?? srv?.type ?? fresh?.type) as RoomGame | undefined;
  const rules = type && localRules(type);
  const over = !!game && !!rules?.winners(game.state);

  // ---- telling the server about a new table ----
  const gone = useRef(onGone);
  gone.current = onGone;
  useEffect(() => {
    // only once: a table that is gone was closed for a reason, for example by the same person on another phone
    if (first || !fresh) return;
    let live = true;
    void (async () => {
      for (let n = 0; live; n++) {
        try {
          const r = await api<RoomView>("create", { type: fresh.type, option: fresh.option, rival: fresh.rival });
          if (live) setId(r.id);
          else void api("leave", { room: r.id }).catch(() => undefined);
          return;
        } catch (e) {
          if (e instanceof ApiError && e.refused) return void (live && !cur.current && gone.current(e.message));
          await wait(Math.min(15_000, 1000 * 2 ** n));
        }
      }
    })();
    return () => void (live = false);
  }, [first, fresh]);

  // ---- the lobby while nobody else is here ----
  const base = useMemo<RoomView | null>(() => {
    if (srv) return srv;
    if (!fresh || !rules) return null;
    const seats = withBots([{ id: me(), name: myName() }], fresh.rival ? 1 : 0, rules.max).map((s) => ({ id: s.id, name: s.name, bot: !!s.bot, level: s.level }));
    return { id: "", type: fresh.type, status: "waiting", version: 0, host: me(), seats, min: rules.min, max: rules.max, bots: rules.bots, option: fresh.option ?? rules.options?.[0] ?? null, game: null, winners: null, award: null, ready: null, code: "", channel: null, duo: null, now: 0 };
  }, [srv, fresh, rules]);
  const alone = !!rules && !!base && base.host === me() && base.status !== "playing" && !others(base).length;
  const seated = useCallback((r: RoomView, bots?: number): Seat[] => (r.bots ? withBots(r.seats, bots ?? r.seats.filter((s) => s.bot).length, r.max) : r.seats), []);

  /** What was tapped before anybody came: the server hears it once the tapping stops. */
  const known = !!srv;
  useEffect(() => {
    if (!known || !alone || cur.current || (draft.bots === undefined && !draft.option)) return;
    const t = setTimeout(() => void ask({ type: draft.bots === undefined ? "setup" : "bots", ...draft }).catch(() => undefined), 500);
    return () => clearTimeout(t);
  }, [draft, known, alone, ask]);

  // ---- the game on the phone ----
  const put = useCallback((g: LocalGame) => {
    cur.current = g;
    setGame(g);
    if (!localRules(g.tape.type)!.winners(g.state)) {
      if (g.tape.type !== "duel") keepGame({ uid: me(), gid: gid(), room: room.current, run: run.current, tape: g.tape, clock: now() }); // a race against the clock cannot be put aside
      return;
    }
    keepGame(null);
    const mine = run.current;
    void deliver<{ points: number; room: RoomView | null }>("played", mine, { room: room.current ?? "", tape: g.tape }).then(
      (r) => {
        if (run.current !== mine) return;
        setPoints(r.points);
        take(r.room);
      },
      () => undefined,
    );
  }, [take]);
  /** Steps never go back in time, also when the phone's clock is corrected. */
  const add = useCallback((who: string, action?: Record<string, unknown>, least = 0) => {
    const g = cur.current!;
    const s: Step = [Math.max(now(), least, g.tape.steps.at(-1)?.[0] ?? g.tape.began), who];
    if (action) s[2] = action;
    put(step(g, s));
  }, [put]);

  const thinker = useRef<ReturnType<typeof makeThinker> | null>(null);
  useEffect(() => {
    if (skew.current !== null) ownClock(skew.current);
    return () => {
      ownClock(null);
      thinker.current?.stop();
      thinker.current = null;
    };
  }, []);

  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    if (!game || over || hidden) return;
    const g = game;
    let live = true;
    const due = g.state.deadline as number;
    let timer = 0;
    const at = () => new Promise<void>((r) => (timer = window.setTimeout(r, Math.max(0, due - now()))));
    const bot = g.tape.type === "checkers" ? (g.state.seats as Seat[])[g.state.side === 1 ? 0 : 1] : null;
    if (bot?.bot) {
      thinker.current ??= makeThinker();
      const thought = new Promise<number[]>((r) => thinker.current!.think(g.state.board, g.state.side, bot.level ?? 1, (m) => r(m.path)));
      void Promise.all([thought, at()]).then(([path]) => live && add(bot.id, { type: "move", path }));
    } else if (due) void at().then(() => live && add("", undefined, due));
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [game, over, hidden, add]);

  /** Nobody waits for you at such a table, so its clock stands still while the app is not on screen. */
  const running = !!game && !over && game.tape.type !== "duel";
  useEffect(() => {
    if (!running) return;
    let from = 0;
    const seen = () => {
      if (document.hidden) {
        from = now();
        const g = cur.current!;
        keepGame({ uid: me(), gid: gid(), room: room.current, run: run.current, tape: g.tape, clock: from });
        setHidden(true);
      } else if (from) {
        ownClock((skew.current = from - Date.now()));
        from = 0;
        setHidden(false);
        redraw((n) => n + 1);
      }
    };
    document.addEventListener("visibilitychange", seen);
    return () => {
      document.removeEventListener("visibilitychange", seen);
      setHidden(false);
    };
  }, [running]);

  const act = useCallback(async (action: object) => {
    const a = action as { type?: string; bots?: number; option?: string };
    if (cur.current && !over) return add(me(), a as Record<string, unknown>);
    if (!alone) {
      if (a.type === "start") {
        cur.current = null;
        setGame(null);
        skew.current = null;
        ownClock(null);
      }
      return ask(action);
    }
    if (a.type === "bots" || a.type === "setup") return setDraft((d) => ({ bots: a.bots ?? d.bots, option: a.option ?? d.option }));
    if (a.type !== "start") return ask(action);
    const seats = base!.bots ? seated(base!, Math.max(rules!.min - 1, a.bots ?? draft.bots ?? base!.seats.filter((s) => s.bot).length)) : base!.seats;
    if (seats.length < rules!.min) throw new RuleError("Yana o'yinchi kerak");
    const option = a.option || draft.option || base!.option || undefined; // a table without a choice has ""
    setDraft({ bots: seats.length - 1, option });
    skew.current = 0;
    ownClock(0);
    run.current = newRunId();
    setPoints(null);
    put(begin({ type: type!, seed: (Math.random() * 2 ** 32) | 0, option, began: Date.now(), seats: seats.map((s) => (s.bot ? { id: s.id, name: s.name, bot: true, level: s.level } : { id: s.id, name: s.name })) }));
  }, [over, alone, add, ask, base, draft, rules, seated, put, type]);

  const view = useMemo<TableView | null>(() => {
    if (game && rules)
      return {
        ...base!,
        type: game.tape.type,
        local: true,
        status: over ? "finished" : "playing",
        host: me(),
        min: rules.min,
        max: base?.max ?? rules.max,
        bots: base?.bots ?? rules.bots,
        seats: game.tape.seats.map((s) => ({ id: s.id, name: s.name, bot: !!s.bot, level: s.level })),
        option: game.tape.option ?? null,
        game: rules.view(game.state, me()),
        winners: rules.winners(game.state),
        award: points === null ? null : { [me()]: points },
        ready: null,
      };
    if (!base || !alone || base.game) return base;
    return { ...base, seats: seated(base, draft.bots).map((s) => ({ id: s.id, name: s.name, bot: !!s.bot, level: s.level })), option: draft.option ?? base.option };
  }, [game, rules, over, points, base, alone, draft, seated]);

  /** Somebody sat down at the server's table while the game on the phone was going on. */
  const guest = game ? (others(srv)[0] ?? null) : null;
  const toGuest = useCallback(() => {
    keepGame(null);
    cur.current = null;
    setGame(null);
    skew.current = null;
    ownClock(null);
  }, []);
  /** Leave the table; a game that can be continued stays open. */
  const leave = useCallback(() => {
    if (cur.current && !over && cur.current.tape.type !== "duel") return;
    if (!cur.current && srv && (srv.status === "playing" || !srv.seats.some((s) => s.id === me()))) return;
    const at = room.current;
    if (at) void flush().finally(() => api("leave", { room: at }).catch(() => undefined)); // the result first, it belongs to this table
  }, [over, srv]);

  return { room: view, act, offline: game ? false : offline, guest, toGuest, leave };
}
