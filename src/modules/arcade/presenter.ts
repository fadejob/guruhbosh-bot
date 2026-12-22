/** The bot as the group's presenter: a morning call to take part and an afternoon invitation to a game. Ready lines, no AI. */
import { prisma } from "../../lib/infra";
import { kvGet, kvSet } from "../../lib/kv";
import { getSettings } from "../admin/settings";
import { displayName, escapeHtml } from "../mentions/mentions";
import { lastWeekEnd } from "../scheduler/plan";
import { botInfo, sendHtml } from "../telegram/api";
import { startGroup } from "./auth";
import { namesOf, standings } from "./points";

export const CHEERS = [
  "Xayrli tong! Bugun 3 ta mantiqiy savol va 2 ta duel bor. Birinchi savolga kim birinchi javob beradi?",
  "Yangi kun, yangi hisob. Kecha yutqazgan bo'lsangiz ham, bugun hamma noldan boshlaydi.",
  "Kuchli odam hech qachon yutqazmagan odam emas, yutqazgandan keyin yana o'yinga chiqqan odam. Bugun maydon ochiq.",
  "Bugun bitta savolga javob bering, bitta duelda qatnashing. Kechqurun natijada ismingiz chiqadi.",
  "Javobni bilmasangiz ham o'ylab ko'ring. Miya ham mushakdek, ishlatgan sari kuchayadi.",
  "Birinchi qadam eng qiyini. Bugungi birinchi savolga javob bering, qolgani osonroq ketadi.",
  "G'olib bo'lish uchun avval qatnashish kerak. Tomoshabinga ball berilmaydi.",
  "Omad tayyor turgan odamga keladi. Bugungi savollar va duellarga tayyormisiz?",
  "Kichik natija ham natija: har kuni bitta to'g'ri javob, hafta oxirida bu allaqachon jiddiy ball.",
  "Shoshilmang, savolni oxirigacha o'qing. To'g'ri javob tez javobdan qimmatroq.",
  "Raqibingiz ham sizdek odam, u ham xato qiladi. Bugun kimdir sizni duelga chaqirsa, qochmang.",
  "Bugun soat 19:30 da natijalar chiqadi. Ro'yxatning tepasida kim turishini hozirdan hal qilsa bo'ladi.",
];

export const OFFERS = [
  "UNO o'ynaymizmi? Ikki kishi yig'ilsa ham boshlanadi, odam ko'p bo'lsa g'olibga ko'proq ball tushadi.",
  "Mafiyaga odam yig'amizmi? Kim yolg'onni yaxshiroq yashirishini ko'ramiz. Odam yetmasa, o'rnini kompyuter to'ldiradi.",
  "Shashkada kim zo'r? Do'stingizni stolga chaqiring, yurishga bir daqiqa beriladi.",
  "Ping-pongda kompyuterni qiyin darajada yutgan bormi? Bir urinib ko'ring, 11 ochkogacha.",
  "Sakrashda o'z rekordingizni yangilang. Bosib turing, qo'yib yuboring, o'rtaga tushishga harakat qiling.",
  "Duelga kimni chaqirasiz? Sakrash dueli bir daqiqa davom etadi, yo'l ikkalangizga bir xil.",
  "Tanaffus vaqti: bir partiya UNO o'ynab olamiz, keyin ishga qaytamiz. Kim stol ochadi?",
  "Xodilka ochamizmi? Beshta taxta bor: Ipak yo'li, Dengiz yo'li, Tungi shahar, Tog' dovoni va Oy. Marraga kim birinchi yetadi?",
  "X-O da ikki g'alabagacha kim chiqadi? Cheksiz turida har kimda atigi 3 ta belgi, eskisi o'chib boradi.",
  "Kompyuterga qarshi shashka: oson, o'rta, qiyin. O'zingizga ishonsangiz, qiyinidan boshlang.",
];

/** Lines come round in order, so one is not heard again until all the others were. */
async function nextOf(key: string, lines: string[]): Promise<string> {
  const last = await kvGet(key);
  const i = (Number(last ?? Math.floor(Math.random() * lines.length)) + 1) % lines.length;
  await kvSet(key, String(i), 60 * 86400);
  return lines[i];
}

export async function postCheer(groupId: bigint): Promise<boolean> {
  const { timezone, gamesEnabled } = await getSettings(groupId);
  if (!gamesEnabled) return false;
  const now = new Date();
  const [first, second] = await standings(groupId, lastWeekEnd(now, timezone), now);
  let race = "";
  if (first && first.total !== second?.total) {
    const { names } = await namesOf([first.userId]);
    race = `\n\n📈 Bu hafta hozircha ${names.get(first.userId) ?? "kimdir"} oldinda: ${first.total} ball.`;
  }
  await sendHtml(groupId, `☀️ ${escapeHtml(await nextOf(`cheer:${groupId}`, CHEERS))}${race}`);
  return true;
}

const RECORDS = [
  { game: "jump", text: (who: string, n: number) => `Sakrash bo'yicha guruh rekordi: ${who}, ${n} ball. Kim yangilaydi?` },
  { game: "pong", text: (who: string, n: number) => `Ping-pongda guruhning eng uzun o'yini: ${who}, ${n} zarba. Kim bundan uzoqroq ushlab turadi?` },
];

export async function postOffer(groupId: bigint): Promise<boolean> {
  const { gamesEnabled } = await getSettings(groupId);
  if (!gamesEnabled) return false;
  let text = "";
  if (Math.random() < 0.35) {
    const r = RECORDS[Math.floor(Math.random() * RECORDS.length)];
    const best = await prisma.gameResult.findFirst({ where: { groupId, game: r.game, score: { gt: 0 } }, orderBy: { score: "desc" }, include: { user: true } });
    if (best) text = r.text(`<b>${escapeHtml(displayName(best.user))}</b>`, best.score);
  }
  text ||= escapeHtml(await nextOf(`offer:${groupId}`, OFFERS));
  await sendHtml(groupId, `🎮 ${text}`, { keyboard: [[{ text: "O'yinlarni ochish", url: `https://t.me/${(await botInfo()).username}?startapp=${startGroup(groupId)}` }]] });
  return true;
}
