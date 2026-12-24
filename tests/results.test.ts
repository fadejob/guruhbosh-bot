import { describe, expect, it } from "vitest";
import { bringsScore, howToPlay, saidAlready, scoreMatters } from "../src/modules/comedian/sense";
import { boardHtml, personHtml, plainName, resultsRequest } from "../src/modules/rival/results";

const aziz = new Set(["aziz", "azizning", "azizni"]);

describe("results asked in the chat", () => {
  it("hears whose results, of which game and which day", () => {
    expect(resultsRequest("reyting")).toMatchObject({ game: undefined, period: "all", self: false, plain: true });
    expect(resultsRequest("Zarda, bugungi reytingni tashla")).toMatchObject({ period: "day", group: true });
    expect(resultsRequest("uno reytingi")).toMatchObject({ game: "uno", self: false });
    expect(resultsRequest("Azizning shashka natijasini ko'rsat", aziz)).toMatchObject({ game: "checkers", self: false, group: false });
    expect(resultsRequest("mening natijam qanaqa")).toMatchObject({ self: true });
    expect(resultsRequest("x-o da hisobim qancha")).toMatchObject({ game: "xo", self: true });
    expect(resultsRequest("kim oldinda")).toMatchObject({ group: true, plain: true });
    expect(resultsRequest("Умумийни кандай корсам болади")).toMatchObject({ plain: false });
    expect(resultsRequest("Менинг натижамни кўрсат")).toMatchObject({ self: true });
    expect(resultsRequest("guruh reytingini chiqar")).toMatchObject({ group: true });
    expect(resultsRequest("sakrash rekordi")).toMatchObject({ game: "jump" });
    expect(resultsRequest("zakovat natijalari")).toMatchObject({ game: "zakovat" });
    expect(resultsRequest("necha marta yutganman")).not.toBeNull();
  });
  it("shows the score under the bot's own boast", () => {
    for (const t of ["Корсат менга", "Хоп исботла шуни", "Кандай исботлайсан", "qani ko'rsat"]) expect([t, resultsRequest(t, undefined, "umumiyda men hali ham oldindaman")?.self]).toEqual([t, true]);
    expect(resultsRequest("Корсат менга", undefined, "kel, o'ynaymiz")).toBeNull();
  });
  it("leaves ordinary talk alone", () => {
    for (const t of ["imtihon natijasi chiqdi", "futbol natijasi", "hisob raqamingni ber", "natija yomon bo'ldi", "umumiy", "men yutdim", "bugun ishga bordim", "ball uchun o'ynamayman", "hisoblab chiqdim", "yutuq o'yini bor ekan", "Aziz keldimi", "reyting nimaga tushib ketdi"]) expect([t, resultsRequest(t)]).toEqual([t, null]);
  });
  it("reads decorated names", () => {
    expect([plainName("𝓓𝓸𝓷𝓲𝔂𝓸𝓻🥷ㅤㅤ"), plainName("ꝀɇnɉȺŧøɏ"), plainName("ℍ𝕒𝕓𝕚𝕓🖤"), plainName("Begzod Bóriyev")]).toEqual(["doniyor", "kenjatoy", "habib", "begzod boriyev"]);
  });
  it("draws the tables", () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ id: String(i + 1), name: `<A${i + 1}>`, value: 120 - i, wins: 3, games: 5 }));
    const html = boardHtml(rows, { period: "all", asker: "12" });
    expect(html).toContain("🥇 <b>&lt;A1&gt;</b>: 120 ball");
    expect(html).toContain("12. <b>&lt;A12&gt;</b>");
    expect(html).not.toContain("&lt;A11&gt;");
    expect(boardHtml([], { period: "day" })).toContain("Hali hech kim");
    const p = { name: "Aziz", rank: 2, of: 5, versus: [3, 4, 1] as [number, number, number], games: [{ game: "uno", games: 4, wins: 1, points: 40, best: 0 }, { game: "jump", games: 2, wins: 0, points: 10, best: 57 }] };
    expect(personHtml(p, { period: "all" })).toContain("Zardaga qarshi: <b>3:4</b>, durang 1");
    expect(personHtml(p, { period: "all" })).toContain("Sakrash: rekord 57 ball");
    expect(personHtml({ ...p, games: [] }, { game: "uno", period: "all" })).toContain("o'ynamagan");
  });
});

describe("sense of an answer", () => {
  it("knows when the score matters", () => {
    expect(scoreMatters("Biz hamisha galab qilamiz", "YANGI YILGA 8 KUN QOLDI!")).toBe(false);
    expect(scoreMatters("Hali ham yutaman", "keyingi o'yinda meni yutasan")).toBe(true);
    expect(scoreMatters("men seni yutaman", "")).toBe(true);
    expect(scoreMatters("Бу кандай ойналади тушунтир", "Detektiv: men yutdim")).toBe(false);
  });
  it("catches a dragged-in score and a repeated line", () => {
    expect(bringsScore("oxirgi o'yinni yutding, lekin umumiy hisobda hali ham oldindaman.")).toBe(true);
    expect(bringsScore("orzu qilishga pul so'rashmaydi")).toBe(false);
    expect(saidAlready("oxirgini yutding, lekin umumiyda men hali ham oldindaman", ["oxirgi o'yinni yutding, lekin umumiyda men hali ham zo'rraman."])).toBe(true);
    expect(saidAlready("choy ichib kelaman, kutib tur", ["kel, hozir o'ynaymiz"])).toBe(false);
  });
  it("explains the game that is asked about", () => {
    expect(howToPlay("Бу кандай ойналади тушунтир", "😈 Detektiv: men yutdim")).toContain("gumondor");
    expect(howToPlay("Менга оргат шу ойинни", "x-o ni sen yutding")).toContain("uchtasini");
    expect(howToPlay("qandaysan", "UNO")).toBeNull();
  });
});
