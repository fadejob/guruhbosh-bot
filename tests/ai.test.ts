import { describe, it, expect, beforeAll } from "vitest";

beforeAll(() => {
  process.env.TELEGRAM_BOT_TOKEN ??= "123:test";
  process.env.DATABASE_URL ??= "postgresql://x:y@localhost:5432/db";
  process.env.GROQ_API_KEYS = "k1,k2,k3";
});

describe("groq key rotation", () => {
  it("cycles through keys and skips resting ones", async () => {
    const { pickGroqKey, restGroqKey } = await import("../src/modules/ai/mistral");
    const keys = ["k1", "k2", "k3"];
    const seen = new Set([pickGroqKey(keys), pickGroqKey(keys), pickGroqKey(keys)]);
    expect(seen.size).toBe(3);
    restGroqKey("k1", 60_000);
    restGroqKey("k2", 60_000);
    for (let i = 0; i < 4; i++) expect(pickGroqKey(keys)).toBe("k3");
    restGroqKey("k3", 60_000);
    expect(pickGroqKey(keys)).toBeNull();
    expect(pickGroqKey(keys, Date.now() + 61_000)).not.toBeNull();
    restGroqKey("k1", 60_000, "model-a"); // one model's spent quota leaves the key usable for the others
    expect(pickGroqKey(["k1"], Date.now(), "model-a")).toBeNull();
    expect(pickGroqKey(["k1"], Date.now(), "model-b")).toBe("k1");
  });
});

describe("local embeddings", () => {
  it("ranks lexically related text higher", async () => {
    const { localEmbed } = await import("../src/modules/context/../ai/mistral");
    const { cosine } = await import("../src/modules/context/memory");
    const q = localEmbed("Bobur yana futbolga kechikdi");
    const related = localEmbed("Bobur futbolni yaxshi ko'radi, lekin doim kechikadi");
    const unrelated = localEmbed("Ilyos osh pishirishni o'rganmoqchi");
    expect(cosine(q, related)).toBeGreaterThan(cosine(q, unrelated));
    expect(cosine(q, related)).toBeGreaterThan(0.12);
    expect(localEmbed("salom").length).toBe(1024);
  });
});

describe("shrinkMessages", () => {
  it("trims only the longest text message, keeping its tail", async () => {
    const { shrinkMessages } = await import("../src/modules/ai/mistral");
    const long = "a".repeat(100) + "TAIL";
    const out = shrinkMessages([{ role: "system", content: "short" }, { role: "user", content: long }]);
    expect(out[0].content).toBe("short");
    expect((out[1].content as string).length).toBeLessThan(long.length);
    expect((out[1].content as string).endsWith("TAIL")).toBe(true);
  });
});
