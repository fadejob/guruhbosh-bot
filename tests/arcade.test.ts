import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyInitData, readToken, signToken } from "../src/modules/arcade/auth";
import { judgeSolo, roomPoints } from "../src/modules/arcade/scores";
import { advance, applyMove, chooseMove, initialBoard, legalMoves, newPosition, outcome, type Board, type Side } from "../src/modules/arcade/rules/checkers";
import { CENTER, Course, Run, SPEED, duel, replay } from "../src/modules/arcade/rules/jump";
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
        expect((gap + a.r) / SPEED).toBeLessThan(1100);
        expect((b.r * CENTER) / SPEED).toBeGreaterThan(12); // the centre is at least two frames wide
      }
    }
  });
  it("too short a jump falls", () => expect(new Run(5).jump(170).how).toBe("fall"));
  it("duel: best score wins", () => {
    const s = duel.start(seats(2), 0);
    duel.act(s, "1", { type: "run", holds: perfect(s.seed, 5).holds, done: true }, 0);
    expect(duel.winners(s)).toBeNull();
    duel.act(s, "2", { type: "run", holds: [], done: true }, 0);
    expect(duel.winners(s)).toEqual(["1"]);
  });
});

describe("points and sign-in", () => {
  it("points", () => {
    expect(roomPoints("uno", true, false, 4, 4)).toBe(30);
    expect(roomPoints("uno", true, false, 4, 1)).toBe(8);
    expect(roomPoints("mafia", false, false, 7, 5)).toBe(5);
    expect(judgeSolo("pong", { level: 2, mine: 7, his: 3, rally: 9, ms: 60_000 })).toEqual({ score: 9, won: true, points: 10 });
    expect(() => judgeSolo("pong", { level: 2, mine: 7, his: 6, rally: 9, ms: 60_000 })).toThrow();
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
