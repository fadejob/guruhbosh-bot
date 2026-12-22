import { BOT_NAME } from "@/modules/arcade/rules/types";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { MODES, chooseCell, free, lineOf, marks, result, type Mode, type XoState } from "@/modules/arcade/rules/xo";
import { api, me } from "./api";
import type { TableProps } from "./Room";
import { haptic } from "./tg";
import { Back, Button, Finale, Levels, Seconds, attempt, newRunId, toast, useTint } from "./ui";

export const FELT = "#17382d";
const PIC = ["/play/xo/x.webp", "/play/xo/o.webp"];
export const MODE: Record<Mode, { name: string; note: string; sample: number[] }> = {
  klassik: { name: "Klassik", note: "3 ta ketma-ket qo'ygan yutadi", sample: [0, 2, 4, 3, 8] },
  cheksiz: { name: "Cheksiz", note: "Har kimda 3 ta belgi, to'rtinchisi eskisini o'chiradi", sample: [4, 0, 6, 5] },
};

/** The board from straight above. In "cheksiz" the mark that goes next is faded. */
export function XoBoard({ mode, moves, can = false, onPut }: { mode: Mode; moves: number[]; can?: boolean; onPut?: (cell: number) => void }) {
  const both = marks(mode, moves);
  const next = moves.length % 2;
  const won = moves.length ? lineOf(both[1 - next]) : null;
  const old = mode === "cheksiz" && !won && both[next].length === 3 ? both[next][0] : -1;
  return (
    <span className="xo-board">
      <img src="/play/xo/board.webp" alt="" draggable={false} />
      <span>
        {Array.from({ length: 9 }, (_, c) => {
          const side = both[0].includes(c) ? 0 : both[1].includes(c) ? 1 : -1;
          const pic = side >= 0 && <img className={c === old ? "old" : ""} src={PIC[side]} alt="" draggable={false} />;
          const win = won?.includes(c) ? "won" : "";
          if (!onPut) return <span key={c} className={win}>{pic}</span>; // only a picture, it may sit inside a button
          return <button key={c} disabled={!can || side >= 0} className={win} onClick={() => onPut(c)} aria-label={`${c + 1}-katak${side < 0 ? "" : side ? ", O" : ", X"}`}>{pic}</button>;
        })}
      </span>
    </span>
  );
}

export function Modes({ value, onPick }: { value: string; onPick?: (m: Mode) => void }) {
  return (
    <div className="modes" role="radiogroup" aria-label="O'yin turi">
      {MODES.map((m) => (
        <button key={m} role="radio" disabled={!onPick} aria-checked={value === m} className={value === m ? "on" : ""} onClick={() => (haptic.tap(), onPick?.(m))}>
          <XoBoard mode={m} moves={MODE[m].sample} />
          <span><b>{MODE[m].name}</b><small>{MODE[m].note}</small></span>
        </button>
      ))}
    </div>
  );
}

export function XoMenu({ onExit, onFriend, onStart }: { onExit: () => void; onFriend: (mode: Mode) => Promise<void>; onStart: (mode: Mode, level: number) => void }) {
  const [mode, setMode] = useState<Mode>("klassik");
  const [level, setLevel] = useState(1);
  useTint(FELT);
  return (
    <main className="setup felt">
      <Back onBack={onExit} />
      <h1>X-O</h1>
      <Modes value={mode} onPick={setMode} />
      <Levels value={level} onChange={setLevel} notes={["xato qilib turadi", "ko'zi ochiq", "kechirmaydi"]} />
      <footer>
        <Button onClick={() => onStart(mode, level)}>{BOT_NAME}ga qarshi</Button>
        <Button kind="line" icon="friends" onClick={() => onFriend(mode)}>Do'st bilan o'ynash</Button>
      </footer>
    </main>
  );
}

const Side = ({ side, name, note, on }: { side: number; name: string; note: string; on: boolean }) => (
  <div className={`player ${on ? "on" : ""}`}><img src={PIC[side]} alt={side ? "O" : "X"} /><b>{name}</b><small>{note}</small></div>
);

function Table({ left, right, middle, board, call, onExit, children }: { left: ReactNode; right: ReactNode; middle: ReactNode; board: ReactNode; call: string; onExit: () => void; children?: ReactNode }) {
  return (
    <main className="xo-table felt">
      <Back onBack={onExit} />
      <div className="duo">{left}<div className="clock">{middle}</div>{right}</div>
      {board}
      <p className="call" role="status">{call}</p>
      {children}
    </main>
  );
}

