import { describe, it, expect } from "vitest";
import { fold, stem, toCyrillic, wordMatches } from "../src/lib/uzbek";
import { isFunnyClip, isVideoRequest, parseChannelHtml, queryWords, scoreVideo, type ChannelVideo } from "../src/modules/videos/search";
import { TOPICS, detectTopics, topicById } from "../src/modules/videos/topics";
import { pickTopic } from "../src/modules/videos/videos";
import { ASK_MAX, ASK_MIN, askAt, AUTO_MAX, AUTO_MIN, localMidnight, nextAutoAt, quizDay } from "../src/modules/scheduler/plan";
import { pickAutoKind } from "../src/modules/scheduler/auto";
import { quizTextHtml, resultsHtml, scoreboard, shuffleOptions, type ResultQuestion } from "../src/modules/quiz/quiz";
import { classify, treatment } from "../src/modules/emotion/emotion";
import { reactionScore, textFeedback } from "../src/modules/emotion/feedback";
import { humanize } from "../src/modules/moderation/moderation";
import { pickStyle } from "../src/modules/context/memory";
import { leaksExample } from "../src/modules/ai/persona";
import texts from "../src/data/quiz-texts.json";

const TZ = "Asia/Tashkent";
const settings = { quietStart: null, quietEnd: null, timezone: TZ };
const tashkent = (s: string) => new Date(`${s}+05:00`);

describe("uzbek text", () => {
  it("folds both alphabets and sloppy spelling to one form", () => {
    expect(fold("Дўст")).toBe(fold("do‘st"));
    expect(fold("қаҳва")).toBe(fold("qahva"));
    expect(fold("zoooooor")).toBe("zor");
  });
  it("converts to Cyrillic and stems", () => {
    expect(toCyrillic("o'qituvchi")).toBe("ўқитувчи");
    expect(toCyrillic("shofyor")).toBe("шофёр");
    expect(stem("darslarimizni")).toBe("dars");
  });
  it("short keys need a grammatical ending", () => {
    expect(wordMatches("toyga", "toy")).toBe(true);
    expect(wordMatches("toyota", "toy")).toBe(false);
  });
});

const post = (id: number, dur: string, text: string, views = "12.4K") =>
  `<div class="tgme_widget_message_wrap x"><div data-post="ch/${id}"><i class="tgme_widget_message_video_player"></i><time class="message_video_duration js">${dur}</time><div class="tgme_widget_message_text js-message_text" dir="auto">${text}</div><span class="tgme_widget_message_views">${views}</span></div>`;
const clip = (text: string, o: Partial<ChannelVideo> = {}): ChannelVideo => ({ channel: "ch", postId: 1, seconds: 20, views: 10000, text, ...o });

describe("video search", () => {
  it("parses channel posts and cuts the boilerplate", () => {
    const [v] = parseChannelHtml(post(77, "0:29", "Qarzdor do&#39;sting 😂<br/>📊 Internet magazin 🛍 Hoziroq obuna"), "ch");
    expect(v).toEqual({ channel: "ch", postId: 77, seconds: 29, views: 12400, text: "Qarzdor do'sting 😂" });
  });
  it("rejects adverts, news, long and unfunny posts", () => {
    expect(isFunnyClip(clip("Dars qilayotgan bola 😂"))).toBe(true);
    expect(isFunnyClip(clip("Isitgich 😂 narxi 59 ming so'm, buyurtma bering"))).toBe(false);
    expect(isFunnyClip(clip("Avariyada vafot etdi 😅"))).toBe(false);
    expect(isFunnyClip(clip("Dars jadvali"))).toBe(false);
    expect(isFunnyClip(clip("Dars 😂", { seconds: 180 }))).toBe(false);
  });
  it("recognises video requests", () => {
    expect(isVideoRequest("video tashla futbol haqida")).toBe(true);
    expect(isVideoRequest("мушук ҳақида видео ташла")).toBe(true);
    expect(isVideoRequest("kecha video ko'rdim")).toBe(false);
    expect(isVideoRequest("nima gap")).toBe(false);
  });
  it("keeps the subject and drops command words", () => {
    const words = queryWords("bitta zo'r video tashla kosmonavt haqida").map((w) => w.word);
    expect(words).toEqual(["kosmonavt"]);
    expect(queryWords("qarz haqida video top").map((w) => w.word)).toContain("qarzdor");
  });
  it("ranks clips that match more of the query higher, across alphabets", () => {
    const q = queryWords("qarzini qaytarmaydigan do'st haqida video tashla");
    const both = scoreVideo(clip("Қарз олиб қайтармайдиган дўстларга 😁"), q);
    expect(both).toBeGreaterThan(scoreVideo(clip("Дўстлар учрашганда 😁"), q));
    expect(scoreVideo(clip("Mushuk uxlayapti 😂"), q)).toBe(0);
  });
  it("topic map is consistent", () => {
    for (const t of TOPICS) for (const r of t.related) expect(topicById.has(r), `${t.id} → ${r}`).toBe(true);
    for (const t of TOPICS) for (const k of t.keys) expect(k, t.id).toBe(fold(k));
    expect(detectTopics("to'yga boramizmi").map((t) => t.id)).toContain("toy");
  });
});

