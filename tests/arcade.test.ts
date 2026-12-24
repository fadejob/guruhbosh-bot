import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyInitData, readToken, signToken } from "../src/modules/arcade/auth";
import { levelFor } from "../src/modules/arcade/rules/level";
import { judgeSolo, roomPoints } from "../src/modules/arcade/scores";
import { advance, applyMove, checkers, chooseMove, initialBoard, legalMoves, newPosition, outcome, type Board, type Side } from "../src/modules/arcade/rules/checkers";
import { CENTER, Course, MAX_HOLD, Run, SPEED, botRun, duel, replay } from "../src/modules/arcade/rules/jump";
import { NET, TOUCH, ballAt, flightTime, isOver, legHeight, meets, serveLegs, strikePower, strokeLegs, youServe } from "../src/modules/arcade/rules/pong";
import { MAPS, type MapId } from "../src/modules/arcade/rules/maps";
import { GOAL, MAP_IDS, throwDie, trail, type TrailState } from "../src/modules/arcade/rules/trail";
import { chooseCell, free, marks, result, xo } from "../src/modules/arcade/rules/xo";
import { withBots } from "../src/modules/arcade/rules/types";
import { mafia, mafiaCount, type MafiaState } from "../src/modules/arcade/rules/mafia";
import type { Seat } from "../src/modules/arcade/rules/types";
import { canPlay, cardPoints, fullDeck, uno, type UnoState } from "../src/modules/arcade/rules/uno";

const seats = (people: number, bots = 0): Seat[] => [...Array.from({ length: people }, (_, i) => ({ id: `${i + 1}`, name: `P${i + 1}` })), ...Array.from({ length: bots }, (_, i) => ({ id: `bot${i + 1}`, name: `B${i + 1}`, bot: true }))];
/** Every write goes through JSON in the database, so the rules must survive it. */
const store = <T,>(s: T): T => JSON.parse(JSON.stringify(s));

