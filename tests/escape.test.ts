import { describe, expect, it } from "vitest";
import { closeAsk, openAsk, orionPrompt, plainAnswer, putQuestion, readAnswer, wantsHelp } from "../src/modules/arcade/escape/orion";
import { HINTS } from "../src/modules/arcade/escape/story";
import { RECOVERY_MS, current, escape, packScore, ringsRight, scoreOf, signalRight, unpackScore, type EscapeState, type EscapeView } from "../src/modules/arcade/rules/escape";

const seats = [{ id: "1", name: "Ali" }, { id: "2", name: "Vali" }];
const T0 = 1_000_000;
const start = () => escape.start(structuredClone(seats), T0);
const act = (s: EscapeState, uid: string, a: Record<string, unknown>, at = T0 + 1000) => escape.act(s, uid, a, at);

const NET = [[0, 1, 2, 0], [1, 2, 2, 0], [2, 2, 1, 90], [3, 3, 2, 180], [4, 3, 3, 90]];
function archive(s: EscapeState) {
  act(s, "1", { type: "take", id: "lens" });
  act(s, "1", { type: "move", id: "folder" });
  act(s, "2", { type: "globe", lon: 75 });
  act(s, "2", { type: "move", id: "frame" });
  for (const id of ["map_a", "map_b", "map_c"]) act(s, "1", { type: "take", id });
  for (const [id, x] of [["map_a", 520], ["map_b", 1085], ["map_c", 1675]]) act(s, "1", { type: "piece", id, x: Number(x) + 20, y: 700, r: 352, end: true });
  [0, 7, 6].forEach((n, i) => act(s, "2", { type: "ring", i, n, end: true }));
  act(s, "1", { type: "take", id: "key" });
  act(s, "2", { type: "take", id: "blueprint" });
}
function workshop(s: EscapeState) {
  act(s, "1", { type: "go", room: "workshop" });
  act(s, "1", { type: "use", item: "key", on: "cabinet" });
  act(s, "1", { type: "take", id: "cables" });
  for (const [id, x, y, r] of NET) act(s, "1", { type: "cable", id, x, y, r });
  act(s, "2", { type: "power" });
}
const dome = (s: EscapeState) => (act(s, "1", { type: "use", item: "map", on: "telescope" }), act(s, "1", { type: "sky", x: s.sky.x + 0.01, y: s.sky.y, z: 2.45, f: s.sky.focus - 0.03 }));
const control = (s: EscapeState) => (act(s, "2", { type: "tune", f: 91.75 }), act(s, "2", { type: "morse", press: [150, 500, 120, 210, 610], gaps: [200, 200, 300, 400] }));
function exit(s: EscapeState, at = T0 + 60_000) {
  act(s, "1", { type: "use", item: "key", on: "exit" }, at);
  act(s, "1", { type: "wheel", deg: 180 }, at);
  act(s, "2", { type: "lever", v: 1 }, at);
}

