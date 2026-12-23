import { describe, it, expect } from "vitest";
import { fold, slipsIn, stem, toCyrillic, wordMatches } from "../src/lib/uzbek";
import { isFunnyClip, isVideoRequest, parseChannelHtml, queryWords, scoreVideo, tellsWhat, type ChannelVideo } from "../src/modules/videos/search";
import { TOPICS, detectTopics, topicById } from "../src/modules/videos/topics";
import { pickTopic } from "../src/modules/videos/videos";
import { LOGIC_QUESTIONS, chatOpen, cheerDay, duelDay, duelStart, jokeDay, lastResults, lastWeekEnd, localMidnight, mayProvoke, offerDay, quizDay, rivalDay, weeklyDay } from "../src/modules/scheduler/plan";
import { resultsHtml, scoreboard, shuffleOptions, type ResultQuestion } from "../src/modules/quiz/quiz";
import { classify, FEELINGS, pickFeeling, SAFE_LINES, situation, treatment } from "../src/modules/emotion/emotion";
import { reactionScore, textFeedback } from "../src/modules/emotion/feedback";
import { humanize } from "../src/modules/moderation/moderation";
import { pickStyle } from "../src/modules/context/memory";
import { leaksExample } from "../src/modules/ai/persona";
import { makePuzzle, nextPuzzle } from "../src/modules/quiz/puzzles";
import { isJokeRequest, namedMember, onlyAsks, wantsMore } from "../src/modules/comedian/intents";
import { jokeHtml, jokesAbout, jokeSubject } from "../src/modules/comedian/jokes";
import { pickLine } from "../src/modules/comedian/engine";
import { inTime, readCall } from "../src/modules/arcade/callLine";
import { CALLS, duelHtml, pickPair } from "../src/modules/arcade/challenge";
import { addUp, standingsHtml, weeklyHtml } from "../src/modules/arcade/points";
import { CHEERS, OFFERS } from "../src/modules/arcade/presenter";
import { resultHtml, startHtml, WIN_LINES } from "../src/modules/arcade/host";
import bank from "../src/data/logic.json";
import jokes from "../src/data/jokes.json";

const TZ = "Asia/Tashkent";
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
    for (const t of ["video", "zarda bitta video", "kulgili video yubor", "video bormi", "videocha tashlab yubor", "видео ташла", "rolik tashla", "prikol tashla", "menga video kerak", "video ko'rsat"]) expect([t, isVideoRequest(t)]).toEqual([t, true]);
    for (const t of ["video tashlama", "videoni kim tashladi", "video kerak emas", "bu videoni ko'rgan edim"]) expect([t, isVideoRequest(t)]).toEqual([t, false]);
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
    expect(textFeedback("yo'q bu manosiz? tugallanmagan")).toBe(-2);
  });
});

