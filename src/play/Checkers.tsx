import { useEffect, useMemo, useRef, useState } from "react";
import { advance, chooseMove, legalMoves, newPosition, outcome, type Board, type Move, type Position, type Side } from "@/modules/arcade/rules/checkers";
import { api } from "./api";
import type { TableProps } from "./Room";
import { haptic } from "./tg";
import { Back, Button, Timer, attempt, newRunId, toast } from "./ui";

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
    <div className="draughts">
      {Array.from({ length: 64 }, (_, k) => {
        const i = show(k);
        const dark = ((i >> 3) + (i & 7)) % 2 === 1;
        return <button key={k} tabIndex={dark ? 0 : -1} className={`${dark ? "dark" : ""} ${steps.has(i) ? "goal" : ""} ${last && (last.path[0] === i || last.path[last.path.length - 1] === i) ? "last" : ""}`} onClick={() => tap(i)} aria-label={`${i}`} />;
      })}
      {[...ids.current!.at].sort((a, b) => a[1] - b[1]).map(([i, id]) => {
        const moving = i === path[0];
        const k = show(moving && here !== undefined ? here : i);
        return <span key={id} className={`piece ${board[i] > 0 ? "white" : "black"} ${Math.abs(board[i]) === 2 ? "king" : ""} ${moving ? "held" : ""} ${!path.length && starts.has(i) && moves[0].captured.length ? "must" : ""}`} style={{ transform: `translate(${(k & 7) * 100}%, ${(k >> 3) * 100}%)` }}><i /></span>;
      })}
    </div>
  );
}

const count = (b: Board, side: Side) => b.filter((p) => Math.sign(p) === side).length;
function Player({ name, left, active, white }: { name: string; left: number; active: boolean; white: boolean }) {
  return <div className={`player ${active ? "on" : ""}`}><i className={white ? "white" : "black"} /><b>{name}</b><span>{left}</span></div>;
}

interface View {
  seats: { id: string; name: string }[];
  board: Board;
  side: Side;
  mySide: Side;
  last: Move | null;
  over: boolean;
  why: string;
  deadline: number;
  total: number;
}
export function CheckersRoom({ room, act, exit, watching }: TableProps) {
  const g = room.game as View;
  const [sent, setSent] = useState<{ from: Board; pos: Position; move: Move } | null>(null);
  const [sure, setSure] = useState(false);
  const ahead = sent && sent.from === g.board ? sent : null; // our move, shown before the server confirms it
  const board = ahead?.pos.board ?? g.board;
  const side = ahead?.pos.side ?? g.side;
  const myTurn = !watching && !g.over && side === g.mySide;
  const moves = useMemo(() => (myTurn ? legalMoves(board.slice(), side) : []), [myTurn, board, side]);
  const other = -g.mySide as Side;
  const nameOf = (s: Side) => g.seats[s === 1 ? 0 : 1].name;
  return (
    <main className="checkers-table">
      <Back onBack={exit} dark />
      <Player name={nameOf(other)} left={count(board, other)} active={side === other && !g.over} white={other === 1} />
      <BoardView board={board} moves={moves} last={ahead?.move ?? g.last} flip={g.mySide === -1} onMove={async (m) => {
        setSent({ from: g.board, pos: advance({ board: g.board, side: g.side, quiet: 0, seen: {} }, m), move: m });
        if (!(await attempt(act({ type: "move", path: m.path })))) setSent(null);
      }} />
      <Player name={watching ? nameOf(g.mySide) : "Siz"} left={count(board, g.mySide)} active={side === g.mySide && !g.over} white={g.mySide === 1} />
      <Timer deadline={g.over ? 0 : g.deadline} total={g.total} />
      {!watching && !g.over && <Button kind="ghost" onClick={() => (sure ? attempt(act({ type: "resign" })) : setSure(true))}>{sure ? "Rostdan taslimmisiz? Yana bosing" : "Taslim bo'lish"}</Button>}
      {g.over && g.why === "time" && <p className="hint">Vaqt tugadi</p>}
    </main>
  );
}

export function CheckersAi({ level, onExit }: { level: number; onExit: () => void }) {
  const fresh = () => ({ pos: newPosition(), last: null as Move | null, mySide: (Math.random() < 0.5 ? 1 : -1) as Side, run: newRunId() });
  const [g, setG] = useState(fresh);
  const log = useRef<number[][]>([]);
  const [gain, setGain] = useState<number | null>(null);
  const result = useMemo(() => outcome(g.pos), [g.pos]);
  const myTurn = result === null && g.pos.side === g.mySide;
  const moves = useMemo(() => (myTurn ? legalMoves(g.pos.board.slice(), g.pos.side) : []), [myTurn, g.pos]);
  const go = (m: Move) => {
    log.current.push(m.path);
    setG((x) => ({ ...x, pos: advance(x.pos, m), last: m }));
  };
  useEffect(() => {
    if (result !== null || g.pos.side === g.mySide) return;
    const id = setTimeout(() => {
      const m = chooseMove(g.pos.board.slice(), g.pos.side, level);
      haptic.hit(m.captured.length ? "medium" : "light");
      go(m);
    }, 380); // lets your own piece finish sliding first
    return () => clearTimeout(id);
  }, [g, result, level]);
  useEffect(() => {
    if (result === null) return;
    haptic.end(result === g.mySide ? "success" : "warning");
    api<{ points: number }>("solo", { game: "checkers_ai", run: g.run, data: { level, side: g.mySide, moves: log.current } }).then((r) => setGain(r.points), (e) => toast((e as Error).message));
  }, [result, g.mySide, g.run, level]);
  const other = -g.mySide as Side;
  return (
    <main className="checkers-table">
      <Back onBack={onExit} dark />
      <Player name={`Kompyuter, ${["oson", "o'rta", "qiyin"][level]}`} left={count(g.pos.board, other)} active={!myTurn && result === null} white={other === 1} />
      <BoardView board={g.pos.board} moves={moves} last={g.last} flip={g.mySide === -1} onMove={go} />
      <Player name="Siz" left={count(g.pos.board, g.mySide)} active={myTurn} white={g.mySide === 1} />
      {result !== null && (
        <div className="result">
          <h2>{result === 0 ? "Durang" : result === g.mySide ? "Yutdingiz!" : "Kompyuter yutdi"}</h2>
          {!!gain && <p className="gain">+{gain} ball</p>}
          <div className="row">
            <Button kind="soft" onClick={onExit}>Chiqish</Button>
            <Button onClick={() => { log.current = []; setGain(null); setG(fresh()); }}>Yana bir marta</Button>
          </div>
        </div>
      )}
    </main>
  );
}
