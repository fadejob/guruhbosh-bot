import { describe, expect, it } from "vitest";
import { again } from "../src/lib/kv";

describe("again: a short fault must not lose a message", () => {
  it("tries the same work again and gives its result", async () => {
    let n = 0;
    expect(await again(async () => (++n < 3 ? Promise.reject(new Error("db")) : "ok"), 3, 1)).toBe("ok");
    expect(n).toBe(3);
  });
  it("gives the fault up to the caller after the last try", async () => {
    let n = 0;
    await expect(again(async () => (n++, Promise.reject(new Error("down"))), 3, 1)).rejects.toThrow("down");
    expect(n).toBe(3);
  });
});