describe("scheduling", () => {
  it("plans three quizzes and the evening results, skipping past slots", () => {
    expect(localMidnight(tashkent("2026-12-22T03:10:00"), TZ)).toEqual(tashkent("2026-12-22T00:00:00"));
    expect(quizDay(tashkent("2026-12-22T00:05:00"), TZ, Math.random, true).map((e) => e.kind)).toEqual(["quiz", "quiz", "quiz", "quiz_results"]);
    const late = quizDay(tashkent("2026-12-22T14:00:00"), TZ, () => 0, true);
    expect(late.map((e) => e.runAt)).toEqual([tashkent("2026-12-22T14:00:00"), tashkent("2026-12-22T16:00:00"), tashkent("2026-12-22T19:30:00")]);
    expect(quizDay(tashkent("2026-12-22T20:30:00"), TZ, Math.random, true)).toEqual([]);
  });
  it("asks no logic questions while they are off, but still reads out the day's results", () => {
    expect(LOGIC_QUESTIONS).toBe(false);
    expect(quizDay(tashkent("2026-12-22T00:05:00"), TZ)).toEqual([{ kind: "quiz_results", runAt: tashkent("2026-12-22T19:30:00") }]);
    expect(quizDay(tashkent("2026-12-22T18:00:00"), TZ).map((e) => e.kind)).toEqual(["quiz_results"]);
    expect(quizDay(tashkent("2026-12-22T19:30:00"), TZ)).toEqual([]);
  });
  it("posts the joke, the presenter's calls and both duels only between 17:00 and 23:30", () => {
    const night = tashkent("2026-12-22T00:05:00");
    const hour = (d: Date) => (d.getTime() - tashkent("2026-12-22T00:00:00").getTime()) / 36e5;
    for (let i = 0; i < 200; i++) {
      const plan = [...jokeDay(night, TZ), ...cheerDay(night, TZ), ...offerDay(night, TZ), ...rivalDay(night, TZ), ...duelDay(night, TZ)];
      expect(plan.map((e) => e.kind)).toEqual(["joke", "cheer", "offer", "rival_duel", "duel"]);
      for (const e of plan) {
        expect(hour(e.runAt)).toBeGreaterThanOrEqual(17);
        expect(hour(e.runAt)).toBeLessThan(23.5);
      }
    }
    expect(jokeDay(tashkent("2026-12-22T18:00:00"), TZ, () => 0)[0].runAt).toEqual(tashkent("2026-12-22T18:00:00")); // the rest of a running evening
    expect(jokeDay(tashkent("2026-12-22T23:30:00"), TZ)).toEqual([]);
    expect(rivalDay(tashkent("2026-12-22T21:30:00"), TZ)).toEqual([]); // "nobody came" would fall after 23:30
  });
  it("stirs up only a group that is silent by day", () => {
    const at = (t: string) => tashkent(`2026-12-22T${t}:00`);
    expect(mayProvoke(at("14:00"), TZ, at("10:30"), at("11:00"))).toBe(true);
    expect(mayProvoke(at("14:00"), TZ, at("12:00"), null)).toBe(false); // they were just talking
    expect(mayProvoke(at("14:00"), TZ, at("10:30"), at("13:30"))).toBe(false); // the bot has just written
    expect(mayProvoke(at("22:00"), TZ, at("10:30"), null)).toBe(false);
    expect(mayProvoke(at("14:00"), TZ, null, null)).toBe(false); // nobody has ever written
  });
  it("talks in the chat only from 18:00 to 23:30", () => {
    const at = (t: string) => tashkent(`2026-12-22T${t}`);
    expect(chatOpen(at("17:59:59"), TZ)).toBe(false);
    expect(chatOpen(at("18:00:00"), TZ)).toBe(true);
    expect(chatOpen(at("21:00:00"), TZ)).toBe(true);
    expect(chatOpen(at("23:29:59"), TZ)).toBe(true);
    expect(chatOpen(at("23:30:00"), TZ)).toBe(false);
    expect(chatOpen(at("03:00:00"), TZ)).toBe(false);
    expect(chatOpen(at("12:00:00"), TZ)).toBe(false);
  });
  it("ends the day at 19:30 and the week on Sunday at 19:30", () => {
    expect(lastResults(tashkent("2026-12-22T19:30:00"), TZ)).toEqual(tashkent("2026-12-22T19:30:00"));
    expect(lastResults(tashkent("2026-12-22T19:29:59"), TZ)).toEqual(tashkent("2026-12-21T19:30:00"));
    expect(lastWeekEnd(tashkent("2026-12-27T19:35:00"), TZ)).toEqual(tashkent("2026-12-27T19:30:00"));
    expect(lastWeekEnd(tashkent("2026-12-27T12:00:00"), TZ)).toEqual(tashkent("2026-12-20T19:30:00"));
    expect(lastWeekEnd(tashkent("2026-12-30T01:00:00"), TZ)).toEqual(tashkent("2026-12-27T19:30:00"));
    expect(weeklyDay(tashkent("2026-12-27T00:05:00"), TZ).map((e) => e.runAt)).toEqual([tashkent("2026-12-27T19:35:00")]);
    expect(weeklyDay(tashkent("2026-12-27T20:00:00"), TZ)).toEqual([]);
    expect(weeklyDay(tashkent("2026-12-26T12:00:00"), TZ)).toEqual([]);
  });
  it("starts every duel of the day by 23:30", () => {
    for (const r of [0, 0.5, 0.999]) for (const d of duelDay(tashkent("2026-12-22T00:05:00"), TZ, () => r)) expect(duelStart(d.runAt).getTime()).toBeLessThanOrEqual(tashkent("2026-12-22T23:30:00").getTime());
  });
  it("starts a duel at a round time at least 30 minutes later", () => {
    expect(duelStart(tashkent("2026-12-22T11:10:00"))).toEqual(tashkent("2026-12-22T12:00:00"));
    expect(duelStart(tashkent("2026-12-22T19:30:00"))).toEqual(tashkent("2026-12-22T20:00:00"));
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
    const names = new Map([[1n, "Ali"], [2n, "Vali"]]);
    const html = resultsHtml(qs, names, addUp([1n, 1n], [{ userId: 2n, points: 15 }, { userId: 1n, points: 3 }]));
    expect(html).toContain("Ali B ✅, Vali A ❌");
    expect(html).toContain("2 &lt; 3?");
    expect(html).toContain("🥇 Vali: <b>15 ball</b> (duel 15)\n🥈 Ali: <b>13 ball</b> (savol 10, duel 3)");
    expect(resultsHtml(qs, names)).not.toContain("ballar");
  });
  it("adds quiz and duel points up for the week, equal totals share a place", () => {
    const names = new Map([[1n, "Ali"], [2n, "Vali"], [3n, "Gani"]]);
    const rows = addUp([1n, 1n, 1n, 3n], [{ userId: 2n, points: 15 }, { userId: 4n, points: 0 }]);
    expect(rows.map((r) => r.total)).toEqual([15, 15, 5]);
    expect(standingsHtml(rows, names)).toBe("🥇 Vali: <b>15 ball</b> (duel 15)\n🥇 Ali: <b>15 ball</b> (savol 15)\n🥉 Gani: <b>5 ball</b> (savol 5)");
    expect(weeklyHtml(rows, names, ["@vali", "@ali"])).toContain("teng bo'lindi: @vali va @ali");
    expect(weeklyHtml(rows, names, ["@vali"])).toContain("Hafta g'olibi: @vali");
  });
  it("the presenter's lines are clean Uzbek", () => {
    for (const l of [...CHEERS, ...OFFERS]) expect(l, l).toBe(l.replace(/[‘’ʻ—<>{}]/g, "").trim());
    expect(new Set([...CHEERS, ...OFFERS]).size).toBe(CHEERS.length + OFFERS.length);
  });
  it("logic questions are complete and unique", () => {
    expect(new Set(bank.map((q) => q.id)).size).toBe(bank.length);
    for (const q of bank) expect(new Set(q.options).size, q.question).toBe(4);
    for (let i = 0; i < 3000; i++) {
      const p = makePuzzle();
      expect(new Set(p.options).size, `${p.question} ${p.options}`).toBe(4);
      expect(p.question.length).toBeLessThan(250);
    }
  });
  it("never repeats a question while a new one exists", () => {
    const used = new Set<string>();
    for (let i = 0; i < 300; i++) {
      const p = nextPuzzle(used);
      expect(used.has(p.id), p.id).toBe(false);
      used.add(p.id);
    }
  });
});

