/** The bot as the group's presenter: an evening call to take part and an evening invitation to a game. Ready lines, no AI, in the voice of the group's rival. */
import { prisma } from "../../lib/infra";
import { getSettings } from "../admin/settings";
import { displayName, escapeHtml } from "../mentions/mentions";
import { lastWeekEnd } from "../scheduler/plan";
import { nextOf } from "../rival/rival";
import { botInfo, sendHtml } from "../telegram/api";
import { startGroup } from "./auth";
import { namesOf, standings } from "./points";

export const CHEERS = [
  "Kechqurun keldi, ish tugadi, endi bahonangiz yo'q. Kim birinchi yutqazadi?",
  "Kun bo'yi ishladingiz, endi o'ynaysiz. Men esa yutaman. Taqsimot shunaqa.",
  "Men shu yerdaman, demak bugun kimdir yer tishlaydi. Hozircha nomzodlar ko'p.",
  "Bitta o'yin, bitta duel. Yutolmasangiz ham, urinib ko'rgan bo'lasiz.",
  "Oldindan ogohlantiraman: bugun duelda hech kimni ayamayman. Choyni damlab qo'ying.",
  "Bugun kim ko'proq yutsa, bir soat maqtansin, ruxsat. Keyin baribir men gapiraman.",
  "Tomoshabinga ball berilmaydi. Qo'rqsangiz ham maydonga chiqing, men sekin uraman.",
  "Kim tayyor? O'yinlar oson, raqib esa qiyin. Raqib menman.",
  "Har kuni bitta g'alaba hafta oxirida jiddiy ball bo'ladi. Sizlarga maslahat berayapman, unutinglar buni.",
  "Shoshilmang, qoidani oxirigacha o'qing. Keyin \"o'yin noto'g'ri edi\" degan gapni eshitgim yo'q, bu mening bahonam.",
  "Bugun kimnidir duelga chaqiraman. Kimligini aytmayman, hammangiz xavotir olib yuring.",
  "Ro'yxatning pastida ismingiz tursa, meni ayblamang. Hali vaqt bor, o'ynang.",
];

export const OFFERS = [
  "UNO o'ynaymizmi? Stolga meni ham qo'shinglar, oxirgi kartangizda ushlab olaman.",
  "Mafiyaga odam yig'amiz. Yolg'onni mendan yaxshi gapiradigan bormi? Yo'q deb o'ylayman.",
  "Shashkada kim menga chiqadi? Yutgan sari qattiqroq o'ynayman, oson yutish menga ham zavq bermaydi.",
  "Ping-pongda meni ketma-ket uch marta yutgan bormi? 11 ochkogacha, bahona qabul qilinmaydi. Mendan tashqari.",
  "Sakrashda rekordingizni yangilang. Yangilay olmasangiz, telefonni ayblang, men doim shunday qilaman.",
  "Bir-biringizni duelga chaqiring. Yutgan odam keyin menga chiqadi, o'shanda ko'ramiz.",
  "Ish kutib turadi. Bir partiya UNO, keyin yana ishlaydigan bo'lib ko'rinasizlar. Kim stol ochadi?",
  "Xodilka ochamizmi? Beshta taxta bor, beshalasida ham marraga birinchi men yetmoqchiman.",
  "X-O bilasizlarmi? Bilaman deganlar bitta stolga chiqsin, qolgani tomosha qilsin.",
  "Shashkada meni yutsangiz, keyingisida jiddiyroq o'tiraman. Birinchi yutuqqa ko'p quvonmang.",
];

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
  await sendHtml(groupId, `🔥 ${escapeHtml(await nextOf(`cheer:${groupId}`, CHEERS))}${race}`);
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
