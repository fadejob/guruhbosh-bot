import { describe, it, expect, beforeAll, vi } from "vitest";

beforeAll(() => {
  process.env.TELEGRAM_BOT_TOKEN ??= "123456:test-token-for-the-tests";
  process.env.DATABASE_URL ??= "postgresql://x:y@localhost:5432/db";
  process.env.GROQ_API_KEYS = "k1,k2,k3";
  process.env.GEMINI_API_KEYS = "g1,g2";
});

describe("groq key rotation", () => {
  it("cycles through keys and skips resting ones", async () => {
    const { pickKey, restKey } = await import("../src/modules/ai/mistral");
    const keys = ["k1", "k2", "k3"];
    const seen = new Set([pickKey(keys), pickKey(keys), pickKey(keys)]);
    expect(seen.size).toBe(3);
    restKey("k1", 60_000);
    restKey("k2", 60_000);
    for (let i = 0; i < 4; i++) expect(pickKey(keys)).toBe("k3");
    restKey("k3", 60_000);
    expect(pickKey(keys)).toBeNull();
    expect(pickKey(keys, Date.now() + 61_000)).not.toBeNull();
    restKey("k1", 60_000, "model-a"); // one model's spent quota leaves the key usable for the others
    expect(pickKey(["k1"], Date.now(), "model-a")).toBeNull();
    expect(pickKey(["k1"], Date.now(), "model-b")).toBe("k1");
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

describe("Gemini with Groq behind it", () => {
  const answer = (text: string) => new Response(JSON.stringify({ model: "m", choices: [{ message: { content: JSON.stringify({ text }) } }] }), { status: 200 });
  const run = async (gemini: () => Response | Promise<Response>) => {
    const { aiBanter, ShortText } = await import("../src/modules/ai/schemas");
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string, o: { body: string }) => {
      const where = url.includes("generativelanguage") ? "gemini" : "groq";
      asked.push(where === "gemini" && /lite/.test(JSON.parse(o.body).model) ? "light" : where);
      return where === "gemini" ? gemini() : answer("groqdan");
    });
    try {
      return { text: (await aiBanter(ShortText, [{ role: "user", content: "x" }])).data.text, asked };
    } finally {
      vi.unstubAllGlobals();
    }
  };
  it("lets Gemini speak first and never waits for a busy one", async () => {
    expect(await run(() => answer("geminidan"))).toEqual({ text: "geminidan", asked: ["gemini"] });
    expect(await run(() => new Response("busy", { status: 503 }))).toEqual({ text: "groqdan", asked: ["gemini", "gemini", "light", "light", "groq"] });
    expect((await run(() => Promise.reject(new Error("timeout")))).text).toBe("groqdan");
  });
  it("skips keys that have no free tier", async () => {
    let n = 0;
    expect(await run(() => (n++ ? answer("ikkinchi kalit") : new Response("no free tier", { status: 403 })))).toEqual({ text: "ikkinchi kalit", asked: ["gemini", "gemini"] });
    expect(await run(() => new Response("no free tier", { status: 403 }))).toEqual({ text: "groqdan", asked: ["gemini", "light", "light", "groq"] }); // the first key still rests, for the big model only
    expect(await run(() => answer("yo'q"))).toEqual({ text: "groqdan", asked: ["groq"] });
  });
});