describe("requests to the bot", () => {
  const members = [
    { id: 1n, username: "aziz_uz", firstName: "Aziz" },
    { id: 2n, username: null, firstName: "Bekzod" },
    { id: 3n, username: null, firstName: "Ali" },
    { id: 4n, username: null, firstName: "Ali" },
  ];
  it("recognises a joke request", () => {
    for (const t of ["yangi latifa", "latifa eshitgim keldi", "latifa tashlab yubor", "zarda bizga latifa", "latifa aytib berasanmi", "prikol ayt", "hazil qil", "latifa bo'lsin", "latifa ayt", "bitta latifa aytib ber", "латифа айт", "latifa bormi", "latifa", "futbol haqida latifa ayt-chi"]) expect(isJokeRequest(t), t).toBe(true);
    expect(["latifa ayt", "video tashla", "Aziz video tashla", "latifa aytib kuldirdi u bizni"].map(onlyAsks)).toEqual([true, true, false, false]);
    expect(["yana bitta", "yana", "yana nima deysan aka endi"].map(wantsMore)).toEqual([true, true, false]);
    for (const t of ["latifa kerak emas", "latifang zo'r chiqdi", "latifa aytma", "ayt qani nima gap", "kecha aytgan latifang bemaza"]) expect(isJokeRequest(t), t).toBe(false);
  });
  it("never guesses between two people with one name", () => {
    expect(namedMember("Alini chaqir", members)).toBeNull();
  });
});