describe("escape room", () => {
  it("is solved from the first drawer to the open door, by two people", () => {
    const s = start();
    archive(s);
    expect(s.items.sort()).toEqual(["blueprint", "key", "lens", "map"]);
    act(s, "1", { type: "lens", x: 1300, y: 1080 });
    expect(escape.view(s, "2")).toMatchObject({ secret: expect.stringContaining("yarim oy") });
    workshop(s);
    expect(s.chat.map((c) => c.by)).toEqual(["orion", "orion"]);
    dome(s);
    act(s, "2", { type: "use", item: "lens", on: "atlas" });
    control(s);
    expect(escape.winners(s)).toBeNull();
    exit(s, T0 + 5 * 60_000);
    expect(escape.winners(s)).toEqual(["1", "2"]);
    expect(scoreOf(s)!.total).toBe(1000);
    expect(unpackScore(escape.score!(s, "1"))).toEqual({ total: 1000, left: 17 * 60, hints: 0 });
  });

  it("opens nothing before its time", () => {
    const s = start();
    for (const a of [{ type: "take", id: "map_a" }, { type: "take", id: "key" }, { type: "go", room: "workshop" }, { type: "sky", x: 0.5, y: 0.5, z: 2, f: 0.5 }, { type: "tune", f: 91.7 }, { type: "morse", press: [], gaps: [] }, { type: "wheel", deg: 180 }, { type: "lever", v: 1 }, { type: "power" }, { type: "globe", lon: 0 }]) expect(() => act(s, "1", a), JSON.stringify(a)).toThrow();
    archive(s);
    expect(() => act(s, "1", { type: "use", item: "key", on: "exit" })).toThrow();
    expect(() => act(s, "1", { type: "use", item: "lens", on: "cabinet" })).toThrow(/Lupa/);
    expect(() => act(s, "1", { type: "use", item: "key", on: "map" })).toThrow(/birikmaydi/);
    expect(() => act(s, "3", { type: "power" })).toThrow();
  });

  it("starts unsolved every time", () => {
    for (let i = 0; i < 300; i++) {
      const s = start();
      expect(ringsRight(s.rings)).toBe(false);
      expect(s.sky.stars).toHaveLength(12);
      expect(s.sky.stars.every(([x, y]) => x > 0 && x < 1.5 && y > 0 && y < 1)).toBe(true);
    }
  });

  it("finds the fault in a wrong net and charges it once", () => {
    const s = start();
    archive(s);
    act(s, "1", { type: "use", item: "key", on: "cabinet" });
    act(s, "1", { type: "take", id: "cables" });
    for (const [id, x, y, r] of NET) act(s, "1", { type: "cable", id, x, y, r: id === 1 ? 180 : r });
    act(s, "1", { type: "power" });
    act(s, "2", { type: "power" });
    expect(s.fails).toBe(1);
    expect(s.short!.dead).toEqual(["radio"]);
    expect(s.short!.bad).toContainEqual([2, 2]);
    expect(() => act(s, "1", { type: "cable", id: 0, x: 2, y: 2, r: 0 })).toThrow(/band/);
    act(s, "1", { type: "cable", id: 1, x: 2, y: 2, r: 0 });
    act(s, "1", { type: "power" });
    expect(s.flags).toContain("power");
  });

  it("knows the current and the signal", () => {
    expect(current([])).toEqual({ bad: [], dead: ["radio", "telescope", "door"] });
    expect(signalRight([100, 600, 100, 100, 600], [100, 100, 100, 100])).toBe(true);
    expect(signalRight([600, 600, 100, 100, 600], [100, 100, 100, 100])).toBe(false);
    expect(signalRight([100, 600, 100, 100], [100, 100, 100])).toBe(false);
  });

  it("lets only one person hold a thing, and only for a while", () => {
    const s = start();
    act(s, "1", { type: "hold", id: "ring1" });
    expect(() => act(s, "2", { type: "ring", i: 1, n: 3 })).toThrow(/Ali/);
    act(s, "2", { type: "ring", i: 1, n: 3 }, T0 + 20_000);
    act(s, "2", { type: "look", spot: null }, T0 + 20_000);
    act(s, "1", { type: "ring", i: 1, n: 4 }, T0 + 20_100);
  });

  it("goes on without the ranking when the time is over", () => {
    const s = start();
    archive(s);
    escape.tick(s, s.deadline);
    expect(escape.winners(s)).toBeNull();
    expect(s.recovery).toBe(true);
    workshop(s);
    dome(s);
    control(s);
    exit(s, s.deadline - 1);
    expect(escape.winners(s)).toEqual([]);
    expect(escape.score!(s, "1")).toBe(0);
    const late = start();
    escape.tick(late, late.deadline);
    expect(late.deadline).toBeGreaterThan(T0 + RECOVERY_MS);
    act(late, "1", { type: "vote", on: true });
    expect(escape.winners(late)).toBeNull();
    act(late, "2", { type: "vote", on: true });
    expect(escape.winners(late)).toEqual([]);
  });

  it("ranks by points, then time, then hints", () => {
    const x = { base: 0, time: 0, bonus: 0, clean: 0, exact: 0, hints: 0 };
    const list = [{ total: 900, left: 100, used: 3 }, { total: 900, left: 101, used: 5 }, { total: 901, left: 0, used: 9 }, { total: 900, left: 100, used: 2 }].map((v) => packScore({ ...x, ...v }));
    expect([...list].sort((a, b) => b - a)).toEqual([list[2], list[1], list[3], list[0]]);
  });

  it("never sends an answer before it is earned", () => {
    const s = start();
    const early = JSON.stringify(escape.view(s, "1"));
    for (const x of ["91.7", "Eski kuzatuv", "Direktor", "sky\":{", HINTS.archive[2].text]) expect(early).not.toContain(x);
    archive(s);
    workshop(s);
    const v = escape.view(s, "1") as EscapeView;
    expect(Object.keys(v.sky!).sort()).toEqual(["focus", "seed", "stars"]);
    expect(v.freq).toBeNull();
    expect(v.signal).toBeNull();
  });
});

