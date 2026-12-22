/** The computer thinks here, so the board never stops moving under the finger. */
import { chooseMove, type Board, type Side } from "@/modules/arcade/rules/checkers";

const scope = self as unknown as { onmessage: ((e: MessageEvent<{ id: number; board: Board; side: Side; level: number }>) => void) | null; postMessage(m: unknown): void };
scope.onmessage = ({ data }) => scope.postMessage({ id: data.id, move: chooseMove(data.board, data.side, data.level) });