describe("uno", () => {
  const setup = (over: Partial<UnoState>): UnoState => ({ ...uno.start(seats(3), 0), turn: 0, dir: 1, color: "r", pile: ["r5"], hands: { 1: ["r1", "b2", "b3"], 2: ["g1", "g2", "g3"], 3: ["y1", "y2", "y3"] }, ...over });
  it("deck and card values", () => {
    const d = fullDeck();
    expect(d.length).toBe(108);
    expect(d.filter((c) => c === "r0").length).toBe(1);
    expect(d.filter((c) => c === "g7").length).toBe(2);
    expect([cardPoints("r7"), cardPoints("gS"), cardPoints("W")]).toEqual([7, 20, 50]);
  });
  it("matches colour, number or symbol", () => {
    expect(canPlay("r9", "r5", "r")).toBe(true);
    expect(canPlay("b5", "r5", "r")).toBe(true);
    expect(canPlay("bS", "rS", "r")).toBe(true);
    expect(canPlay("b9", "r5", "r")).toBe(false);
    expect(canPlay("r5", "W", "g")).toBe(false);
    expect(canPlay("F", "r5", "r")).toBe(true);
  });
  it("draw two, skip and reverse move the turn", () => {
    let s = setup({ hands: { 1: ["rD", "b2", "b3"], 2: ["g1"], 3: ["y1"] } });
    uno.act(s, "1", { type: "play", card: "rD" }, 0);
    expect([s.hands[2].length, s.seats[s.turn].id]).toEqual([3, "3"]);
    s = setup({ hands: { 1: ["rR", "b2", "b3"], 2: ["g1"], 3: ["y1"] } });
    uno.act(s, "1", { type: "play", card: "rR" }, 0);
    expect([s.dir, s.seats[s.turn].id]).toEqual([-1, "3"]);
    const two = { ...uno.start(seats(2), 0), turn: 0, dir: 1 as const, color: "r" as const, pile: ["r5"], hands: { 1: ["rR", "b2", "b3"], 2: ["g1"] } };
    uno.act(two, "1", { type: "play", card: "rR" }, 0);
    expect(two.seats[two.turn].id).toBe("1");
  });
  it("wild draw four can be challenged", () => {
    let s = setup({ hands: { 1: ["F", "r2", "b3"], 2: ["g1"], 3: ["y1"] } });
    uno.act(s, "1", { type: "play", card: "F", color: "g" }, 0);
    uno.act(s, "2", { type: "challenge" }, 0);
    expect([s.hands[1].length, s.hands[2].length, s.seats[s.turn].id]).toEqual([6, 1, "2"]);
    s = setup({ hands: { 1: ["F", "b2", "b3"], 2: ["g1"], 3: ["y1"] } });
    uno.act(s, "1", { type: "play", card: "F", color: "g" }, 0);
    uno.act(s, "2", { type: "challenge" }, 0);
    expect([s.hands[2].length, s.seats[s.turn].id]).toEqual([7, "3"]);
  });
  it("forgetting UNO costs two cards only until the next move", () => {
    let s = setup({ hands: { 1: ["r1", "b2"], 2: ["r3", "g1", "g2"], 3: ["y1", "y2"] } });
    uno.act(s, "1", { type: "play", card: "r1" }, 0);
    uno.act(s, "3", { type: "catch" }, 0);
    expect(s.hands[1].length).toBe(3);
    s = setup({ hands: { 1: ["r1", "b2"], 2: ["r3", "g1", "g2"], 3: ["y1", "y2"] } });
    uno.act(s, "1", { type: "play", card: "r1" }, 0);
    uno.act(s, "2", { type: "play", card: "r3" }, 0);
    expect(() => uno.act(s, "3", { type: "catch" }, 0)).toThrow();
    s = setup({ hands: { 1: ["r1", "b2"], 2: ["r3", "g1", "g2"], 3: ["y1", "y2"] } });
    uno.act(s, "1", { type: "uno" }, 0);
    uno.act(s, "1", { type: "play", card: "r1" }, 0);
    expect(() => uno.act(s, "3", { type: "catch" }, 0)).toThrow();
  });
  it("rejects cheating and hides other hands", () => {
    const s = setup({});
    expect(() => uno.act(s, "2", { type: "play", card: "g1" }, 0)).toThrow("Navbat");
    expect(() => uno.act(s, "1", { type: "play", card: "W", color: "r" }, 0)).toThrow("yo'q");
    expect(() => uno.act(s, "1", { type: "play", card: "b2" }, 0)).toThrow("tushmaydi");
    expect(JSON.stringify(uno.view(s, "1"))).not.toContain("g1");
  });
  it("300 computer games finish and never lose a card", () => {
    for (let i = 0; i < 300; i++) {
      let s = uno.start(i % 3 ? seats(0, 2 + (i % 7)) : seats(2, 2), 0);
      let steps = 0;
      while (!uno.winners(s) && steps++ < 4000) {
        s = store(s);
        uno.tick(s, 0);
        expect(Object.values(s.hands).flat().length + s.deck.length + s.pile.length).toBe(108);
      }
      expect(uno.winners(s)?.length).toBe(1);
    }
  });
});

