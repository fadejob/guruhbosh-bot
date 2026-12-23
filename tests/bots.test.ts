/** Computer players in the two games that had none: a rival in Detektiv, teammates in Escape Room. */
import { describe, expect, it } from "vitest";
import { roomPoints } from "../src/modules/arcade/scores";
import { checkers } from "../src/modules/arcade/rules/checkers";
import { STORY, detective, scoreOf, type DetectiveState, type DetectiveView } from "../src/modules/arcade/rules/detective";
import { chores, escape, type EscapeState, type EscapeView } from "../src/modules/arcade/rules/escape";
import { duel } from "../src/modules/arcade/rules/jump";
import { mafia } from "../src/modules/arcade/rules/mafia";
import { trail } from "../src/modules/arcade/rules/trail";
import { type Seat, withBots } from "../src/modules/arcade/rules/types";
import { uno } from "../src/modules/arcade/rules/uno";
import { xo } from "../src/modules/arcade/rules/xo";
import { CASE_IDS } from "../src/modules/arcade/cases/covers";

const T0 = 1_000_000;
const table = (bots: number): Seat[] => withBots([{ id: "1", name: "Ali" }], bots, 5);

it("every room game can be filled with computer players", () => {
  for (const g of [uno, mafia, checkers, duel, trail, xo, detective, escape]) expect(g.bots).toBe(true);
});

describe("Detektiv against computer players", () => {
  const start = (level?: number, id: string = CASE_IDS[0]) => detective.start(table(2).map((s) => (s.bot ? { ...s, level } : s)), T0, id);
  const view = (s: DetectiveState) => detective.view(s, "1") as DetectiveView;

  it.each(CASE_IDS)("they investigate %s step by step while the clock stays the same", (id) => {
    const s = JSON.parse(JSON.stringify(start(1, id))) as DetectiveState;
    const end = T0 + STORY[s.case].minutes * 60_000;
    const found: number[] = [];
    for (let i = 0; i < 60 && !view(s).over; i++) {
      expect(view(s).deadline).toBe(end);
      const now = s.deadline;
      detective.tick(s, now);
      if (!view(s).over) expect(s.deadline).toBeGreaterThan(now); // never stands still
      found.push(view(s).players[1].found);
    }
    expect(found).toEqual([...found].sort((a, b) => a - b));
    expect(found.at(-1)).toBe(STORY[s.case].evidence.length);
    expect(view(s).players.map((p) => p.done)).toEqual([false, true, true]);
    expect(s.timeUp).toBe(true);
    expect(s.deadline).toBe(end);
  });

  it("nobody waits for them: the game ends with the last person's answer", () => {
    const s = start();
    const c = STORY[s.case];
    s.progress["1"] = { ...s.plans!.bot1, answers: Object.fromEntries(c.verdict.map((q) => [q.id, q.right])), proof: c.proof.right[0], links: c.links.slice(0, c.linksCounted).map((l) => l.id), misses: 0, doneAt: T0 + 5000 };
    expect(detective.winners(s)).toContain("1");
    expect(view(s).result!.ranking.every((r) => r.submitted)).toBe(true);
    expect(scoreOf(s, "1").total).toBe(100);
  });

  it("their plan never reaches a phone, and a harder one is better", () => {
    expect(JSON.stringify(view(start()))).not.toMatch(/plans|"answers":\{/);
    const mean = (level: number) => Array.from({ length: 300 }, () => scoreOf(Object.assign(start(level), { timeUp: true }), "bot1").total).reduce((a, b) => a + b) / 300;
    const [easy, usual, hard] = [0, 1, 2].map(mean);
    expect(easy).toBeLessThan(usual);
    expect(usual).toBeLessThan(hard);
    expect(usual).toBeGreaterThan(40);
    expect(usual).toBeLessThan(70);
  });
});

describe("Escape Room with computer teammates", () => {
  const start = (bots = 1) => escape.start(table(bots), T0) as EscapeState;
  const act = (s: EscapeState, a: Record<string, unknown>) => escape.act(s, "1", a, s.deadline - 1);
  const wait = (s: EscapeState, turns: number) => { for (let i = 0; i < turns; i++) escape.tick(s, s.deadline); };

  it("they search and make a start, but leave every puzzle to the person", () => {
    const s = start();
    wait(s, 20);
    expect(s.taken).toEqual(expect.arrayContaining(["lens", "map_a", "map_b", "map_c"]));
    expect(s.pieces.filter((p) => p.set)).toHaveLength(1);
    expect(s.flags).not.toContain("map");
    expect(chores(s)).toEqual([]);

    for (const [id, x] of [["map_b", 1085], ["map_c", 1675]]) act(s, { type: "piece", id, x, y: 690, r: 0, end: true });
    expect(s.flags).toContain("map");
    s.rings = [1, 0, 0];
    wait(s, 6);
    expect(s.flags).not.toContain("orrery");
    [0, 7, 6].forEach((n, i) => act(s, { type: "ring", i, n, end: true }));
    wait(s, 12);
    expect(s.items).toEqual(expect.arrayContaining(["key", "blueprint", "cables"]));
    expect(s.cables.filter((c) => c.x >= 0)).toHaveLength(2);
    expect(s.flags).not.toContain("power");
    for (const [id, x, y, r] of [[2, 2, 1, 90], [3, 3, 2, 180], [4, 3, 3, 90]]) act(s, { type: "cable", id, x, y, r });
    act(s, { type: "power" }); // their two cables fit the net
    expect(s.flags).toContain("power");
    expect(s.fails).toBe(0);
  });

  it("they hold back while the person is making progress", () => {
    const s = start();
    wait(s, 1);
    act(s, { type: "move", id: "folder" });
    const before = s.taken.length;
    wait(s, 1);
    expect(s.taken.length).toBe(before);
    wait(s, 1);
    expect(s.taken.length + s.flags.length).toBeGreaterThan(before + 1);
  });

  it("the time still runs out, and one person may end the recovery", () => {
    const s = start(4);
    const end = (escape.view(s, "1") as EscapeView).deadline;
    expect(end).toBe(T0 + 22 * 60_000);
    for (let i = 0; i < 400 && !s.recovery; i++) escape.tick(s, s.deadline);
    expect(s.recovery).toBe(true);
    expect((escape.view(s, "1") as EscapeView).deadline).toBeGreaterThan(end);
    act(s, { type: "vote", on: true });
    expect(escape.winners(s)).toEqual([]);
  });

  it("a lost game alone is worth nothing, a won one the usual solo points", () => {
    expect([roomPoints("escape", false, true, 2, 1), roomPoints("detective", false, true, 2, 1), roomPoints("escape", true, false, 2, 1)]).toEqual([0, 0, 15]);
  });
});
