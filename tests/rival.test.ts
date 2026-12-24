import { beforeAll, describe, expect, it } from "vitest";
import * as lines from "../src/modules/rival/lines";
import { accountOf, accountText, gamesText, tallyHtml } from "../src/modules/rival/record";
import { isNight, pickTarget, verdictHtml } from "../src/modules/rival/rival";
import { TAILS, roughEnough, roughIn } from "../src/modules/rival/rude";
import { againRequest, callsOthers, countsSelf, duelRequest, namedMembers, planGame } from "../src/modules/comedian/intents";
import { CONTEST, POLLS } from "../src/modules/polls/bank";
import { leaders, optionsOf } from "../src/modules/polls/polls";
import { rivals } from "../src/modules/arcade/rooms";
import { CALLED } from "../src/modules/telegram/ingest";

beforeAll(() => {
  process.env.TELEGRAM_BOT_TOKEN ??= "123:test";
  process.env.DATABASE_URL ??= "postgresql://x:y@localhost:5432/db";
});

const ali = { id: 7n, username: "ali", firstName: "A<b" };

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

describe("eyes and rough words", () => {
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
    expect(g("x-o o'ynaymizmi")).toBe("xo");
    for (const t of ["x va o", "X va O", "Х ва О", "x bilan o", "xo", "x/o", "iks va nol"])
      expect([t, g(`@kuldir_bizni_bot @aziz va @bobur_1 bu ikkalasiga ${t} o'yinidan duel ochib ber! o'zing qarab tur girromlik bo'lmasin!`)]).toEqual([t, "xo"]);
    expect(g("Aziz va o'rtog'i duel qilsin")).toBeUndefined();
    expect(g("menga chiq tennisda")).toBe("pong");
    expect(g("xodilka o'ynaymiz")).toBe("trail");
    expect(duelRequest("Зарда, дуэлга чиқ") ?? duelRequest("Зарда дуелга чиқ")).toMatchObject({ game: undefined });
    for (const t of ["nega duelga chiqmading", "kim zo'r shashkada", "duelga chiqmayman", "bugun o'ynamaymiz", "duel qachon bo'ladi", "salom zarda"]) expect(duelRequest(t), t).toBeNull();
    const people = [{ id: 1n, username: null, firstName: "Aziz" }, { id: 2n, username: "bobur_1", firstName: "Bobur" }, { id: 3n, username: null, firstName: "Vali" }];
    expect(namedMembers("Aziz bilan Bobur duel qilsin", people).map((p) => p.id)).toEqual([1n, 2n]);
    expect(countsSelf("men bilan Azizni duel qil")).toBe(true);
    expect(countsSelf("Azizni duelga chaqir")).toBe(false);
  });
});

describe("asked for a game", () => {
  const g = (t: string) => duelRequest(t)?.game ?? (duelRequest(t) ? "any" : null);
  it("opens exactly the game that was named", () => {
    const want: Record<string, string> = {
      "zarda uno och": "uno", "Zarda mafiya boshlaymiz": "mafia", "detektiv o'ynaymiz": "detective", "escape room ochib ber": "escape", "zarda shashka": "checkers", "x-o ber": "xo", "xodilka tashla": "trail",
      "ping pong o'ynaymizmi": "pong", "sakrash duelini boshla": "duel", "Зарда, шашка ўйнаймизми": "checkers", "kim uno o'ynaydi?": "uno", "kim bor mafiyaga": "mafia", "uno o'ynamaymizmi": "uno", "o'yin ber": "any", "zarda o'yin och": "any",
      "o'zing bilan shashka o'ynaymiz": "checkers", "men bilan x o o'yna": "xo", "kechqurun uno o'ynagim keldi": "uno",
    };
    expect(Object.fromEntries(Object.keys(want).map((t) => [t, g(t)]))).toEqual(want);
  });
  it("leaves ordinary talk alone", () => {
    for (const t of ["uno qanday o'ynaladi", "kecha uno o'ynadik", "shashkada kim yutdi", "uno o'ynamayman", "futbol o'ynaymizmi", "mafiya qoidasini ayt", "oynani och", "uno kerak emas", "kim keldi", "o'yin zo'r bo'ldi", "Escape Room qachon chiqadi"]) expect([t, g(t)]).toEqual([t, null]);
  });
  it("hears people calling each other, but not every mention of a game", () => {
    const hears = (t: string) => !!duelRequest(t) && callsOthers(t, duelRequest(t)!);
    for (const t of ["Aziz, shashka o'ynaymizmi?", "kim uno o'ynaydi", "Aziz bilan Bobur duelga chiqsin", "kim o'yin o'ynaydi"]) expect([t, hears(t)]).toEqual([t, true]);
    for (const t of ["uno ber", "o'ynaymizmi", "shashka kerak", "menga chiq", "o'yin tashla"]) expect([t, hears(t)]).toEqual([t, false]);
  });
  it("seats the right two, or the bot itself", () => {
    const plan = (t: string, named: bigint[], direct = true) => planGame(duelRequest(t)!, { askedBy: 1n, named, self: countsSelf(t), direct });
    expect(plan("Aziz bilan Bobur shashka o'ynasin", [2n, 3n])).toEqual({ kind: "pair", pair: [2n, 3n] });
    expect(plan("Aziz, shashka o'ynaymizmi", [2n], false)).toEqual({ kind: "pair", pair: [1n, 2n] });
    expect(plan("Azizni duelga chaqir", [2n])).toEqual({ kind: "bot", target: 2n });
    expect(plan("shashka och", [])).toEqual({ kind: "bot", target: 1n });
    expect(plan("Aziz, tennis o'ynaymizmi", [2n], false)).toEqual({ kind: "bot", target: 1n, alone: true });
    expect(plan("kim uno o'ynaydi", [], false)).toEqual({ kind: "table", others: [] });
    expect(plan("Aziz, mafiya o'ynaymiz", [2n], false)).toEqual({ kind: "table", others: [2n] });
    expect(plan("detektiv och", [])).toEqual({ kind: "table", others: [] });
  });
});

describe("once more", () => {
  it("hears a call to play again or to open the game", () => {
    for (const t of ["yana o'ynaymizmi", "qayta duel", "yana duel qilaylik", "revansh", "qasos olaman", "yana bir o'yin", "yana bitta duel", "qaytadan o'ynaymiz", "ochib tashla", "ochvor", "uno ochib tashla", "yana och", "yana shashka", "mafiyani ochib tashla", "Яна ўйнаймизми"]) expect([t, againRequest(t)?.sure]).toEqual([t, true]);
    expect(againRequest("uno ochib tashla")).toEqual({ game: "uno", sure: true, open: true });
    expect(againRequest("yana duel qilaylik")).toMatchObject({ open: false });
  });
  it("a bare word needs a game above it", () => {
    for (const t of ["yana", "yana bir marta", "davay yana"]) expect([t, againRequest(t)?.sure]).toEqual([t, false]);
  });
  it("leaves ordinary talk alone", () => {
    for (const t of ["yana yutqazding", "yana kechikding", "derazani ochib tashla", "eshikni och", "kecha yana o'ynadik", "yana o'ynamayman", "yana futbol o'ynaymizmi", "ha ochiq", "yana latifa ayt", "qasos olindi"]) expect([t, againRequest(t)]).toEqual([t, null]);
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