type View = XoState;
export function XoRoom({ room, act, exit, watching }: TableProps) {
  const g = room.game as View;
  useTint(FELT);
  const key = `${g.round}:${g.moves.length}`;
  const [sent, setSent] = useState<{ key: string; cell: number } | null>(null);
  const [sure, setSure] = useState(false);
  const moves = sent?.key === key && !g.rest && !g.over ? [...g.moves, sent.cell] : g.moves; // our mark is shown before the server confirms it
  const mine = watching ? 0 : g.seats.findIndex((s) => s.id === me());
  const turn = (g.first + moves.length) % 2;
  const done = result(g.mode, moves);
  const myTurn = !watching && !g.over && done === null && turn === mine;
  const name = (i: number) => (g.seats[i].id === me() ? "Siz" : g.seats[i].name);
  const side = (i: number) => <Side side={i === g.first ? 0 : 1} name={name(i)} note={`${g.wins[i]} g'alaba`} on={!g.over && done === null && turn === i} />;
  const winner = done !== null && done >= 0 ? (g.first + done) % 2 : -1;
  const call = done !== null ? (winner < 0 ? "Durang, keyingi taxta" : winner === mine && !watching ? "Bu taxta sizniki" : `Bu taxtani ${g.seats[winner].name} oldi`) : g.over ? "" : myTurn ? (g.mode === "cheksiz" && moves.length >= 6 ? "Yursangiz, xira belgingiz o'chadi" : "Navbat sizda") : `${name(turn)} o'ylayapti`;
  return (
    <Table onExit={exit} left={side(mine)} right={side(1 - mine)} middle={<><b>{g.over || g.rest ? "" : <Seconds deadline={g.deadline} />}</b><small>{g.round}-taxta</small></>} call={call} board={
      <XoBoard mode={g.mode} moves={moves} can={myTurn} onPut={async (cell) => {
        haptic.hit("light");
        setSent({ key, cell });
        if (!(await attempt(act({ type: "put", cell })))) setSent(null);
      }} />
    }>
      {!watching && !g.over && <Button kind="line" icon="flag" onClick={() => (sure ? attempt(act({ type: "resign" })) : setSure(true))}>{sure ? "Rostdan taslimmisiz?" : "Taslim bo'lish"}</Button>}
    </Table>
  );
}

export function XoAi({ mode, level, onExit }: { mode: Mode; level: number; onExit: () => void }) {
  useTint(FELT);
  const [mine, setMine] = useState<number>(0); // 0 = X and the first move; changes every game
  const [moves, setMoves] = useState<number[]>([]);
  const [score, setScore] = useState([0, 0]);
  const [gain, setGain] = useState(0);
  const run = useRef("");
  const done = useMemo(() => result(mode, moves), [mode, moves]);
  const myTurn = done === null && moves.length % 2 === mine;
  useEffect(() => {
    if (done !== null || moves.length % 2 === mine) return;
    const id = setTimeout(() => {
      haptic.hit("light");
      setMoves([...moves, chooseCell(mode, moves, level)]);
    }, 380);
    return () => clearTimeout(id);
  }, [moves, mine, done, mode, level]);
  useEffect(() => {
    if (done === null) return;
    haptic.end(done === mine ? "success" : "warning");
    if (done >= 0) setScore(([a, b]) => (done === mine ? [a + 1, b] : [a, b + 1]));
    run.current = newRunId();
    api<{ points: number }>("solo", { game: "xo_ai", run: run.current, data: { mode, level, side: mine, moves } }).then((r) => setGain(r.points), (e) => toast((e as Error).message));
    // a finished game is sent once
  }, [done]);
  const again = () => {
    setGain(0);
    setMine(1 - mine);
    setMoves([]);
  };
  return (
    <Table onExit={onExit}
      left={<Side side={mine} name="Siz" note={`${score[0]} g'alaba`} on={myTurn} />}
      right={<Side side={1 - mine} name={BOT_NAME} note={`${score[1]} g'alaba`} on={done === null && !myTurn} />}
      middle={<small>{MODE[mode].name}</small>}
      call={done !== null ? "" : myTurn ? (mode === "cheksiz" && moves.length >= 6 ? "Yursangiz, xira belgingiz o'chadi" : "Navbat sizda") : `${BOT_NAME} o'ylayapti`}
      board={<XoBoard mode={mode} moves={moves} can={myTurn} onPut={(c) => {
        if (!free(mode, moves).includes(c)) return;
        haptic.hit("light");
        setMoves([...moves, c]);
      }} />}
    >
      {done !== null && <Finale kind="xo" title={done < 0 ? "Durang" : done === mine ? "Yutdingiz" : `${BOT_NAME} yutdi`} gain={gain} actions={<><Button kind="line" onClick={onExit}>Chiqish</Button><Button onClick={again}>Yana bir marta</Button></>} />}
    </Table>
  );
}