describe("mafia", () => {
  it("number of mafia grows with the table", () => expect([5, 6, 7, 9, 10, 12].map(mafiaCount)).toEqual([1, 1, 2, 2, 3, 3]));
  const fixed = (): MafiaState => ({ ...mafia.start(seats(5), 0), roles: { 1: "mafia", 2: "doctor", 3: "detective", 4: "citizen", 5: "citizen" } });
  it("keeps roles secret", () => {
    const v = mafia.view(fixed(), "4") as { seats: { id: string; role?: string }[] };
    expect(v.seats.filter((p) => p.role).map((p) => p.id)).toEqual(["4"]);
  });
  it("a night: protection, checking, the doctor cannot repeat", () => {
    const s = fixed();
    expect(() => mafia.act(s, "1", { type: "pick", target: "4" }, 0)).toThrow(); // nobody dies in the first night
    mafia.act(s, "3", { type: "pick", target: "1" }, 1000);
    mafia.tick(s, 1e6);
    expect([s.phase, s.checks[0].mafia, s.dead.length]).toEqual(["day", true, 0]);
    mafia.tick(s, 2e6);
    expect(s.phase).toBe("vote");
    for (const id of ["1", "2", "3", "4", "5"]) mafia.act(s, id, { type: "pick", target: "" }, 2e6);
    expect(s.phase).toBe("verdict");
    mafia.tick(s, 3e6);
    expect([s.phase, s.day]).toEqual(["night", 2]);
    mafia.act(s, "1", { type: "pick", target: "4" }, 3e6);
    mafia.act(s, "2", { type: "pick", target: "4" }, 3e6);
    mafia.act(s, "3", { type: "pick", target: "5" }, 3e6);
    mafia.tick(s, 4e6);
    expect(s.dead).toEqual([]);
    mafia.tick(s, 5e6);
    for (const id of ["2", "3", "4", "5"]) mafia.act(s, id, { type: "pick", target: "1" }, 5e6);
    mafia.act(s, "1", { type: "pick", target: "5" }, 5e6);
    mafia.tick(s, 6e6);
    expect([s.won, mafia.winners(s)]).toEqual(["town", ["2", "3", "4", "5"]]);
  });
  it("night talk is for the mafia only", () => {
    const s = fixed();
    mafia.act(s, "1", { type: "chat", text: "salom sherik" }, 0);
    expect(() => mafia.act(s, "4", { type: "chat", text: "hey" }, 0)).toThrow();
    expect(JSON.stringify(mafia.view(s, "4"))).not.toContain("salom sherik");
  });
  it("300 computer games finish and both sides can win", () => {
    const won = { mafia: 0, town: 0 };
    for (let i = 0; i < 300; i++) {
      let s = mafia.start(seats(0, 5 + (i % 8)), 0);
      let steps = 0;
      while (!s.won && steps++ < 3000) {
        s = store(s);
        mafia.tick(s, s.deadline);
      }
      won[s.won!]++;
    }
    expect(won.mafia).toBeGreaterThan(30);
    expect(won.town).toBeGreaterThan(30);
  });
});

describe("draughts", () => {
  const perft = (b: Board, side: Side, d: number): number => (d ? legalMoves(b, side).reduce((n, m) => n + perft(applyMove(b, m), -side as Side, d - 1), 0) : 1);
  it("move generator matches the published Russian draughts counts", () => expect([1, 2, 3, 4, 5, 6].map((d) => perft(initialBoard(), 1, d))).toEqual([7, 49, 302, 1469, 7482, 37986]));
  const put = (o: Record<number, number>): Board => Array.from({ length: 64 }, (_, i) => o[i] ?? 0);
  it("a man that reaches the last row while capturing goes on as a king", () => {
    const m = legalMoves(put({ 17: 1, 10: -1, 21: -1 }), 1); // 17 x10 -> 3 (last row), then flies over 21
    expect(m.every((x) => x.captured.length === 2)).toBe(true);
    expect(m[0].path.slice(0, 2)).toEqual([17, 3]);
  });
  it("the computer plays legal games to the end", () => {
    let p = newPosition();
    let n = 0;
    while (outcome(p) === null && n++ < 300) p = advance(p, chooseMove(p.board.slice(), p.side, 0));
    expect(outcome(p)).not.toBeNull();
  });
});

describe("jump", () => {
  const perfect = (seed: number, jumps: number) => {
    const run = new Run(seed);
    for (let i = 0; i < jumps; i++) {
      const t = run.course.tile(run.index + 1);
      run.jump(Math.round(Math.hypot(t.x - run.x, t.y - run.y) / SPEED));
    }
    return run;
  };
  it("is repeatable and the server gets the same score", () => {
    const run = perfect(12345, 40);
    expect(run.dead).toBe(false);
    expect(replay(12345, run.holds)).toBe(run.score);
    expect(run.score).toBeGreaterThan(300);
    expect(new Course(1).tile(30)).toEqual(new Course(1).tile(30));
  });
  it("tiles never overlap and can always be reached", () => {
    for (let seed = 0; seed < 50; seed++) {
      const c = new Course(seed);
      for (let i = 1; i < 120; i++) {
        const [a, b] = [c.tile(i - 1), c.tile(i)];
        const gap = Math.hypot(b.x - a.x, b.y - a.y);
        expect(gap).toBeGreaterThan(a.r + b.r);
        expect((gap + a.r) / SPEED).toBeLessThan(MAX_HOLD);
        expect((b.r * CENTER) / SPEED).toBeGreaterThan(30); // the centre is wide enough for a finger
      }
    }
  });
  it("a quick tap only shifts the pawn on its tile; an ordinary jump takes 0.4 to 0.7 s", () => {
    expect(new Run(5).jump(150).how).toBe("stay");
    for (let seed = 0; seed < 50; seed++) {
      const ms = new Course(seed).tile(1).x + new Course(seed).tile(1).y;
      expect(ms / SPEED).toBeGreaterThan(500);
      expect(ms / SPEED).toBeLessThan(950);
    }
  });
  it("too short a jump falls", () => expect(new Run(5).jump(340).how).toBe("fall"));
  it("duel: best score wins", () => {
    const s = duel.start(seats(2), 0);
    duel.act(s, "1", { type: "run", holds: perfect(s.seed, 5).holds, done: true }, 0);
    expect(duel.winners(s)).toBeNull();
    duel.act(s, "2", { type: "run", holds: [], done: true }, 0);
    expect(duel.winners(s)).toEqual(["1"]);
  });
});

