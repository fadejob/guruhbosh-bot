/** The outside of every detective story: all the phone may know before a game. Never put anything from the story itself here. */
export const CASES = {
  "blue-compass": {
    name: "Yo'qolgan Moviy Kompas",
    blurb: "Ko'rgazma ochilishiga besh daqiqa qolganda muzeyning eng qimmat eksponati g'oyib bo'ldi. Vitrina butun, qulf joyida.",
    level: "O'rta",
    minutes: 18,
    cover: "/play/detective/blue-compass/cover-677d566ae2.webp",
  },
  "lost-manuscript": {
    name: "Yo'qolgan qo'lyozma",
    blurb: "Kutubxona stolidagi olti asrlik kitob soxta bo'lib chiqdi. Asl nusxa binodan chiqmagan, lekin hech qayerda yo'q.",
    level: "O'rta",
    minutes: 20,
    cover: "/play/detective/lost-manuscript/cover-9eeddd24d2.webp",
  },
  "last-train": {
    name: "Oxirgi poyezd",
    blurb: "Yarim tunda bekatda chiroq uch daqiqaga o'chdi. Shundan keyin kuryerning jomadonidan gazeta chiqdi.",
    level: "Qiyin",
    minutes: 20,
    cover: "/play/detective/last-train/cover-c602e8aee0.webp",
  },
  "locked-room": {
    name: "Yopiq xonadagi sir",
    blurb: "Eshik ichkaridan zanjirlangan, xona to'rtinchi qavatda. Shunga qaramay taqinchoq seyfdan yo'qoldi.",
    level: "Qiyin",
    minutes: 20,
    cover: "/play/detective/locked-room/cover-24ba6d6f66.webp",
  },
} as const;
export type CaseId = keyof typeof CASES;
export const CASE_IDS = Object.keys(CASES) as CaseId[];
