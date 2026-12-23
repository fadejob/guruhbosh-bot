/** Server only: hints, texts that are found, and what ORION says at each step. */
import type { SpotId, StageId } from "./covers";

export const HIDDEN_RULE = "Eski kuzatuv qoidasi: yarim oy yo'lni boshlaydi, uchburchak yo'nalishni belgilaydi, o'q esa yakuniy nuqtani ko'rsatadi.";
export const DIRECTOR = "Direktorning so'nggi qaydi: «Hammani jo'natdim. ORION so'nggi signalni o'zi kutadi. Uni o'chirishga qo'lim bormadi».";

export const HINTS: Record<StageId, { text: string; spot: SpotId }[]> = {
  archive: [
    { text: "Stol, globus va devor xaritasini diqqat bilan tekshirib ko'ring.", spot: "desk" },
    { text: "Xaritani alohida bo'laklardan yig'ish kerak.", spot: "desk" },
    { text: "Belgilar tartibi: yarim oy, uchburchak, o'q.", spot: "orrery" },
  ],
  workshop: [
    { text: "Generator uchta qurilmaga tok yetkazishi kerak.", spot: "panel" },
    { text: "Avval markaziy T-ulanishni tashkil qiling.", spot: "panel" },
    { text: "Radio uchun yuqoriga, teleskop uchun o'ngga va eshik uchun pastga tarmoq yarating.", spot: "panel" },
  ],
  dome: [
    { text: "Arxivda topilgan yulduz xaritasi sizga yordam beradi.", spot: "telescope" },
    { text: "To'rtta yulduzning o'zaro joylashuvini solishtiring.", spot: "telescope" },
    { text: "Teleskop ko'rish maydonini siljiting, to'rtta yulduzni retiklga joylashtiring va fokusni tiniqlashtiring.", spot: "telescope" },
  ],
  control: [
    { text: "Teleskopdagi yangi ma'lumotni eslang.", spot: "radio" },
    { text: "91.7 MHz chastotasini toping.", spot: "radio" },
    { text: "Signalning besh impulsini tinglang: qisqa, uzun, qisqa, qisqa, uzun. Uni telegraf kalitida qaytaring.", spot: "telegraph" },
  ],
  exit: [
    { text: "Eshikdagi uchta chiroq yashil. Endi qulfning o'zi qoldi.", spot: "exit" },
    { text: "Jez kalit faqat shkafni ochmaydi.", spot: "exit" },
    { text: "Kalitni soling, g'ildirakni soat yo'nalishida yarim aylantiring, richagni pastga torting.", spot: "exit" },
  ],
};

export const ORION = {
  boot: "QUTB-7 tizimi qayta ishga tushmoqda...",
  hello: "Salom. Men ORION. Bir necha yillik sukutdan keyin yana kimdir bilan suhbatlashayotganim qiziq. Observatoriyaning asosiy tizimlari qisman tiklandi. Sizlarga yordam berishim mumkin.",
  freq: "Teleskop yana ko'ryapti. Bu chastotani men ham uzoq kutgandim. Boshqaruv xonasi ochildi.",
  tuned: "Signal toza. Endi uni xuddi shunday qaytarish kerak, telegraf kaliti stolda.",
  signal: "Ajoyib. Texnik signal qabul qilindi. Asosiy chiqish mexanizmining blokirovkasi bo'shatildi. Endi mexanik qulfni ochishingiz mumkin.",
  late: "Vaqt tugadi, lekin zaxira quvvat bor. Tiklash rejimini yoqdim: reytingsiz bo'lsa ham, sizni bu yerdan chiqaramiz.",
  bye: "Eshik ochildi. Bo'ron tindi. Yo'lingiz oydin bo'lsin, men shu yerdaman.",
} as const;

/** What the players themselves can see they have to do; ORION may talk about it freely. */
export const TASK: Record<StageId, string> = {
  archive: "arxivdan ustaxonaga yo'l topish",
  workshop: "ustaxonadagi taqsimot qutisida tokni radio, teleskop va eshikka yetkazish",
  dome: "gumbazdagi teleskopda kerakli yulduzlarni topish",
  control: "radioni sozlab, eshitilgan texnik signalni telegraf kalitida qaytarish",
  exit: "asosiy chiqish eshigining mexanik qulfini ochish",
};

/** Facts of the station for small talk; nothing here helps with a puzzle. */
export const LORE = [
  "QUTB-7 1961-yilda tog' tepasida qurilgan rasadxona, unda 12 kishi ishlagan",
  "Men ORIONman: kuzatuvlarni hisoblab boradigan va xodimlar bilan suhbatlashadigan tizim, ovozimni injenerlar tanlagan",
  "1987-yil qishida kuchli bo'ron paytida hamma evakuatsiya qilingan, tok uzilgan, men uxlab qolganman",
  "Direktor tungi navbatda choy ichib, menga she'r o'qib berishni yaxshi ko'rardi",
  "Oshxonadagi soat har doim yetti daqiqa orqada yurardi, hech kim tuzatmagan",
  "Tashqarida hozir ham bo'ron, eshik bo'ron paytida o'zi qulflanadi",
  "Odamlarni kuzatish menga yulduzlarnikidan qiyinroq: yulduzlar bahslashmaydi",
];