describe("table tennis", () => {
  const top = (y: number, legs: ReturnType<typeof serveLegs>) => {
    const l = legs.find((x) => y >= x.from && y <= x.to)!;
    return legHeight(l, (y - l.from) / (l.to - l.from));
  };
  it("two serves each, one each from 10:10", () => {
    expect([0, 1, 2, 3, 4].map((n) => youServe(n, 0))).toEqual([true, true, false, false, true]);
    expect([youServe(10, 9), youServe(10, 10), youServe(11, 10), youServe(11, 11)]).toEqual([false, true, false, true]);
  });
  it("goes to 11 with a lead of two", () => {
    expect([isOver(11, 9), isOver(11, 10), isOver(12, 10), isOver(7, 0)]).toEqual([true, false, true, false]);
  });
  it("a serve bounces once on each half and clears the net", () => {
    const legs = serveLegs(0.2, 0.8);
    expect(legs.map((l) => l.to)).toEqual([0.2, 0.74, 1]);
    expect(legs[0].z1 + legs[1].z1).toBe(0);
    expect(top(0.5, legs)).toBeGreaterThan(NET);
  });
  it("every return clears the net, bounces once and stays playable", () => {
    let z = serveLegs(0.2, 0.8)[2].z1;
    for (const power of [strikePower(0), 1, 1.7, 1.7, strikePower(99), 0.95, 1.07, 0.78, 1.7]) {
      const legs = strokeLegs(z, 0.8, power);
      expect(legs).toHaveLength(2);
      expect(top(0.5, legs)).toBeGreaterThan(NET);
      z = legs[1].z1;
      expect(z).toBeGreaterThan(0.08);
      expect(z).toBeLessThan(0.5);
    }
  });
  it("the harder the stroke, the faster the ball", () => {
    const time = (flick: number) => flightTime(strokeLegs(0.2, 0.8, strikePower(flick)));
    expect(time(0)).toBeGreaterThan(time(3) * 1.2);
    expect(time(3)).toBeGreaterThan(time(9) * 1.3);
    expect(strikePower(1000)).toBe(1.7);
  });
  it("the ball moves without jumps and never speeds up after a bounce", () => {
    const legs = strokeLegs(0.2, 0.8, 1);
    let was = ballAt(legs, 0);
    for (let t = 0.005; t < flightTime(legs) + 0.3; t += 0.005) {
      const now = ballAt(legs, t);
      expect(Math.abs(now.y - was.y)).toBeLessThan(0.0075);
      expect(Math.abs(now.z - was.z)).toBeLessThan(0.03);
      was = now;
    }
    expect((legs[1].to - legs[1].from) / legs[1].t).toBeLessThan((legs[0].to - legs[0].from) / legs[0].t);
  });
});

describe("computer players", () => {
  const people = seats(2);
  it("the same call gives the same seats on the phone and the server", () => {
    expect(withBots(people, 3, 8)).toEqual(withBots(people, 3, 8));
    expect(withBots(withBots(people, 1, 8), 3, 8)).toEqual(withBots(people, 3, 8));
  });
  it("fills a full Mafia table with different names", () => {
    const full = withBots(people.slice(0, 1), 99, 12);
    expect(new Set(full.slice(1).map((s) => s.name)).size).toBe(11);
  });
  it("keeps people, unique names and the limit", () => {
    const full = withBots(people, 99, 8);
    expect(full).toHaveLength(8);
    expect(new Set(full.map((s) => s.name)).size).toBe(8);
    expect(withBots(full, 0, 8)).toEqual(people);
    expect(withBots(people, -1, 8)).toEqual(people);
  });
});

