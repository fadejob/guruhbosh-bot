import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { advance, chooseMove, legalMoves, newPosition, outcome, type Board, type Move, type Position, type Side } from "@/modules/arcade/rules/checkers";
import { api, me, myName } from "./api";
import { BoardArt, Crest, Disc, Hourglass } from "./Art";
import type { TableProps } from "./Room";
import { haptic } from "./tg";
import { Back, Button, Finale, NIGHT, Plate, Seconds, attempt, newRunId, toast, useTint } from "./ui";

/** Board you tap: choose a piece, then each landing square. Pieces keep their identity, so moves slide. */
function BoardView({ board, moves, last, flip, onMove }: { board: Board; moves: Move[]; last: Move | null; flip: boolean; onMove: (m: Move) => void }) {
  const [path, setPath] = useState<number[]>([]);
  const ids = useRef<{ board: Board; at: Map<number, number>; next: number } | null>(null);
  useMemo(() => {
    const old = ids.current;
    if (old?.board === board) return;
    const at = new Map<number, number>();
    let next = old?.next ?? 1;
    board.forEach((p, i) => {
      if (!p) return;
      const from = last && last.path[last.path.length - 1] === i ? last.path[0] : i;
      at.set(i, old?.at.get(from) ?? next++);
    });
    ids.current = { board, at, next };
  }, [board, last]);
  useEffect(() => setPath([]), [board]);

  const fits = moves.filter((m) => path.every((x, i) => m.path[i] === x));
  const steps = new Set(path.length ? fits.map((m) => m.path[path.length]) : []);
  const starts = new Set(moves.map((m) => m.path[0]));
  const tap = (i: number) => {
    if (steps.has(i)) {
      const now = [...path, i];
      const left = moves.filter((m) => now.every((x, k) => m.path[k] === x));
      const done = left.find((m) => m.path.length === now.length);
      haptic.hit(done?.captured.length ? "medium" : "light");
      if (done) {
        setPath([]);
        onMove(done);
      } else setPath(now);
    } else if (starts.has(i)) {
      haptic.tap();
      setPath([i]);
    } else setPath([]);
  };
  const show = (i: number) => (flip ? 63 - i : i);
  const here = path[path.length - 1];
  return (
    <div className="stage"><div className="draughts"><div className="cells">
      {Array.from({ length: 64 }, (_, k) => {
        const i = show(k);
        const dark = ((i >> 3) + (i & 7)) % 2 === 1;
        return <button key={k} tabIndex={dark ? 0 : -1} className={`${dark ? "dark" : ""} ${steps.has(i) ? "goal" : ""} ${last && (last.path[0] === i || last.path[last.path.length - 1] === i) ? "last" : ""}`} onClick={() => tap(i)} aria-label={`${"abcdefgh"[i & 7]}${8 - (i >> 3)}`} />;
      })}
      {[...ids.current!.at].sort((a, b) => a[1] - b[1]).map(([i, id]) => {
        const moving = i === path[0];
        const k = show(moving && here !== undefined ? here : i);
        return (
          <span key={id} className={`piece ${moving ? "held" : ""} ${!path.length && starts.has(i) && moves[0].captured.length ? "must" : ""}`} style={{ transform: `translate(${(k & 7) * 100}%, ${(k >> 3) * 100}%)`, zIndex: moving ? 20 : (k >> 3) + 1 }}>
            <Disc side={board[i] > 0 ? "white" : "black"} king={Math.abs(board[i]) === 2} />
          </span>
        );
      })}
    </div></div></div>
  );
}

const count = (b: Board, side: Side) => b.filter((p) => Math.sign(p) === side).length;