describe("ORION", () => {
  const awake = () => {
    const s = start();
    archive(s);
    workshop(s);
    return s;
  };
  it("sleeps until the current is back", () => {
    expect(() => openAsk(start(), "1", "Salom", T0)).toThrow(/tok yo'q/);
  });
  it("is not told what is ahead, and gets a hint only for a call for help", () => {
    const s = awake();
    const chat = openAsk(s, "1", "Salom, kimsiz?", T0);
    expect(chat.hint).toBeNull();
    const text = JSON.stringify(orionPrompt(chat));
    for (const x of ["91.7", "retikl", "g'ildirak", "qisqa, uzun", "Direktorning so'nggi"]) expect(text).not.toContain(x);
    const help = openAsk(s, "1", "Nima qilishim kerak, yordam ber", T0);
    expect(help.hint).toMatchObject({ level: 1, text: HINTS.dome[0].text });
    expect(JSON.stringify(orionPrompt(help))).not.toContain(HINTS.dome[2].text);
    expect(["Qanday ochiladi?", "ishora ber", "qayerdan topamiz"].every(wantsHelp)).toBe(true);
    expect(["Siz kimsiz?", "Bu yerda necha kishi ishlagan?"].some(wantsHelp)).toBe(false);
  });
  it("cannot invent numbers, and only the server charges a hint", () => {
    const s = awake();
    const a = openAsk(s, "1", "yordam bering", T0);
    expect(readAnswer({ reply: "Kod 4815, tering", hint_level: "none" }, a)).toBeNull();
    expect(readAnswer({ reply: "Radio 91.7 da" }, a)).toBeNull();
    expect(readAnswer({ reply: "" }, a)).toBeNull();
    const answer = readAnswer({ reply: "Arxivdagi yulduz xaritasini eslang.", hint_level: "3", suggested_action: "exit" }, a)!;
    expect(answer).toMatchObject({ hint: 1, spot: "telescope" });
    putQuestion(s, "1", a, T0);
    expect(() => openAsk(s, "2", "men ham", T0 + 10)).toThrow(/yozyapti/);
    closeAsk(s, a, answer);
    expect(s.hints.dome).toBe(1);
    closeAsk(s, a, answer); // the same hint twice is paid once
    expect(s.hints.dome).toBe(1);
    expect(readAnswer({ reply: "Salom, mehmon.", hint_level: "2", suggested_action: "exit" }, openAsk(s, "1", "Salom", T0))).toMatchObject({ hint: 0, spot: null });
  });
  it("still answers without any AI", () => {
    const s = awake();
    expect(plainAnswer(openAsk(s, "1", "Salom!", T0)).text).toMatch(/Salom/);
    expect(plainAnswer(openAsk(s, "1", "maslahat bering", T0)).hint).toBe(1);
    expect(plainAnswer(openAsk(s, "1", "blablabla", T0)).text.length).toBeGreaterThan(10);
  });
});