describe("points and sign-in", () => {
  it("points", () => {
    expect(roomPoints("uno", true, false, 4, 4)).toBe(30);
    expect(roomPoints("uno", true, false, 4, 1)).toBe(15);
    expect(roomPoints("mafia", false, false, 7, 5)).toBe(5);
    expect(judgeSolo("pong", { level: 2, mine: 11, his: 3, rally: 9, ms: 60_000 })).toEqual({ score: 9, won: true, points: 15, rival: -1 });
    expect(judgeSolo("xo_ai", { mode: "klassik", level: 0, side: 1, moves: [0, 3, 1, 4, 2] })).toMatchObject({ won: false, rival: 1 });
    expect(judgeSolo("xo_ai", { mode: "klassik", level: 0, side: 0, moves: [0] }).rival).toBeNull(); // unfinished
    expect(() => judgeSolo("pong", { level: 2, mine: 11, his: 10, rally: 9, ms: 60_000 })).toThrow();
    expect(() => judgeSolo("checkers_ai", { level: 1, side: 1, moves: [[0, 1]] })).toThrow();
  });
  it("accepts only data signed by Telegram", () => {
    const bot = "123456:test-token-for-unit-tests";
    const p = new URLSearchParams({ auth_date: "1000", query_id: "q", start_param: "g5", user: JSON.stringify({ id: 7, first_name: "Ali" }) });
    const check = [...p].map(([k, v]) => `${k}=${v}`).sort().join("\n");
    const key = createHmac("sha256", "WebAppData").update(bot).digest();
    p.set("hash", createHmac("sha256", key).update(check).digest("hex"));
    expect(verifyInitData(p.toString(), bot, 2_000_000)).toMatchObject({ user: { id: 7 }, start: "g5" });
    expect(verifyInitData(p.toString().replace("Ali", "Vali"), bot, 2_000_000)).toBeNull();
    expect(verifyInitData(p.toString(), bot, 200_000_000)).toBeNull();
  });
  it("own token cannot be changed", () => {
    const t = signToken({ uid: "7", gid: "-5", name: "Ali" });
    expect(readToken(t)).toEqual({ uid: "7", gid: "-5", name: "Ali" });
    expect(readToken(`x${t}`)).toBeNull();
    expect(readToken(signToken({ uid: "7", gid: "-5", name: "Ali" }, 0))).toBeNull();
  });
});

describe("xodilka", () => {
  const at = (map: MapId, ...cells: number[]): TrailState => ({ ...trail.start(seats(cells.length), 0, map), turn: 0, at: cells });
  it("every board has 44 squares, one bridge up and one cliff down", () => {
    for (const id of MAP_IDS) {
      const { pts, kinds, up, down } = MAPS[id];
      const cell = (k: string) => Number(Object.keys(kinds).find((c) => kinds[Number(c)] === k));
      expect(pts.length).toBe(GOAL);
      expect(up).toBeGreaterThan(cell("up"));
      expect(down).toBeLessThan(cell("down"));
    }
  });
  it("walks, pushes a rival back and passes the turn", () => {
    const s = at("ipak", 1, 4);
    throwDie(s, 3, 0);
    expect([s.at, s.turn]).toEqual([[4, 1], 1]);
  });
  it("needs the exact number to finish", () => {
    const s = at("ipak", 43, 1);
    throwDie(s, 2, 0);
    expect([s.at[0], s.over]).toEqual([43, false]);
    s.turn = 0;
    throwDie(s, 1, 0);
    expect([s.over, trail.winners(s)]).toEqual([true, ["1"]]);
  });
  it("a six gives another throw, a third one in a row does not", () => {
    const s = at("ipak", 1, 1);
    for (const cell of [1, 1, 1]) {
      s.at[0] = cell + 1;
      throwDie(s, 6, 0);
      if (s.pick) trail.act(s, "1", { type: "pick", id: "c0" }, 0);
    }
    expect(s.turn).toBe(1);
  });
  it("a choice is hidden, checked and applied", () => {
    const s = at("ipak", 5, 1);
    throwDie(s, 3, 0);
    expect(trail.view(s, "1")).not.toHaveProperty("pick");
    expect(() => trail.act(s, "1", { type: "pick", id: "metro" }, 0)).toThrow();
    s.pick!.gifts = [5, 3, -2];
    trail.act(s, "1", { type: "pick", id: "c0" }, 0);
    expect(s.at[0]).toBe(13);
  });
  it("computers finish every board", () => {
    for (const id of MAP_IDS) {
      let s = trail.start(seats(0, 4), 0, id);
      for (let i = 0; i < 3000 && !s.over; i++) trail.tick((s = store(s)), s.deadline);
      expect(trail.winners(s)?.length).toBe(1);
    }
  });
});