describe("taste learning", () => {
  it("goes deeper into liked topics and avoids disliked and recent ones", () => {
    const filler = [{ topics: ["qish"], score: 0 }, { topics: ["bozor"], score: 0 }, { topics: ["sartarosh"], score: 0 }];
    const history = [...filler, { topics: ["futbol"], score: 6 }, { topics: ["sport"], score: -4 }];
    for (let i = 0; i < 50; i++) expect(["dost", "futbol"]).toContain(pickTopic(history, () => (i % 2 ? 0.1 : 0.6)));
    for (let i = 0; i < 300; i++) expect(["sport", "qish", "bozor", "sartarosh"]).not.toContain(pickTopic(history));
  });
  it("scores reactions and replies", () => {
    expect(reactionScore([{ type: "emoji", emoji: "🤣" }])).toBe(2);
    expect(reactionScore([{ type: "emoji", emoji: "👎" }])).toBe(-2);
    expect(reactionScore([])).toBe(0);
    expect(textFeedback("xaxaxa qotib qoldim")).toBe(2);
    expect(textFeedback("zerikarli")).toBe(-2);
    expect(textFeedback("ertaga kelaman")).toBe(0);
  });
});

describe("scheduling", () => {
  it("spontaneous messages come 10–60 minutes apart by day", () => {
    const now = tashkent("2026-12-22T12:00:00");
    for (let i = 0; i < 200; i++) {
      const min = (nextAutoAt(now, settings).getTime() - now.getTime()) / 60000;
      expect(min).toBeGreaterThanOrEqual(AUTO_MIN);
      expect(min).toBeLessThanOrEqual(AUTO_MAX);
    }
  });
  it("never at night", () => {
    const t = nextAutoAt(tashkent("2026-12-22T22:55:00"), settings, () => 0.5);
    expect(t.getTime()).toBeGreaterThanOrEqual(tashkent("2026-12-23T08:00:00").getTime());
    expect(t.getTime()).toBeLessThan(tashkent("2026-12-23T09:00:00").getTime());
  });
  it("plans three quizzes and the evening results, skipping past slots", () => {
    expect(localMidnight(tashkent("2026-12-22T03:10:00"), TZ)).toEqual(tashkent("2026-12-22T00:00:00"));
    expect(quizDay(tashkent("2026-12-22T00:05:00"), TZ).map((e) => e.kind)).toEqual(["quiz", "quiz", "quiz", "quiz_results"]);
    const late = quizDay(tashkent("2026-12-22T14:00:00"), TZ, () => 0);
    expect(late.map((e) => e.runAt)).toEqual([tashkent("2026-12-22T14:00:00"), tashkent("2026-12-22T17:00:00"), tashkent("2026-12-22T21:30:00")]);
    expect(quizDay(tashkent("2026-12-22T20:30:00"), TZ)).toEqual([]);
  });
  it("asks 30–120 minutes after the text and before the results", () => {
    const at = (t: string, r: number) => (askAt(tashkent(t), TZ, () => r).getTime() - tashkent(t).getTime()) / 60000;
    expect(at("2026-12-22T10:00:00", 0)).toBe(ASK_MIN);
    expect(at("2026-12-22T10:00:00", 1)).toBe(ASK_MAX);
    expect(at("2026-12-22T19:30:00", 1)).toBe(75);
    expect(at("2026-12-22T21:20:00", 1)).toBe(ASK_MIN);
  });
  it("chooses allowed kinds only", () => {
    for (let i = 0; i < 300; i++) {
      const k = pickAutoKind({ live: false, videoLeft: false, memes: false, roast: false, last: "call" });
      expect(["question", "opinion", "motivation"]).toContain(k);
    }
  });
});

