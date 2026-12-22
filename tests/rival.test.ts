import { beforeAll, describe, expect, it } from "vitest";
import * as lines from "../src/modules/rival/lines";
import { accountOf, accountText, gamesText, tallyHtml } from "../src/modules/rival/record";
import { duelView, isDecided, outcomeOf, press, type Duel } from "../src/modules/rival/duel";
import { fearEnds, isNight, pickTarget, verdictHtml } from "../src/modules/rival/rival";
import { ENOUGH, afraidOf, daresAgain } from "../src/modules/rival/fear";
import { TAILS, roughEnough, roughIn } from "../src/modules/rival/rude";
import { countsSelf, duelRequest, namedMembers } from "../src/modules/comedian/intents";
import { CONTEST, POLLS } from "../src/modules/polls/bank";
import { leaders, optionsOf } from "../src/modules/polls/polls";
import { rivals } from "../src/modules/arcade/rooms";
import { CALLED } from "../src/modules/telegram/ingest";

beforeAll(() => {
  process.env.TELEGRAM_BOT_TOKEN ??= "123:test";
  process.env.DATABASE_URL ??= "postgresql://x:y@localhost:5432/db";
});

const ali = { id: 7n, username: "ali", firstName: "A<b" };
const duel = (o: Partial<Duel> = {}): Duel => ({ uid: "7", name: "Ali", tag: "@ali", level: 1, round: 1, wins: [0, 0], moves: [], begun: false, ...o });

describe("the account with a person", () => {
  it("counts the losing streak back from the last game", () => {
    const r = (...x: number[]) => x.map((rival) => ({ game: "pong", rival }));
    expect(accountOf({ won: 1, lost: 3, drawn: 0 }, r(-1, -1, 1, -1)).streak).toBe(2);
    expect(accountOf({ won: 0, lost: 2, drawn: 0 }, r(-1, -1)).streak).toBe(2);
    expect(accountOf({ won: 0, lost: 1, drawn: 1 }, r(0, -1)).streak).toBe(0);
    expect(accountOf({ won: 0, lost: 0, drawn: 0 }, [])).toMatchObject({ streak: 0, last: null });
  });
  it("tells the AI only the true numbers", () => {
    const a = accountOf({ won: 3, lost: 2, drawn: 1 }, [{ game: "xo_duel", rival: -1 }, { game: "pong", rival: -1 }]);
    expect(accountText(a, "Ali")).toContain("sen 3 marta yutgansan, u 2 marta, durang 1. Oxirgi o'yin X-O: Ali yutgan. U seni ketma-ket 2 marta");
    expect(accountText(accountOf({ won: 0, lost: 0, drawn: 0 }, []), "Ali")).toContain("hali birorta");
    expect(tallyHtml(a, "Ali")).toBe("📊 Hisob: men 3, Ali 2, durang 1");
  });
});