describe("how hard the bot plays alone", () => {
  it("starts in the middle, rises with wins and falls with losses", () => {
    expect(levelFor([])).toBe(1);
    expect(levelFor([-1])).toBe(1);
    expect(levelFor([-1, -1])).toBe(2);
    expect(levelFor([1])).toBe(0);
    expect(levelFor([0, 0, 0])).toBe(1);
  });
  it("a long run does not hold it back", () => {
    const wins = Array(15).fill(-1);
    const losses = Array(15).fill(1);
    expect([levelFor([...wins, 1]), levelFor([...wins, 1, 1])]).toEqual([2, 1]);
    expect([levelFor([...losses, -1]), levelFor([...losses, -1, -1])]).toEqual([0, 1]);
  });
});

describe("x-o", () => {
  it("cheksiz keeps three marks each and frees the oldest square", () => {
    const moves = [0, 1, 4, 2, 5, 6, 7];
    expect(marks("cheksiz", moves)[0]).toEqual([4, 5, 7]);
    expect(free("cheksiz", moves)).toContain(0);
  });
  it("the hard computer never loses the classic game", () => {
    for (let n = 0; n < 12; n++) {
      const moves: number[] = [];
      while (result("klassik", moves) === null) moves.push(chooseCell("klassik", moves, moves.length % 2 === n % 2 ? 2 : 0));
      expect(result("klassik", moves)).not.toBe(1 - (n % 2));
    }
  });
  it("the hard computer answers a centre opening with a corner", () => {
    for (const mode of ["klassik", "cheksiz"] as const)
      for (let n = 0; n < 40; n++) expect([0, 2, 6, 8]).toContain(chooseCell(mode, [4], 2));
  });
  it("a match ends at two wins; a late move loses it", () => {
    const s = xo.start(seats(2), 0, "klassik");
    for (let round = 0; round < 2; round++) {
      const [w, l] = ["1", "2"];
      const line = [[0, 1, 2], [3, 4]];
      while (!s.rest && !s.over) {
        const mine = (s.first + s.moves.length) % 2 === 0;
        const cell = line[mine ? 0 : 1].find((c) => !s.moves.includes(c)) ?? 8;
        xo.act(s, mine ? w : l, { type: "put", cell }, 0);
      }
      if (s.rest) xo.tick(s, 0);
    }
    expect([xo.winners(s), s.wins]).toEqual([["1"], [2, 0]]);
    const late = xo.start(seats(2), 0);
    xo.tick(late, 0);
    expect(xo.winners(late)).toEqual([late.first ? "1" : "2"]);
  });
  it("a claimed result is replayed", () => {
    expect(judgeSolo("xo_ai", { mode: "klassik", level: 2, side: 0, moves: [0, 3, 1, 4, 2] })).toMatchObject({ won: true, points: 15 });
    expect(() => judgeSolo("xo_ai", { mode: "klassik", level: 2, side: 0, moves: [0, 0] })).toThrow();
  });
});

