import { describe, expect, it } from "vitest";
import { makeSession, passwordOk, SESSION_SEC, sessionOk } from "../src/modules/admin/auth";
import { LIMITS, readLimits, SWITCHES } from "../src/modules/admin/limits";
import { cleanText, MAX_TEXT } from "../src/modules/admin/memories";

describe("panel sign-in", () => {
  it("accepts only the real password", () => {
    expect(passwordOk("sir", "sir")).toBe(true);
    expect(passwordOk("sir ", "sir")).toBe(false);
    expect(passwordOk("", undefined)).toBe(false);
    expect(passwordOk("", "")).toBe(false);
  });
  it("trusts its own cookie until it runs out, and never the password itself", () => {
    const now = 1_800_000_000_000;
    const cookie = makeSession("sir", now);
    expect(cookie).not.toContain("sir");
    expect(sessionOk(cookie, "sir", now)).toBe(true);
    expect(sessionOk(cookie, "sir", now + (SESSION_SEC + 1) * 1000)).toBe(false);
    expect(sessionOk(cookie, "boshqa", now)).toBe(false);
    const [exp, sig] = cookie.split(".");
    expect(sessionOk(`${Number(exp) + 999}.${sig}`, "sir", now)).toBe(false);
    for (const bad of [undefined, "", "sir", "x.y", `${exp}.`]) expect(sessionOk(bad, "sir", now)).toBe(false);
  });
});

describe("limits form", () => {
  const good: Record<string, string> = { ...Object.fromEntries(Object.entries(LIMITS).map(([k, l]) => [k, String(l.max)])), autoJokes: "on" };
  const read = (over: Record<string, string> = {}) => readLimits((k) => ({ ...good, ...over })[k]);
  it("reads numbers and switches", () => {
    const r = read()!;
    expect(r.userPerMinute).toBe(LIMITS.userPerMinute.max);
    expect(r.autoJokes).toBe(true);
    expect(r.gamesEnabled).toBe(false);
    expect(Object.keys(r).sort()).toEqual([...Object.keys(LIMITS), ...Object.keys(SWITCHES)].sort());
  });
  it("refuses what is empty, not a number or out of range", () => {
    for (const v of ["", "abc", "-1", "1.5", "0", "31", "1e1"]) expect(read({ userPerMinute: v })).toBeNull();
  });
});

describe("memory text", () => {
  it("is trimmed, cut and cleaned of secrets", () => {
    expect(cleanText("  Aziz   choyni\nyaxshi ko'radi ")).toBe("Aziz choyni yaxshi ko'radi");
    expect(cleanText("ab")).toBeNull();
    expect(cleanText(null)).toBeNull();
    expect(cleanText("x".repeat(900))).toHaveLength(MAX_TEXT);
    expect(cleanText("raqami +998901234567")).not.toContain("998");
  });
});
