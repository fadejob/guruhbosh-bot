import { describe, expect, it } from "vitest";
import { gameTimes, pairUp, peopleScores, quotaFor, stateAt, zardaTeam, BOT_ACCURACY } from "../src/modules/zakovat/rules";
import { fromBank, sound, type SourceText } from "../src/modules/zakovat/questions";
import { resultsHtml } from "../src/modules/zakovat/game";
import { zakovatWeekDay, localMidnight } from "../src/modules/scheduler/plan";

const tz = "Asia/Tashkent";
const local = (iso: string) => new Date(`${iso}+05:00`);

describe("zakovat week", () => {
  it("is open all Sunday, results on Monday 14:00", () => {
    for (const now of [local("2026-12-23T10:00:00"), local("2026-12-26T21:00:00"), local("2026-12-27T00:00:00"), local("2026-12-27T23:59:00")]) {
      const t = gameTimes(now, tz);
      expect(t.opensAt.toISOString()).toBe(local("2026-12-27T00:00:00").toISOString());
      expect(t.closesAt.toISOString()).toBe(local("2026-12-28T00:00:00").toISOString());
      expect(t.resultsAt.toISOString()).toBe(local("2026-12-28T14:00:00").toISOString());
    }
    const t = gameTimes(local("2026-12-27T12:00:00"), tz);
    expect(stateAt(t, local("2026-12-26T23:59:00"))).toBe("soon");
    expect(stateAt(t, local("2026-12-27T12:00:00"))).toBe("open");
    expect(stateAt(t, local("2026-12-28T00:00:00"))).toBe("closed");
  });
  it("plans the questions on Saturday, the opening on Sunday, the results on Monday", () => {
    expect(zakovatWeekDay(local("2026-12-26T08:00:00"), tz)).toEqual([{ kind: "zakovat_prepare", runAt: local("2026-12-26T21:00:00") }]);
    expect(zakovatWeekDay(local("2026-12-27T01:00:00"), tz)).toEqual([{ kind: "zakovat_open", runAt: local("2026-12-27T09:00:00") }]);
    expect(zakovatWeekDay(local("2026-12-28T15:30:00"), tz)[0].kind).toBe("zakovat_results"); // late: runs at once
    expect(zakovatWeekDay(local("2026-12-28T15:30:00"), tz)[0].runAt.getTime()).toBe(local("2026-12-28T15:30:00").getTime());
    expect(zakovatWeekDay(local("2026-12-24T12:00:00"), tz)).toEqual([]);
    expect(localMidnight(local("2026-12-27T05:00:00"), tz).getTime()).toBe(local("2026-12-27T00:00:00").getTime());
  });
  it("three questions from every two texts, shared out between the members", () => {
    expect(pairUp([1, 2, 3, 4, 5]).map((p) => p.questions)).toEqual([3, 3, 2]);
    expect(quotaFor(20, 7)).toBe(3);
    expect(quotaFor(12, 3)).toBe(4);
    expect(quotaFor(5, 0)).toBe(5);
  });
  it("Zarda's team: one bot per member, 20-70% sure, the same answers every time", () => {
    const a = zardaTeam(15, 6, 42);
    expect(a.accuracy).toHaveLength(6);
    for (const x of a.accuracy) expect(x >= BOT_ACCURACY[0] && x <= BOT_ACCURACY[1]).toBe(true);
    expect(zardaTeam(15, 6, 42)).toEqual(a);
    let right = 0;
    for (let s = 1; s <= 400; s++) right += zardaTeam(20, 5, s).right.filter(Boolean).length;
    const share = right / (400 * 20);
    expect(share > 0.38 && share < 0.52).toBe(true); // 45% on average
  });
  it("scores the people: unanswered or wrong is no point", () => {
    const rows = peopleScores([
      { userId: 1n, choice: 2, correct: 2 },
      { userId: 1n, choice: null, correct: 0 },
      { userId: 2n, choice: 1, correct: 1 },
      { userId: 2n, choice: 3, correct: 3 },
      { userId: null, choice: null, correct: 1 },
    ]);
    expect(rows).toEqual([{ userId: 2n, right: 2, played: 2 }, { userId: 1n, right: 1, played: 2 }]);
  });
});

describe("zakovat questions", () => {
  const text = (key: string, n: number): SourceText => ({
    key, title: key, body: "", lesson: null,
    bank: Array.from({ length: n }, (_, i) => ({ q: `${key} savoli raqam ${i + 1}, nima uchun shunday?`, o: [`to'g'ri ${i}`, `xato a${i}`, `xato b${i}`, `xato c${i}`] })),
  });
  it("takes the ready questions, one from each text first; the AI is not asked when they are enough", () => {
    const got = fromBank([text("a", 2), text("b", 2)], 3);
    expect(got).toHaveLength(3);
    expect(new Set(got.slice(0, 2).map((d) => d.textKeys[0]))).toEqual(new Set(["a", "b"]));
    expect(fromBank([text("a", 2), text("b", 0)], 3)).toHaveLength(2); // only what is there: the AI writes the rest
  });
  it("refuses broken questions", () => {
    expect(sound({ question: "Nega shunday bo'lgan, o'ylab ko'ring?", options: ["a", "b", "c", "d"] })).toBe(true);
    expect(sound({ question: "Nega shunday bo'lgan, o'ylab ko'ring?", options: ["a", "a", "c", "d"] })).toBe(false);
    expect(sound({ question: "Nega shunday bo'lgan, o'ylab ko'ring?", options: ["a", "b", "c", "Hammasi to'g'ri"] })).toBe(false);
    expect(sound({ question: "Nega?", options: ["a", "b", "c", "d"] })).toBe(false);
  });
  it("results fit in one message and never print HTML from the questions", () => {
    const html = resultsHtml({
      people: 7, zarda: 9, total: 60, played: 50, players: 6,
      rows: [{ name: "Ali", right: 3, played: 4 }],
      answers: Array.from({ length: 60 }, (_, i) => ({ n: i + 1, question: `<b>${"uzun savol ".repeat(20)}</b>`, answer: "javob" })),
    });
    expect(html.length).toBeLessThan(4096);
    expect(html).toContain("Zarda jamoasi");
    expect(html).toContain("+69 ball");
    expect(html).not.toContain("<b>uzun");
  });
});