describe("the bot at every table", () => {
  const people = seats(1, 1);
  it("plays X-O and draughts to the end by itself", () => {
    for (const mode of ["klassik", "cheksiz"]) {
      const s = xo.start(people, 0, mode);
      for (let now = 1, i = 0; xo.winners(s) === null; i++) {
        expect(i).toBeLessThan(500);
        now = Math.max(now, s.deadline);
        const mine = !s.rest && s.seats[(s.first + s.moves.length) % 2].id === "1";
        if (mine) xo.act(s, "1", { type: "put", cell: free(s.mode, s.moves)[0] }, now);
        else xo.tick(s, now);
      }
      expect(s.gone).toBe(-1); // nobody has lost on time
    }
    const c = checkers.start(seats(1, 1).map((p) => ({ ...p, level: 0 })), 0);
    for (let i = 0; i < 12 && checkers.winners(c) === null; i++) {
      if (c.seats[c.side === 1 ? 0 : 1].bot) checkers.tick(c, c.deadline);
      else checkers.act(c, "1", { type: "move", path: legalMoves(c.board, c.side)[0].path }, 1);
    }
    expect(c.why).toBe("");
  });
  it("jumps with a human score that stays secret until its time", () => {
    const s = duel.start(people, 0);
    expect(JSON.stringify(duel.view(s, "1"))).not.toContain("plans");
    duel.act(s, "1", { type: "run", holds: [], done: true }, 100);
    expect(s.over).toBe(true); // nobody waits for the computer
    const t = duel.start(people, 0);
    for (let i = 0; !t.over; i++) {
      expect(i).toBeLessThan(60);
      duel.tick(t, t.deadline);
    }
    expect(t.scores.bot1).toBe(t.plans.bot1.at(-1)?.[1] ?? 0);
    const scores = Array.from({ length: 200 }, (_, i) => botRun(i, 1).at(-1)?.[1] ?? 0).sort((a, b) => a - b);
    expect(scores[100]).toBeGreaterThan(10);
    expect(scores[100]).toBeLessThan(70);
  });
});

describe("ping-pong: the racket strikes only what it touches", () => {
  const at = (x: number, y: number) => ({ x, y });
  it("meets a ball that passes through the blade", () => {
    expect(meets([at(0.1, 0.12), at(0.1, 0.08)], [at(0, 0.1), at(0, 0.1)], 0.28)).toBeCloseTo(0.5);
    expect(meets([at(0, 0.01), at(0, 0)], [at(0, 0), at(0, 0)], 0.28)).toBe(1); // at the end of the table
    expect(meets([at(0, 0.29), at(0, 0.27)], [at(0, 0.3), at(0, 0.3)], 0.28)).not.toBeNull(); // held far forward: right after the bounce
  });
  it("leaves a ball beside, before or behind the racket", () => {
    expect(meets([at(TOUCH + 0.02, 0.12), at(TOUCH + 0.02, 0.08)], [at(0, 0.1), at(0, 0.1)], 0.28)).toBeNull();
    expect(meets([at(0, 0.32), at(0, 0.29)], [at(0, 0.3), at(0, 0.3)], 0.28)).toBeNull(); // not bounced yet
    expect(meets([at(0.6, 0.08), at(0.6, 0.05)], [at(0, 0.25), at(0.6, 0.25)], 0.28)).toBeNull(); // brought over it too late
    expect(meets([at(0, 0.08), at(0, 0.05)], [at(0, 0.05), at(0, 0.28)], 0.28)).not.toBeNull(); // pushed forward through the ball
  });
  it("lets a still racket return every ball that comes onto the blade, at any frame rate", () => {
    for (const fps of [20, 60, 120])
      for (const py of [0, 0.1, 0.2, 0.3])
        for (const legs of [strokeLegs(0.15, 0.6, 1.25), serveLegs(0.2, 0.8)])
          for (const off of [-0.4, -0.24, 0, 0.24, 0.4]) {
            const bounce = 1 - legs[legs.length - 1].from;
            const end = flightTime(legs);
            const ball = (t: number) => at(off, 1 - ballAt(legs, Math.min(t, end)).y);
            let hits = 0;
            for (let t = 0; t < end; t += 1 / fps) if (meets([ball(t), ball(t + 1 / fps)], [at(0, py), at(0, py)], bounce) !== null) hits++;
            expect([fps, py, off, hits]).toEqual([fps, py, off, Math.abs(off) <= TOUCH ? 1 : 0]);
          }
  });
});