describe("what the rival says", () => {
  it("is clean and leaves no gaps", () => {
    for (const [name, list] of Object.entries(lines).filter((e): e is [string, string[]] => Array.isArray(e[1]))) {
      expect(new Set(list).size, name).toBe(list.length);
      for (const l of list) {
        expect(l, l).toBe(l.replace(/[‘’ʻ—<>]/g, "").trim());
        expect(l, l).not.toMatch(/\{A\}[\p{L}'-]/u); // an ending would break the @username
        expect(lines.fill(l, "@ali", 3), l).not.toMatch(/[{}]/);
      }
    }
    for (const l of [...lines.BOASTS, ...lines.EXCUSES, ...lines.RAGES, ...lines.DRAWS, ...lines.CALL_OUTS, ...lines.DEBTS, ...lines.NO_SHOWS]) expect(l).toContain("{A}");
  });
  it("never disputes the real result in the heading", () => {
    const a = accountOf({ won: 0, lost: 2, drawn: 0 }, [{ game: "pong", rival: -1 }, { game: "pong", rival: -1 }]);
    const html = verdictHtml({ game: "pong", outcome: -1 }, lines.RAGES[0], ali, a);
    expect(html).toBe("😤 <b>Ping-pong: A&lt;b yutdi</b>\nKetma-ket 2 marta! @ali, endi bu shaxsiy masala. Seni tinch qo'ymayman.\n\n📊 Hisob: men 0, A&lt;b 2");
    expect(verdictHtml({ game: "xo_duel", outcome: 1 }, "x", ali, a)).toContain("X-O: men yutdim");
  });
  it("answers to its name, not to the ordinary word", () => {
    for (const t of ["zarda qalesan", "Zarda, chiq", "zardaga ayt", "kuldir", "ey zarda"]) expect(CALLED.test(t), t).toBe(true);
    for (const t of ["zarda qilma", "u zarda bo'ldi", "zardali gap", "salom"]) expect(CALLED.test(t), t).toBe(false);
  });
});

describe("whom it calls", () => {
  const people = [1n, 2n, 3n].map((id) => ({ id }));
  it("hunts first, then debts, and lets the last one rest", () => {
    expect(pickTarget(people, "3", "3", [])!.id).toBe(3n);
    for (let i = 0; i < 60; i++) expect(pickTarget(people, null, "1", [])!.id).not.toBe(1n);
    expect(pickTarget(people, null, "1", [2n], () => 0)!.id).toBe(2n);
    expect(pickTarget(people.slice(0, 1), null, "1", [])!.id).toBe(1n);
    expect(pickTarget([], null, null, [])).toBeNull();
  });
  it("knows the night", () => {
    expect(isNight(new Date("2026-12-22T23:10:00+05:00"), "Asia/Tashkent")).toBe(true);
    expect(isNight(new Date("2026-12-22T08:00:00+05:00"), "Asia/Tashkent")).toBe(false);
  });
});

describe("X-O duel in the chat", () => {
  it("waits for the person, then follows the turn", () => {
    const d = duel();
    expect(press(d, { type: "put", cell: 0 })).toBeNull();
    expect(press(d, { type: "go" })).toEqual({ mine: null }); // the person moves first in round 1
    const { mine } = press(d, { type: "put", cell: 0 })!;
    expect(d.moves).toEqual([0, mine]);
    expect(press(d, { type: "put", cell: 0 })).toBeNull(); // taken
    expect(press(d, { type: "put", cell: NaN })).toBeNull();
    expect(duelView(d, mine).html).toContain("Navbat senda, @ali");
  });
  it("counts a board once and gives the bot the first move of round 2", () => {
    const d = duel({ begun: true, moves: [0, 3, 1, 8] });
    press(d, { type: "put", cell: 2 });
    expect([d.wins, isDecided(d)]).toEqual([[0, 1], false]);
    expect(press(d, { type: "put", cell: 4 })).toBeNull();
    const v = duelView(d, null);
    expect(v.keyboard.at(-1)).toEqual([{ text: "Keyingi raund", data: "rv:next" }]);
    expect(press(d, { type: "next" })!.mine).not.toBeNull();
    expect([d.round, d.moves.length]).toEqual([2, 1]);
  });
  it("always ends, and the score matches the boards", () => {
    for (let g = 0; g < 150; g++) {
      const d = duel({ level: 1 });
      press(d, { type: "go" });
      let guard = 0;
      while (!isDecided(d) && guard++ < 60) {
        const free = [0, 1, 2, 3, 4, 5, 6, 7, 8].filter((c) => !d.moves.includes(c));
        if (!press(d, { type: "next" })) press(d, { type: "put", cell: free[Math.floor(Math.random() * free.length)] });
      }
      expect(isDecided(d)).toBe(true);
      expect(d.wins[0] + d.wins[1]).toBeLessThanOrEqual(3);
      expect(outcomeOf(d)).toBe(Math.sign(d.wins[0] - d.wins[1]));
      expect(press(d, { type: "next" })).toBeNull();
      expect(duelView(d, null).html).toContain("Duel tugadi");
    }
  });
});

describe("tables with the bot", () => {
  const seats = [{ id: "7", name: "Ali" }, { id: "8", name: "Vali" }, { id: "bot1", name: "Zarda", bot: true }, { id: "bot2", name: "Temur", bot: true }];
  it("says who lost to it and who beat it", () => {
    expect(rivals(seats, ["bot1"])).toEqual({ 7: 1, 8: 1 });
    expect(rivals(seats, ["7"])).toEqual({ 7: -1 });
    expect(rivals(seats, ["7", "bot1"])).toEqual({ 8: 1 }); // one Mafia team
    expect(rivals(seats, ["bot2"])).toEqual({});
    expect(rivals(seats.slice(0, 2), ["7"])).toEqual({});
  });
});

describe("fear, eyes and rough words", () => {
  it("hides for two to three days and comes out by day", () => {
    const now = new Date("2026-12-22T21:00:00+05:00");
    for (const r of [0, 0.1, 0.3, 0.5, 0.99]) {
      const end = fearEnds(now, "Asia/Tashkent", () => r);
      expect(end.getTime() - now.getTime()).toBeGreaterThanOrEqual(2 * 864e5);
      expect(end.getTime() - now.getTime()).toBeLessThan(3.5 * 864e5);
      expect(isNight(end, "Asia/Tashkent")).toBe(false);
    }
    const all = { "7": { until: 1000, from: "5" }, "8": { until: 10, from: "5", back: true } };
    expect([ENOUGH, afraidOf(all, 7n, 999), afraidOf(all, 7n, 1000), daresAgain(all, 7n, 1000), daresAgain(all, 8n, 1000), daresAgain(all, 9n)]).toEqual([3, true, false, true, false, false]);
  });
  it("retells the games of the day truly", () => {
    const row = (o: object) => ({ game: "checkers", won: false, score: 0, rival: null, runKey: "a:1", user: { firstName: "Ali" }, ...o });
    expect(gamesText([row({ won: true }), row({ user: { firstName: "Vali" } }), row({ runKey: "b", game: "xo_duel", rival: 1 }), row({ runKey: "c", game: "jump", score: 34 }), row({ runKey: "d", game: "uno" }), row({ runKey: "d", game: "uno", user: { firstName: "Vali" } })])).toBe(
      "Shashka: Ali yutdi, Vali yutqazdi; X-O: Ali senga yutqazdi; Sakrash: Ali 34 ball yig'di; UNO: Ali, Vali orasida durang",
    );
    expect(gamesText([])).toBe("");
  });
  it("uses one rough word at most and no forbidden one", () => {
    const w = { allowed: ["jinni", "lox", "mol", "mol miyya", "ahmoq"], blocked: ["dabba", "boq"] };
    expect(roughIn("jinnisan, jinni!", w.allowed)).toEqual(["jinni"]);
    expect(roughEnough("Ahmoq, qani chiq", w)).toBe(true);
    expect(roughEnough("jinni va lox", w)).toBe(false);
    expect(roughEnough("dabbasan", w)).toBe(false);
    expect(roughIn("molni sotdim, loxin", ["mol", "lox"])).toEqual([]);
    for (const t of TAILS) expect(t).toMatch(/\{S\}[.!?]$/);
  });
});

describe("asked for a duel", () => {
  it("knows the game, the wish and the people", () => {
    const g = (t: string) => duelRequest(t)?.game;
    expect(g("Zarda, shashkada duelga chiq")).toBe("checkers");
    expect(g("x-o o'ynaymizmi")).toBe("xo_duel");
    expect(g("menga chiq tennisda")).toBe("pong");
    expect(g("xodilka o'ynaymiz")).toBe("trail");
    expect(duelRequest("Зарда, дуэлга чиқ") ?? duelRequest("Зарда дуелга чиқ")).toEqual({ game: undefined });
    for (const t of ["nega duelga chiqmading", "kim zo'r shashkada", "duelga chiqmayman", "bugun o'ynamaymiz", "duel qachon bo'ladi", "salom zarda"]) expect(duelRequest(t), t).toBeNull();
    const people = [{ id: 1n, username: null, firstName: "Aziz" }, { id: 2n, username: "bobur_1", firstName: "Bobur" }, { id: 3n, username: null, firstName: "Vali" }];
    expect(namedMembers("Aziz bilan Bobur duel qilsin", people).map((p) => p.id)).toEqual([1n, 2n]);
    expect(countsSelf("men bilan Azizni duel qil")).toBe(true);
    expect(countsSelf("Azizni duelga chaqir")).toBe(false);
  });
});

describe("polls and contests", () => {
  it("fits Telegram's limits and has one right answer", () => {
    for (const p of POLLS) {
      const o = optionsOf(p, ["Ali", "Vali", ...Array.from({ length: 20 }, (_, i) => `A${i}`)])!;
      expect(p.question.length).toBeLessThan(200);
      expect(o.length).toBeGreaterThan(1);
      expect(o.length).toBeLessThanOrEqual(10);
      expect(new Set(o).size).toBe(o.length);
    }
    expect(optionsOf(POLLS[0], ["Ali"])).toBeNull();
    expect(new Set(CONTEST.map((c) => c.q)).size).toBe(CONTEST.length);
    for (const c of CONTEST) expect(new Set(c.o).size, c.q).toBe(4);
    expect(leaders([{ text: "a", voter_count: 2 }, { text: "b", voter_count: 2 }, { text: "c", voter_count: 1 }])).toEqual({ names: ["a", "b"], votes: 2 });
    expect(leaders([{ text: "a", voter_count: 0 }])).toEqual({ names: [], votes: 0 });
  });
});