describe("jokes and duels", () => {
  const ali = { id: 1n, username: "ali", firstName: "A<b" };
  const vali = { id: 2n, username: null, firstName: "Vali" };
  it("tags the hero once and escapes names", () => {
    expect(jokeHtml("{A} keldi, {a} ketdi. {A} qaytdi, {B} kuldi", ali, vali)).toBe('@ali keldi, A&lt;b ketdi. A&lt;b qaytdi, <a href="tg://user?id=2">Vali</a> kuldi');
  });
  it("every joke is ready for any name", () => {
    expect(new Set(jokes.map((j) => j.id)).size).toBe(jokes.length);
    for (const j of jokes) {
      expect(j.text, j.text).toContain("{A}");
      expect(j.text, j.text).not.toMatch(/\{[AaBb]\}(?:[\p{L}'‘’]| (?:ga|ni|ning|dan|da) )/u);
      expect(jokeHtml(j.text, ali, vali)).not.toMatch(/[{}]/);
    }
  });
  it("finds jokes on a subject", () => {
    expect(jokesAbout(jokeSubject("futbol haqida latifa ayt")).every((j) => /futbol/i.test(j.text))).toBe(true);
    expect(jokesAbout(jokeSubject("futbol haqida latifa ayt")).length).toBeGreaterThan(0);
    for (const t of ["latifa ayt", "bitta kulgili latifa aytib ber", "guruhbosh yana boshqa latifa tashla", "latifa bormi", "menga yangi latifa kerak"]) expect(jokeSubject(t), t).toEqual([]);
    expect(jokesAbout([])).toEqual([]);
  });
  it("picks two different rivals and lets the last pair rest", () => {
    const four = [1n, 2n, 3n, 4n].map((id) => ({ id }));
    for (let i = 0; i < 100; i++) {
      const p = pickPair(four, ["1", "2"])!;
      expect(p.map((x) => x.id).sort()).toEqual([3n, 4n]);
    }
    expect(pickPair([{ id: 1n }], [])).toBeNull();
    expect(pickPair([{ id: 1n }, { id: 2n }], ["1", "2"])).toHaveLength(2);
  });
  it("calls the missing rival and names the winner", () => {
    expect(startHtml(["A", "B"], [false, true])).toContain("B maydonda turibdi. A, raqibing");
    expect(startHtml(["A", "B"], [false, false])).toContain("Kim birinchi chiqadi?");
    WIN_LINES.forEach((_, i) => {
      const html = resultHtml("Shashka", "A<b", "Vali", false, () => i / WIN_LINES.length);
      expect(html).toContain("<b>A&lt;b</b>");
      expect(html).toContain("<b>Vali</b>");
      expect(html).not.toMatch(/[{}]/);
    });
    expect(resultHtml("Shashka", "Ali", "Vali", true)).toContain("teng keldi");
  });
  it("announces with both names, the time and the score", () => {
    for (const c of CALLS) {
      const html = duelHtml(c, "duel", [ali, vali], "12:30", [2, 1]);
      expect(html).toContain("@ali");
      expect(html).toContain("Vali</a>");
      expect(html).toContain("12:30");
      expect(html).toContain("A&lt;b 2, Vali 1");
      expect(html).not.toMatch(/[{}]/);
    }
  });
});

describe("a duel call written by the AI", () => {
  const good = "Doska tayyor, hakam uyg'oq: {A} kataklarni egallamoqchi, {B} esa bunga yo'l qo'ymoqchi emas.";
  it("is posted only when both are named, nothing is made up and it is new", () => {
    expect(readCall({ text: good }, [])).toBe(good);
    const bad = [good.replace("{B}", "u"), good.replace("{A} ", "{A}ning "), `${good} Soat 18:00 da.`, `${good} <b>qani</b>`, "{A} va {B}", `${good} {A} qani?`, "x".repeat(400)];
    for (const text of bad) expect([text, readCall({ text }, [])]).toEqual([text, null]);
    expect(readCall(null, [])).toBeNull();
    expect(readCall({ text: good }, [good])).toBeNull();
    expect(readCall({ text: good }, CALLS)).toBe(good);
    const own = "{A}, taxtani artib qo'ydim, donalar ham joyida. Bitta kamchilik: sen hali kelmading.";
    expect(readCall({ text: own }, [], "call")).toBe(own);
    expect([readCall({ text: own }, []), readCall({ text: good }, [], "debt")]).toEqual([null, null]); // one name for one, two for two
  });
});

describe("waiting for the AI's duel call", () => {
  const say = (text: string | null, ms: number) => () => new Promise<string | null>((r) => setTimeout(() => r(text), ms));
  it("takes the best line that comes in time and never waits longer", async () => {
    let asked = 0;
    const quick = (text: string | null, ms: number) => () => (asked++, say(text, ms)());
    expect(await inTime(say("best", 10), quick("quick", 5), 300, 100)).toBe("best");
    expect(asked).toBe(0); // the quick one is not even asked
    expect(await inTime(say("best", 150), quick("quick", 5), 400, 50)).toBe("best"); // slower, but better
    expect(await inTime(say(null, 5), quick("quick", 5), 300, 100)).toBe("quick");
    const start = Date.now();
    expect(await inTime(say("best", 2000), quick("quick", 5), 200, 50)).toBe("quick");
    expect(await inTime(say("best", 2000), quick("quick", 2000), 200, 50)).toBeNull();
    expect(Date.now() - start).toBeLessThan(1000);
  });
});

describe("choosing a line", () => {
  it("takes the one both readers understand best, or none", () => {
    const r = (...s: number[]) => s.map((score) => ({ gap: "", score }));
    expect(pickLine([r(9, 8, 3), r(5, 8, 9)])).toBe(1); // one reader's favourite is not enough
    expect(pickLine([r(6, 7), r(6, 9)])).toBe(1);
    expect(pickLine([r(6, 5), r(6, 9)])).toBeNull();
    expect(pickLine([r(7), r(7)])).toBe(0);
    expect(pickLine([])).toBeNull(); // nobody read them
  });
});

describe("example leaks", () => {
  it("blocks people and events that exist only in the prompt examples", () => {
    expect(leaksExample("kamolning birinchi oyligi shu oshga yetadi, ortig'i yo'q", "Ali Vali")).toBe(true);
    expect(leaksExample("lekin o'yinda baribir mendan pastsan", "Ali", { wording: true })).toBe(true);
    expect(leaksExample("kamol qani", "Kamol: salom")).toBe(false);
    expect(leaksExample("dushanba kuni ertalab turish jinoyat bo'lishi kerak", "", { wording: true })).toBe(false);
  });
});

describe("logical answers", () => {
  it("catches words cut short and siz forms, not good Uzbek", () => {
    for (const t of ["kechiras, unutib qo'y", "nima uchun shikoyat qilas?", "mendan so'ramang", "doim kechikib kelasiz", "sizga aytdim"]) expect(slipsIn(t), t).not.toEqual([]);
    for (const t of ["bu to'g'ri emas", "bir nafas ol, xullas gap shu", "sensiz zerikarli", "tuzsiz osh ham osh", "so'rama mendan", "bunaqa bo'lmas", "foydasiz emasman", "dengizga boramiz", ...Object.values(SAFE_LINES).flat()]) expect(slipsIn(t), t).toEqual([]);
  });
  it("knows a complaint about the bot's line from other talk", () => {
    for (const t of ["yo'q bu manosiz? tugallanmagan", "tushunmadim", "gaping mantiqsiz-ku", "bu bema'ni gap", "nima demoqchisan"]) expect(situation(t, true), t).toBe("complaint");
    expect(situation("tushunmadim", false)).not.toBe("complaint");
    for (const t of ["ishdan bo'shadim, kayfiyat yo'q", "bobom vafot etdi", "imtihondan yiqildim", "yuragim siqilyapti", "mashinamni urib olishdi"]) expect(situation(t, true), t).toBe("sad");
    expect(situation("kayfiyat zo'r", true)).not.toBe("sad");
    for (const t of ["hayotim manosiz", "ertaga kelaman", "mantiqli gap"]) expect(situation(t, true), t).not.toBe("complaint");
  });
  it("draws a new feeling every time, but never mocks a sad person", () => {
    const seen = new Set<string>();
    let last: string | null = null;
    for (let i = 0; i < 400; i++) {
      const f = pickFeeling("talk", last);
      expect(f).not.toBe(last);
      seen.add((last = f));
    }
    expect(seen.size).toBe(Object.keys(FEELINGS).length - 1);
    expect(seen.has("mehr")).toBe(false); // the truce is only for people who are down
    for (const l of [null, "mehr", "jahl"]) expect(pickFeeling("sad", l)).toBe("mehr");
    for (let i = 0; i < 50; i++) expect(["jahl", "kinoya", "qaysarlik"]).toContain(pickFeeling("insult"));
  });
  it("has a clean ready line for every situation", () => {
    for (const k of Object.keys(SAFE_LINES) as (keyof typeof SAFE_LINES)[]) {
      expect(SAFE_LINES[k].length, k).toBeGreaterThan(1);
      for (const l of SAFE_LINES[k]) expect(humanize(l), l).toBe(l);
    }
  });
  it("a caption that says nothing about the clip is not a base for a joke", () => {
    for (const t of ["zo'r video 😂", "kulgili prikol 😂😂", "", "oxirigacha ko'ring"]) expect(tellsWhat(t), t).toBe(false);
    expect(tellsWhat("Qaynona kelinga osh damlashni o'rgatyapti")).toBe(true);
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
