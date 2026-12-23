import { existsSync, readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CASES, CASE_IDS, type CaseId } from "../src/modules/arcade/cases/covers";
import { interviewPrompt, plainReply, readReply } from "../src/modules/arcade/cases/interview";
import { roomPoints } from "../src/modules/arcade/scores";
import { STORY, closeTurn, detective, openTurn, scoreOf, type DetectiveState, type DetectiveView } from "../src/modules/arcade/rules/detective";

const store = <T,>(s: T): T => JSON.parse(JSON.stringify(s));
const T0 = 1_000_000;
const start = (n = 2, id: CaseId = "blue-compass") => detective.start(Array.from({ length: n }, (_, i) => ({ id: `${i + 1}`, name: `P${i + 1}` })), T0, id);
const act = (s: DetectiveState, uid: string, a: Record<string, unknown>, at = T0 + 1000) => detective.act(s, uid, a, at);
const view = (s: DetectiveState, uid: string) => detective.view(s, uid) as DetectiveView;
const storyOf = (s: DetectiveState) => STORY[s.case];
const scene = (s: DetectiveState) => storyOf(s).evidence.filter((e) => e.spot).map((e) => e.id);
const inspect = (s: DetectiveState, uid: string, ...ids: string[]) => ids.forEach((id) => act(s, uid, { type: "inspect", id }));
/** One question, answered by the written lines instead of the AI. */
function ask(s: DetectiveState, uid: string, who: string, text: string, show?: string) {
  const t = openTurn(s, uid, { who, text, show }, T0 + 1000);
  const r = plainReply(t);
  closeTurn(s, uid, t, r, T0 + 1000);
  return r;
}
const answers = (s: DetectiveState, over: Record<string, string> = {}) => ({ type: "answer", answers: { ...Object.fromEntries(storyOf(s).verdict.map((q) => [q.id, q.right])), ...over }, proof: storyOf(s).proof.right[0] });
const greet = (s: DetectiveState, uid: string) => (inspect(s, uid, ...scene(s)), storyOf(s).suspects.forEach((x) => ask(s, uid, x.id, "salom")));
/** Everything a careful person can find: each fact is asked about with its own words, and evidence is shown where it opens something. */
function solve(s: DetectiveState, uid: string) {
  inspect(s, uid, ...scene(s));
  for (let round = 0; round < 8; round++) {
    for (const x of storyOf(s).suspects)
      for (const f of x.facts) {
        const p = s.progress[uid];
        if (p.heard.includes(f.id) || !(f.needs?.heard ?? []).every((id) => p.heard.includes(id))) continue;
        const show = f.needs?.shown?.find((id) => !p.shown[x.id]?.includes(id));
        if (show && !(show in p.seen)) continue;
        ask(s, uid, x.id, f.topics.join(" "), show);
      }
    for (const l of view(s, uid).me!.leads) inspect(s, uid, l.id);
  }
}

