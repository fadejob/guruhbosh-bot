import { describe, expect, it } from "vitest";
import { chooseMove } from "../src/modules/arcade/rules/checkers";
import { begin, localRules, replayTape, step, type LocalGame, type Tape } from "../src/modules/arcade/rules/local";
import { withBots, type RoomGame } from "../src/modules/arcade/rules/types";
import { free } from "../src/modules/arcade/rules/xo";
import { onlyNods } from "../src/modules/comedian/heed";

const store = <T,>(s: T): T => JSON.parse(JSON.stringify(s));
const ME = "11";
/** What a person might do now; null = wait for the clock. */
function mine(g: LocalGame): Record<string, unknown> | null {
  const s = g.state;
  const v = localRules(g.tape.type)!.view(s, ME) as any;
  switch (g.tape.type) {
    case "uno":
      return v.turn !== ME ? null : v.four ? { type: "take" } : v.drawn ? { type: "pass" } : { type: "draw" };
    case "trail":
      return s.seats[s.turn].id !== ME ? null : v.options ? { type: "pick", id: v.options[0].id } : { type: "roll" };
    case "mafia":
      return v.dead || v.phase === "end" ? null : v.phase === "day" && !v.iReady ? { type: "ready" } : v.targets.length && !v.picks[ME] ? { type: "pick", target: v.targets[0] } : null;
    case "xo":
      return s.rest || s.seats[(s.first + s.moves.length) % 2].id !== ME ? null : { type: "put", cell: free(s.mode, s.moves)[0] };
    case "checkers":
      return s.seats[s.side === 1 ? 0 : 1].id !== ME ? null : { type: "move", path: chooseMove(s.board.slice(), s.side, 0).path };
    default:
      return s.done.includes(ME) ? null : { type: "run", holds: [300, 350, 420], done: true };
  }
}
function play(type: RoomGame, seed: number, bots: number, option?: string): LocalGame {
  const rules = localRules(type)!;
  let g = begin({ type, seed, option, began: 1_000_000, seats: withBots([{ id: ME, name: "Ali" }], bots, rules.max).map((s) => (s.bot ? { ...s, level: 1 } : s)) });
  let now = 1_000_000;
  for (let n = 0; n < 2500 && !rules.winners(g.state); n++) {
    const a = mine(g);
    if (a) g = step(g, [(now += 7), ME, a]);
    else if (type === "checkers") g = step(g, [(now = Math.max(now, g.state.deadline)), "bot1", { type: "move", path: chooseMove(g.state.board.slice(), g.state.side, 0).path }]);
    else g = step(g, [(now = Math.max(now, g.state.deadline)), ""]);
  }
  return g;
}

describe("a game played on the phone alone", () => {
  const games: [RoomGame, number, string?][] = [["uno", 3], ["trail", 2, "ipak"], ["trail", 3, "oy"], ["mafia", 5], ["xo", 1, "cheksiz"], ["checkers", 1], ["duel", 2]];
  it.each(games)("%s: the server gets the same end from the steps", (type, bots, option) => {
    for (let seed = 1; seed <= 12; seed++) {
      const g = play(type, seed, bots, option);
      const winners = localRules(type)!.winners(g.state);
      if (!winners) continue; // these two may shuffle pieces for ever
      const again = replayTape(store(g.tape), ME);
      expect(localRules(type)!.winners(again.state)).toEqual(winners);
      expect(store(again.state)).toEqual(store(g.state));
    }
  });
  it("does not believe a tape that breaks the rules", () => {
    const tape = store(play("trail", 5, 2, "ipak").tape);
    const bad = (change: (t: Tape) => void) => {
      const t = store(tape);
      change(t);
      return () => replayTape(t, ME);
    };
    expect(bad(() => undefined)).not.toThrow();
    expect(bad((t) => (t.steps[0][0] = 0))).toThrow();
    expect(bad((t) => (t.steps[t.steps.findIndex((s) => !s[1])][1] = "bot1"))).toThrow(); // nobody moves for the computer
    expect(bad((t) => (t.seats[1].name = "Vali"))).toThrow(); // a made-up player
    expect(bad((t) => t.seats.push({ id: "12", name: "Vali" }))).toThrow();
    expect(() => replayTape(tape, "12")).toThrow();
    expect(() => replayTape({ ...tape, type: "escape" }, ME)).toThrow(); // its answers never reach a phone
  });
  it("a broken rule leaves the game as it was", () => {
    const g = begin({ type: "xo", seed: 3, began: 0, seats: withBots([{ id: ME, name: "Ali" }], 1, 2) });
    const before = store(g);
    expect(() => step(g, [5, ME, { type: "put", cell: 99 }])).toThrow();
    expect(store(g)).toEqual(before);
  });
});

describe("a reply to the bot that needs no answer", () => {
  it.each(["xaxaxa", "😂😂", "ok", "xo'p", "mayli", "zo'r", "[stiker 😂]", "ha", "hahaha zo'r"])("%s", (t) => expect(onlyNods(t)).toBe(true));
  it.each(["sen kimsan", "?", "ha, lekin sen yutqazgansan", "yana bitta latifa ayt", "nega unday deding"])("%s is read by the AI", (t) => expect(onlyNods(t)).toBe(false));

  it("does not keep the person waiting when the computer opens a game of trail", () => {
    for (let seed = 0; seed < 20; seed++) {
      const { state } = begin({ type: "trail", seed, began: 1000, seats: [{ id: "1", name: "Ali" }, { id: "bot1", name: "Zarda", bot: true, level: 1 }] });
      expect(state.deadline - 1000).toBe(state.turn === 1 ? 1800 : 20_000);
    }
  });

  it("takes a game without a choice whose option came as an empty text", () => {
    const seats = [{ id: "1", name: "Ali" }, { id: "bot1", name: "Zarda", bot: true, level: 1 }];
    for (const type of ["uno", "duel", "checkers"] as const) expect(() => replayTape({ type, seed: 5, option: "", began: 1000, seats, steps: [] }, "1")).not.toThrow();
    expect(() => replayTape({ type: "uno", seed: 5, option: "boshqa", began: 1000, seats, steps: [] }, "1")).toThrow();
  });
});