describe("quiz", () => {
  const q = (correct: number, answers: [bigint, number][]): ResultQuestion => ({ question: "2 < 3?", options: ["a", "b", "c", "d"], correct, explanation: "", answers: answers.map(([userId, choice]) => ({ userId, choice })) });
  it("shuffles without losing the right answer", () => {
    for (let i = 0; i < 50; i++) {
      const s = shuffleOptions(["w", "x", "y", "z"], 2);
      expect(s.options[s.correct]).toBe("y");
      expect([...s.options].sort()).toEqual(["w", "x", "y", "z"]);
    }
  });
  it("scores and prints who answered what", () => {
    const qs = [q(1, [[1n, 1], [2n, 0]]), q(3, [[1n, 3]])];
    expect(scoreboard(qs)).toEqual([{ userId: 1n, score: 2, answered: 2 }, { userId: 2n, score: 0, answered: 1 }]);
    const html = resultsHtml(qs, new Map([[1n, "Ali"], [2n, "Vali"]]));
    expect(html).toContain("Ali B ✅, Vali A ❌");
    expect(html).toContain("2 &lt; 3?");
    expect(html).toContain("🥇 Ali: 2/2");
  });
  it("tags every member under the text", () => {
    const html = quizTextHtml("a < b", [{ id: 1n, username: "ali", firstName: "Ali" }, { id: 2n, username: null, firstName: "Vali" }]);
    expect(html).toContain('@ali <a href="tg://user?id=2">Vali</a>');
    expect(html).toContain("a &lt; b");
  });
  it("has enough unique source texts", () => {
    expect(new Set(texts.map((t) => t.id)).size).toBe(texts.length);
    expect(texts.length).toBeGreaterThan(500);
  });
});

describe("example leaks", () => {
  it("blocks people and events that exist only in the prompt examples", () => {
    expect(leaksExample("kamolning birinchi oyligi shu oshga yetadi, ortig'i yo'q", "Ali Vali")).toBe(true);
    expect(leaksExample("birinchi oylikdan osh sendan", "Ali", { wording: true })).toBe(true);
    expect(leaksExample("kamol qani", "Kamol: salom")).toBe(false);
    expect(leaksExample("dushanba kuni ertalab turish jinoyat bo'lishi kerak", "", { wording: true })).toBe(false);
  });
});

describe("emotion and style", () => {
  it("detects clear emotions and stays silent otherwise", () => {
    expect(classify("malades zo'r aytding")).toBe("JOY");
    expect(classify("asabimni buzma 😡")).toBe("ANG");
    expect(classify("ertaga soat 5 da")).toBeNull();
    expect(treatment("sen jinni botsan")).toBe("insult");
    expect(treatment("yasha, zo'r bot")).toBe("praise");
    expect(treatment("molxona qayerda")).toBeNull();
    expect(treatment("zormi ertaga kelsam")).toBeNull();
  });
  it("needs enough group messages before copying a style", () => {
    expect(pickStyle(["salom bollar", "nima gap"])).toEqual([]);
    const many = Array.from({ length: 30 }, (_, i) => `gap raqami ${i} shunaqa`);
    expect(pickStyle([...many, "https://x.uz juda zo'r"])).toHaveLength(10);
  });
  it("makes AI text look typed", () => {
    expect(humanize("zo'r — gap yo‘q 😂😂")).toBe("zo'r, gap yo'q 😂");
    expect(humanize("bo'pti 😂", ["kecha 😅"])).toBe("bo'pti");
    expect(humanize("bir. ikki. uch. to'rt. besh.")).toBe("bir. ikki.");
    expect(humanize("{{u:123}} qani sen?")).toBe("{{u:123}} qani sen?");
  });
});