/** Who sits here: a wreathed face, the name, and how many pieces they have taken. */
function Player({ id, name, title = name, taken, active, note, gold = false }: { id: string; name: string; title?: string; taken: number; active: boolean; note: string; gold?: boolean }) {
  return (
    <div className={`player ${active ? "on" : ""}`}>
      <Crest gold={gold}><Plate id={id} name={name} size={44} /></Crest>
      <b>{title}</b>
      <small>{taken > 0 ? `${taken} ta dona oldi` : note}</small>
    </div>
  );
}
const colour = (side: Side) => (side === 1 ? "Oq donalar" : "Qora donalar");

/** The strip under the board: whose move it is. */
const Call = ({ must, children }: { must: boolean; children: ReactNode }) => <p className={`call ${must ? "must" : ""}`} role="status">{must ? "Urish majburiy" : children}</p>;

interface View {
  seats: { id: string; name: string }[];
  board: Board;
  side: Side;
  mySide: Side;
  last: Move | null;
  over: boolean;
  deadline: number;
  total: number;
}
export function CheckersRoom({ room, act, exit, watching }: TableProps) {
  const g = room.game as View;
  useTint(NIGHT);
  const [sent, setSent] = useState<{ from: Board; pos: Position; move: Move } | null>(null);
  const [sure, setSure] = useState(false);
  const ahead = sent && sent.from === g.board ? sent : null; // our move, shown before the server confirms it
  const board = ahead?.pos.board ?? g.board;
  const side = ahead?.pos.side ?? g.side;
  const myTurn = !watching && !g.over && side === g.mySide;
  const moves = useMemo(() => (myTurn ? legalMoves(board.slice(), side) : []), [myTurn, board, side]);
  const other = -g.mySide as Side;
  const seat = (s: Side) => g.seats[s === 1 ? 0 : 1];
  const mine = seat(g.mySide);
  return (
    <main className="checkers-table wood">
      <Back onBack={exit} />
      <div className="duo">
        <Player gold id={mine.id} name={mine.name} title={watching ? mine.name : "Siz"} taken={12 - count(board, other)} active={side === g.mySide && !g.over} note={colour(g.mySide)} />
        <div className="clock"><Hourglass /><b>{g.over ? "" : <Seconds deadline={g.deadline} />}</b></div>
        <Player id={seat(other).id} name={seat(other).name} taken={12 - count(board, g.mySide)} active={side === other && !g.over} note={colour(other)} />
      </div>
      <BoardView board={board} moves={moves} last={ahead?.move ?? g.last} flip={g.mySide === -1} onMove={async (m) => {
        setSent({ from: g.board, pos: advance({ board: g.board, side: g.side, quiet: 0, seen: {} }, m), move: m });
        if (!(await attempt(act({ type: "move", path: m.path })))) setSent(null);
      }} />
      <Call must={!!moves[0]?.captured.length}>{g.over ? "" : myTurn ? "Navbat sizda" : watching ? `${seat(side).name} yuradi` : "Raqib o'ylayapti"}</Call>
      {!watching && !g.over && <Button kind="line" icon="flag" onClick={() => (sure ? attempt(act({ type: "resign" })) : setSure(true))}>{sure ? "Rostdan taslimmisiz?" : "Taslim bo'lish"}</Button>}
    </main>
  );
}

/** Thinking runs on another thread; a browser without workers thinks here instead. */
function useThinker() {
  const worker = useRef<Worker | null>(null);
  const jobs = useRef(new Map<number, { side: Side; board: Board; level: number; done: (m: Move) => void }>());
  const next = useRef(0);
  useEffect(() => {
    const waiting = jobs.current;
    const here = () => {
      worker.current = null;
      for (const [id, j] of waiting) {
        waiting.delete(id);
        j.done(chooseMove(j.board.slice(), j.side, j.level));
      }
    };
    try {
      const w = new Worker(new URL("./checkers.worker.ts", import.meta.url));
      w.onmessage = (e: MessageEvent<{ id: number; move: Move }>) => {
        waiting.get(e.data.id)?.done(e.data.move);
        waiting.delete(e.data.id);
      };
      w.onerror = here;
      worker.current = w;
    } catch {
      worker.current = null;
    }
    return () => {
      waiting.clear();
      worker.current?.terminate();
      worker.current = null;
    };
  }, []);
  return useRef((board: Board, side: Side, level: number, done: (m: Move) => void) => {
    const id = ++next.current;
    if (!worker.current) return void setTimeout(() => done(chooseMove(board.slice(), side, level)), 0);
    jobs.current.set(id, { board, side, level, done });
    worker.current.postMessage({ id, board, side, level });
  }).current;
}

