import { describe, expect, it } from "vitest";
import { readTime, showTime } from "../src/modules/admin/control";
import { isPaused } from "../src/modules/admin/settings";
import { chatOpen } from "../src/modules/scheduler/plan";

const TZ = "Asia/Tashkent";
const at = (hm: string) => new Date(`2026-12-23T${hm}+05:00`);

describe("panel: Zarda's hours", () => {
  it("reads and shows times", () => {
    expect(readTime("18:00")).toBe(1080);
    expect(readTime("9:05")).toBe(545);
    expect(readTime("24:00")).toBeNull();
    expect(readTime("abc")).toBeNull();
    expect(showTime(1410)).toBe("23:30");
    expect(showTime(545)).toBe("09:05");
  });
  it("uses the group's hours, also past midnight and all day", () => {
    expect(chatOpen(at("10:00:00"), TZ, 9 * 60, 13 * 60)).toBe(true);
    expect(chatOpen(at("13:00:00"), TZ, 9 * 60, 13 * 60)).toBe(false);
    expect(chatOpen(at("23:30:00"), TZ, 20 * 60, 2 * 60)).toBe(true);
    expect(chatOpen(at("01:59:00"), TZ, 20 * 60, 2 * 60)).toBe(true);
    expect(chatOpen(at("02:00:00"), TZ, 20 * 60, 2 * 60)).toBe(false);
    expect(chatOpen(at("12:00:00"), TZ, 600, 600)).toBe(true);
  });
  it("is switched off until the set time only", () => {
    const now = at("12:00:00");
    expect(isPaused({ pausedUntil: null }, now)).toBe(false);
    expect(isPaused({ pausedUntil: at("15:00:00") }, now)).toBe(true);
    expect(isPaused({ pausedUntil: at("11:00:00") }, now)).toBe(false);
  });
});
