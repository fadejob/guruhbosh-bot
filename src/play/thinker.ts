import { chooseMove, type Board, type Move, type Side } from "@/modules/arcade/rules/checkers";

/** The computer's draughts. It thinks on another thread; a browser without workers thinks here instead. */
export function makeThinker() {
  const waiting = new Map<number, { side: Side; board: Board; level: number; done: (m: Move) => void }>();
  let worker: Worker | null = null;
  let next = 0;
  const here = () => {
    worker = null;
    for (const [id, j] of waiting) {
      waiting.delete(id);
      j.done(chooseMove(j.board.slice(), j.side, j.level));
    }
  };
  try {
    worker = new Worker(new URL("./checkers.worker.ts", import.meta.url));
    worker.onmessage = (e: MessageEvent<{ id: number; move: Move }>) => {
      waiting.get(e.data.id)?.done(e.data.move);
      waiting.delete(e.data.id);
    };
    worker.onerror = here;
  } catch {
    worker = null;
  }
  return {
    think(board: Board, side: Side, level: number, done: (m: Move) => void) {
      const id = ++next;
      if (!worker) return void setTimeout(() => done(chooseMove(board.slice(), side, level)), 0);
      waiting.set(id, { board, side, level, done });
      worker.postMessage({ id, board, side, level });
    },
    stop() {
      waiting.clear();
      worker?.terminate();
      worker = null;
    },
  };
}