export function CheckersAi({ level, onExit }: { level: number; onExit: () => void }) {
  const fresh = () => ({ pos: newPosition(), last: null as Move | null, mySide: (Math.random() < 0.5 ? 1 : -1) as Side, run: newRunId() });
  useTint(NIGHT);
  const [g, setG] = useState(fresh);
  const log = useRef<number[][]>([]);
  const [gain, setGain] = useState<number | null>(null);
  const think = useThinker();
  const result = useMemo(() => outcome(g.pos), [g.pos]);
  const myTurn = result === null && g.pos.side === g.mySide;
  const moves = useMemo(() => (myTurn ? legalMoves(g.pos.board.slice(), g.pos.side) : []), [myTurn, g.pos]);
  const go = (m: Move) => {
    log.current.push(m.path);
    setG((x) => ({ ...x, pos: advance(x.pos, m), last: m }));
  };
  useEffect(() => {
    if (result !== null || g.pos.side === g.mySide) return;
    let live = true;
    const began = Date.now();
    let timer = 0;
    think(g.pos.board, g.pos.side, level, (m) => {
      if (!live) return;
      timer = window.setTimeout(() => {
        haptic.hit(m.captured.length ? "medium" : "light");
        go(m);
      }, Math.max(0, 300 - (Date.now() - began))); // lets your own piece finish sliding first
    });
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [g, result, level, think]);
  useEffect(() => {
    if (result === null) return;
    haptic.end(result === g.mySide ? "success" : "warning");
    api<{ points: number }>("solo", { game: "checkers_ai", run: g.run, data: { level, side: g.mySide, moves: log.current } }).then((r) => setGain(r.points), (e) => toast((e as Error).message));
  }, [result, g.mySide, g.run, level]);
  const other = -g.mySide as Side;
  const left = (s: Side) => count(g.pos.board, s);
  return (
    <main className="checkers-table wood">
      <Back onBack={onExit} />
      <div className="duo">
        <Player gold id={me()} name={myName()} title="Siz" taken={12 - left(other)} active={myTurn} note={colour(g.mySide)} />
        <div className="clock"><Hourglass /><small>{(log.current.length >> 1) + 1}-yurish</small></div>
        <Player id="bot" name="Kompyuter" taken={12 - left(g.mySide)} active={!myTurn && result === null} note={`${["Oson", "O'rta", "Qiyin"][level]} daraja`} />
      </div>
      <BoardView board={g.pos.board} moves={moves} last={g.last} flip={g.mySide === -1} onMove={go} />
      <Call must={!!moves[0]?.captured.length}>{result !== null ? "" : myTurn ? "Navbat sizda" : "Kompyuter o'ylayapti"}</Call>
      {result !== null && (
        <Finale kind="wood" art={<BoardArt />} title={result === 0 ? "Durang" : result === g.mySide ? "Yutdingiz" : "Kompyuter yutdi"} note={`Sizda ${left(g.mySide)} ta, kompyuterda ${left(other)} ta dona qoldi.`} gain={gain ?? 0} actions={
          <>
            <Button kind="line" onClick={onExit}>Chiqish</Button>
            <Button onClick={() => { log.current = []; setGain(null); setG(fresh()); }}>{result === other ? "Qasos olaman" : "Yana bir marta"}</Button>
          </>
        } />
      )}
    </main>
  );
}