describe.each(CASE_IDS)("case %s", (id) => {
  const c = STORY[id];
  it("can be solved to the end within its questions", () => {
    const s = start(2, id);
    solve(s, "1");
    const me = view(s, "1").me!;
    expect(c.suspects.flatMap((x) => x.facts.map((f) => f.id)).filter((f) => !me.words.some((w) => w.id === f))).toEqual([]);
    expect(c.evidence.map((e) => e.id).filter((e) => !me.evidence.some((x) => x.id === e))).toEqual([]);
    expect(me.left).toBeGreaterThanOrEqual(5);
    for (const l of c.links) act(s, "1", { type: "link", a: l.pairs[0][0], b: l.pairs[0][1] });
    expect(view(s, "1").me!.links).toHaveLength(c.links.length);
    act(s, "1", answers(s));
    expect(scoreOf(s, "1").total).toBe(100);
  });
  it("refers only to things that exist and adds up to 100", () => {
    const ev = c.evidence.map((e) => e.id);
    const facts = c.suspects.flatMap((x) => x.facts.map((f) => f.id));
    expect(new Set([...ev, ...facts]).size).toBe(ev.length + facts.length);
    for (const l of c.links) for (const x of l.pairs.flat()) expect([...ev, ...facts], l.id).toContain(x);
    for (const e of c.evidence) for (const x of [...(e.needs?.seen ?? []), ...(e.needs?.heard ?? [])]) expect([...ev, ...facts], e.id).toContain(x);
    for (const x of c.proof.right) expect(ev).toContain(x);
    for (const q of c.verdict) expect(q.options.map((o) => o.id)).toContain(q.right);
    expect(c.verdict.reduce((n, q) => n + q.points, 0) + c.proof.points + c.linksCounted * c.linkPoints).toBe(100);
    expect(c.evidence.filter((e) => e.spot)).toHaveLength(3);
    for (const f of new Set(JSON.stringify([c, CASES[id]]).match(/\/play\/detective\/[^"]+/g))) expect(existsSync(`public${f}`), f).toBe(true);
  });
  it("sends the phone nothing that is still locked", () => {
    const s = start(2, id);
    const sent = () => JSON.stringify([view(s, "1"), view(s, "2"), view(s, "99")]);
    for (const e of c.evidence) expect(sent()).not.toContain(JSON.stringify(e.text).slice(1, -1));
    for (const e of c.evidence.filter((x) => !x.spot)) expect(sent()).not.toContain(e.image);
    for (const x of c.suspects) for (const t of [x.persona, x.cover, ...x.facts.map((f) => f.text)]) expect(sent()).not.toContain(JSON.stringify(t).slice(1, -1));
    solve(s, "1");
    act(s, "1", answers(s));
    for (const t of [c.truth.title, ...c.truth.text, c.truth.steps.at(-1)!.image, ...c.suspects.map((x) => x.persona)]) expect(sent()).not.toContain(JSON.stringify(t).slice(1, -1));
    expect(sent()).not.toContain('"right"');
    detective.tick(s, s.deadline);
    expect(view(s, "2").result!.truth).toEqual(c.truth);
  });
  it("tells the AI only what the suspect may say now", () => {
    const s = start(2, id);
    inspect(s, "1", ...scene(s));
    for (const x of c.suspects) {
      const prompt = interviewPrompt(openTurn(s, "1", { who: x.id, text: "kim aybdor?" }, T0)).map((m) => m.content).join("\n");
      for (const y of c.suspects) for (const f of y.facts) if (y !== x || f.needs) expect(prompt, f.id).not.toContain(f.text);
      for (const t of [...c.truth.text, ...c.hints.map((h) => h.text)]) expect(prompt).not.toContain(t);
      expect(x.facts.some((f) => !f.needs)).toBe(true);
    }
  });
});

describe("detective", () => {
  it("is for 2 to 5 people, asks everybody to be ready and runs on one clock", () => {
    expect([detective.min, detective.max, detective.bots, detective.ready]).toEqual([2, 5, false, true]);
    const s = start(5);
    expect(s.deadline - s.startAt).toBe(CASES["blue-compass"].minutes * 60_000);
    expect(s.seats.map((x) => view(s, x.id).deadline)).toEqual(Array(5).fill(s.deadline));
  });
  it("opens things step by step: scene, talk, evidence on the table", () => {
    const s = start();
    expect(() => ask(s, "1", "dilorom", "salom")).toThrow("voqea joyini");
    for (const id of ["key-register", "archive-door", "nope"]) expect(() => inspect(s, "1", id)).toThrow("hali ochilmagan");
    inspect(s, "1", ...scene(s));
    expect(() => ask(s, "1", "dilorom", "bu nima?", "key-register")).toThrow("sizda yo'q");
    expect(() => ask(s, "1", "zarda", "salom")).toThrow();
    expect(() => ask(s, "1", "dilorom", " ")).toThrow();
    expect(ask(s, "1", "rustam", "pardaga kim tegdi?").facts).toEqual([]); // he hides it
    expect(ask(s, "1", "rustam", "", "cctv-view").facts).toEqual(["r-curtain"]);
    expect(view(s, "1").me!.suspects[1].talk.at(-1)).toMatchObject({ q: "Bunga nima deysiz?", shown: "Kuzatuv kamerasi" });
    expect(() => act(s, "1", answers(s))).toThrow("hamma bilan");
  });
  it("the phone cannot write an answer itself", () => {
    const s = start();
    inspect(s, "1", ...scene(s));
    for (const type of ["question", "heard", "ask", "closeTurn"]) expect(() => act(s, "1", { type, who: "dilorom", text: "x", facts: ["d-card"] })).toThrow("Bunday harakat yo'q");
  });
  it("questions run out", () => {
    const s = start();
    greet(s, "1");
    for (let i = view(s, "1").me!.left; i > 0; i--) ask(s, "1", "aziz", "salom");
    expect(view(s, "1").me!.left).toBe(0);
    expect(() => ask(s, "1", "aziz", "salom")).toThrow("tugadi");
    expect(view(s, "2").me!.left).toBe(24);
  });
  it("reads the AI's answer with care", () => {
    const s = start();
    inspect(s, "1", ...scene(s));
    const t = openTurn(s, "1", { who: "aziz", text: "kimni ko'rdingiz?" }, T0);
    expect(readReply({ reply: "Bir ayolni ko'rdim.", mood: "nervous", facts: ["a-tray", "a-call", "d-card"] }, t)).toEqual({ text: "Bir ayolni ko'rdim.", mood: "nervous", facts: ["a-tray"] });
    expect(readReply({ reply: "18:16 da yo'lakda edi", mood: "?", facts: [] }, t)).toMatchObject({ mood: "calm", facts: ["a-tray"] }); // told, though not named
    expect(readReply({ reply: "19:47 da ko'rdim", facts: [] }, t)).toBeNull(); // an invented time
    for (const bad of [null, {}, { reply: "" }, { reply: "a".repeat(600) }]) expect(readReply(bad, t)).toBeNull();
  });
  it("keeps everybody's investigation apart, also after a reload", () => {
    let s = start(3);
    solve(s, "1");
    s = store(s);
    const other = view(s, "2").me!;
    expect([other.evidence, other.leads, other.links, other.words, other.verdict]).toEqual([[], [], [], [], null]);
    expect(view(s, "2").players[0]).toEqual({ id: "1", name: "P1", done: false, found: 8 });
    expect(view(s, "99").me).toBeNull();
  });
  it("a wrong pair costs points, a double tap does not", () => {
    const s = start();
    solve(s, "1");
    const link = (a: string, b: string) => (act(s, "1", { type: "link", a, b }), scoreOf(s, "1").links);
    expect(link("water-drops", "maintenance-report")).toBe(5);
    expect(link("maintenance-report", "water-drops")).toBe(5);
    expect(link("showcase", "cctv-view")).toBe(3);
    expect(link("cctv-view", "showcase")).toBe(3);
    expect(link("d-card", "archive-door")).toBe(8);
    expect(() => link("showcase", "showcase")).toThrow();
    expect(() => link("showcase", "constructor")).toThrow();
    const fresh = start();
    inspect(fresh, "1", ...scene(fresh));
    act(fresh, "1", { type: "link", a: "showcase", b: "cctv-view" });
    expect(scoreOf(fresh, "1").total).toBe(0);
    expect(() => act(fresh, "1", { type: "link", a: "showcase", b: "d-card" })).toThrow(); // never heard
  });
  it("lets a person risk an early conclusion, with evidence they really have", () => {
    const s = start();
    greet(s, "1");
    expect(view(s, "1").me!.stage).toBe(3);
    expect(() => act(s, "1", answers(s))).toThrow("Isbotlovchi");
    expect(() => act(s, "1", { ...answers(s, { who: "zarda" }), proof: "showcase" })).toThrow("Hamma savolga");
    act(s, "1", { ...answers(s, { why: "sell" }), proof: "showcase", score: 999 });
    expect(scoreOf(s, "1").total).toBe(65);
    expect(() => act(s, "1", answers(s))).toThrow("topshirilgan");
    expect(() => ask(s, "1", "aziz", "salom")).toThrow("topshirilgan");
  });
  it("takes the price of hints, once per tap", () => {
    const s = start();
    solve(s, "1");
    for (const n of [0, 0, 1, 2]) act(s, "1", { type: "hint", n });
    expect(() => act(s, "1", { type: "hint", n: 3 })).toThrow();
    act(s, "1", answers(s));
    expect(scoreOf(s, "1").total).toBe(90 - 19);
  });
  it("waits for everybody, then the better score wins and time breaks a tie", () => {
    const s = start(3);
    for (const id of ["1", "2", "3"]) solve(s, id);
    act(s, "1", answers(s), T0 + 60_000);
    act(s, "2", answers(s), T0 + 50_000);
    expect(detective.winners(s)).toBeNull();
    act(s, "3", answers(s, { who: "aziz" }), T0 + 20_000);
    expect(detective.winners(s)).toEqual(["2"]);
    expect(view(s, "1").result!.ranking.map((r) => r.id)).toEqual(["2", "1", "3"]);
    expect(detective.score!(s, "3")).toBe(60);
  });
  it("closes when the time is up; nothing handed in means no points for answers", () => {
    const s = start();
    solve(s, "1");
    act(s, "1", { type: "link", a: "water-drops", b: "maintenance-report" });
    expect(() => act(s, "1", answers(s), s.deadline)).toThrow("Vaqt tugadi");
    detective.tick(s, s.deadline);
    expect(detective.winners(s)).toEqual(["1"]);
    expect([scoreOf(s, "1").total, scoreOf(s, "2").total]).toEqual([5, 0]);
    const empty = start();
    detective.tick(empty, empty.deadline);
    expect(detective.winners(empty)).toEqual([]);
    expect([roomPoints("detective", false, true, 2, 2), roomPoints("detective", true, false, 2, 2), roomPoints("detective", false, false, 2, 2)]).toEqual([0, 25, 5]);
  });
  it("does not wait for somebody who has left the table", () => {
    const s = start();
    solve(s, "1");
    act(s, "1", answers(s));
    s.seats[1].missed = 99; // what leaveRoom does
    expect(detective.winners(s)).toEqual(["1"]);
  });
  it("the phone imports nothing that holds the solution", () => {
    for (const f of readdirSync("src/play", { recursive: true, encoding: "utf8" }).filter((x) => /\.tsx?$/.test(x))) {
      const code = readFileSync(`src/play/${f}`, "utf8");
      expect(code, f).not.toMatch(/import (?!type)[^;]*cases\/(?!covers")/);
      expect(code, f).not.toMatch(/import (?!type)[^;]*(rules\/escape|escape\/(story|orion))/);
      expect(code, f).not.toMatch(/import (?!type)[^;]*rules\/detective"/);
    }
  });
});
