import { describe, expect, it } from "vitest";
import { TURN_MS, STEP_MS, hopsBetween, nextFree, spinMs, LAND_MS } from "../src/modules/zakovat/view";
import { angleAt, arrowAt, cubicBezier, pushMs, sectorAt, spinEase, spinTarget, type Push } from "../src/play/spin";

describe("zakovat spinning top", () => {
  it("eases in and out: slow start, slow end, never backwards", () => {
    expect(spinEase(0)).toBe(0);
    expect(spinEase(1)).toBe(1);
    expect(spinEase(0.05)).toBeLessThan(0.05); // the push starts slowly
    expect(1 - spinEase(0.9)).toBeLessThan(0.02); // and the last tenth crawls
    let last = 0;
    for (let x = 0; x <= 1; x += 0.01) {
      const y = spinEase(x);
      expect(y).toBeGreaterThanOrEqual(last - 1e-9);
      last = y;
    }
    expect(cubicBezier(0, 0, 1, 1)(0.3)).toBeCloseTo(0.3, 5);
  });
  it("stops on the middle of the sector asked for, always turning forward", () => {
    for (const from of [0, 17, 359, 1234]) {
      const to = spinTarget(from, 12, 20);
      expect(to).toBeGreaterThan(from + 5 * 360);
      expect(sectorAt(to, 20)).toBe(12);
      expect(sectorAt(angleAt(from, to, TURN_MS), 20)).toBe(12);
    }
  });
  it("moves on clockwise past played sectors to the first free one", () => {
    const taken = new Set([5, 6, 7, 20]);
    expect(nextFree(5, 20, taken)).toBe(8);
    expect(nextFree(20, 20, taken)).toBe(1); // past the last sector back to the first
    expect(nextFree(3, 20, taken)).toBe(3);
    expect(nextFree(1, 3, new Set([1, 2, 3]))).toBeNull();
    expect(hopsBetween(5, 8, 20)).toBe(3);
    expect(hopsBetween(20, 1, 20)).toBe(1);
    const p: Push = { from: 0, to: spinTarget(0, 5, 20), stopAt: 5, n: 8, hops: 3, total: 20 };
    expect(sectorAt(arrowAt(p, TURN_MS), 20)).toBe(5);
    expect(sectorAt(arrowAt(p, TURN_MS + STEP_MS), 20)).toBe(6);
    expect(sectorAt(arrowAt(p, pushMs(p)), 20)).toBe(8);
    expect(spinMs(3)).toBe(TURN_MS + 3 * STEP_MS + LAND_MS); // the server starts the 45 seconds after all of it
  });
});

import { zakovatTextCount, zakovatTextDay, localMidnight } from "../src/modules/scheduler/plan";
import { pickText, zakovatTextHtml } from "../src/modules/zakovat/texts";

describe("zakovat daily texts", () => {
  const tz = "Asia/Tashkent";
  const at = (iso: string) => new Date(iso); // 05:00 UTC = 10:00 in Tashkent
  it("one a day, sometimes two, never on Sunday; Saturday evens the week out", () => {
    const wed = at("2026-12-23T03:00:00Z");
    expect(zakovatTextCount(wed, tz, 3, () => 0.9)).toBe(1);
    expect(zakovatTextCount(wed, tz, 3, () => 0.1)).toBe(2);
    expect(zakovatTextCount(at("2026-12-27T03:00:00Z"), tz, 5)).toBe(0); // Sunday
    expect(zakovatTextCount(at("2026-12-26T03:00:00Z"), tz, 7)).toBe(1); // Saturday: 7 + 1
    expect(zakovatTextCount(at("2026-12-26T03:00:00Z"), tz, 6)).toBe(2); // Saturday: 6 + 2
  });
  it("posts in the day windows, at most two", () => {
    const morning = at("2026-12-23T02:00:00Z"); // 07:00 local
    const day = localMidnight(morning, tz).getTime();
    for (const count of [1, 2]) {
      const plan = zakovatTextDay(morning, tz, count, Math.random);
      expect(plan).toHaveLength(count);
      for (const e of plan) {
        const h = (e.runAt.getTime() - day) / 3_600_000;
        expect(h >= 9 && h < 17).toBe(true);
      }
    }
    expect(zakovatTextDay(at("2026-12-23T13:00:00Z"), tz, 2)).toHaveLength(0); // 18:00 local: the day's windows are over
  });
  it("never repeats a text and changes direction when it can", () => {
    const free = [{ id: 1n, direction: "A" }, { id: 2n, direction: "B" }];
    expect(pickText(free, "A", () => 0)?.id).toBe(2n);
    expect(pickText([free[0]], "A")?.id).toBe(1n);
    expect(pickText([], null)).toBeNull();
    expect(zakovatTextHtml({ direction: "Tarix", title: "<b>", body: "x & y", lesson: null })).toContain("&lt;b&gt;");
  });
});

import { SUNDAY_ANGLES, WEEK_ANGLES, verdictKind } from "../src/modules/zakovat/banter";
import { EVENING, zakovatBanterDay } from "../src/modules/scheduler/plan";

describe("zarda about zakovat", () => {
  it("one line a day in the evening", () => {
    const tz = "Asia/Tashkent";
    const morning = new Date("2026-12-23T03:00:00Z");
    const day = localMidnight(morning, tz).getTime();
    const plan = zakovatBanterDay(morning, tz);
    expect(plan).toHaveLength(1);
    const h = (plan[0].runAt.getTime() - day) / 3_600_000;
    expect(h >= EVENING[0] && h < EVENING[1]).toBe(true);
  });
  it("its word on the result fits the result", () => {
    expect(verdictKind({ people: 0, zarda: 5, played: 0 })).toBe("empty");
    expect(verdictKind({ people: 4, zarda: 4, played: 9 })).toBe("draw");
    expect(verdictKind({ people: 3, zarda: 6, played: 9 })).toBe("won");
    expect(verdictKind({ people: 7, zarda: 6, played: 9 })).toBe("lost");
  });
  it("has angles that need nobody named, for a group with no one to call out", () => {
    for (const angles of [WEEK_ANGLES, SUNDAY_ANGLES]) expect(angles.some((a) => !a.includes("named person"))).toBe(true);
  });
});
