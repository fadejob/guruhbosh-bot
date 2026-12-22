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
