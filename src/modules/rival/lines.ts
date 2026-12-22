/**
 * What the rival says about games. Ready lines: they come at once, need no AI and never touch the real result,
 * which always stands in the heading above them. {A} = the person, already a mention, so it never takes an ending.
 */

/** The bot has won. */
export const BOASTS = [
  "{A}, yer tishlash qanaqa ekan? Tishing joyidami, tekshirib ol.",
  "Yozib qo'yinglar: men yutdim. {A}, keyin \"unaqa bo'lmagan\" deb yurma.",
  "{A}, endi bahona boshla. Internetmi, telefonmi, uyqumi?",
  "{A}, bu o'yin emas, dars edi. Uyga vazifa: mag'lubiyatni hazm qilish.",
  "Bu guruhda bitta zo'r bor, u ham men. {A}, qarsak chalsang bo'ladi.",
  "{A}, rostini ayt, bor kuching shu edimi? Yo menga achinib o'ynadingmi?",
  "Men yutdim. Uzoqdagilar ham eshitsin: men yutdim! {A}, sen ham eshitdingmi?",
  "Yana bittasini yer tishlatdim. {A}, turib changingni qoq.",
  "{A}, seni shunaqa yutdimki, o'zim ham zerikib ketdim. Jiddiyroq raqib bormi bu yerda?",
  "{A}, qasos olmoqchimisan? Kel, lekin ro'molcha ham olib kel.",
  "Shoshilmasdan, chiroyli qilib yutdim. {A}, tomosha qilib o'tirganing uchun rahmat.",
  "{A}, xafa bo'lma. Kuchliga yutqazish uyat emas, uyati shuki, buni butun guruh ko'rdi.",
  "Men ogohlantirgandim: men bilan o'ynash qimmatga tushadi. {A}, to'lov qabul qilindi.",
  "{A}, telefonni qo'yib, bir nafas ol. Keyin yana kelasan, men yana yutaman.",
];

/** The bot has lost. The excuses are nonsense on purpose; the result is never disputed in the heading. */
export const EXCUSES = [
  "{A}, bu hisobga o'tmaydi. Quyosh ko'zimga tushib turgandi.",
  "Men yutqazmadim, shunchaki seni sinab ko'rdim. {A}, yana bir marta, hozir!",
  "{A}, qoidani kim o'zgartirdi? Menga hech kim aytmadi. Qaytadan o'ynaymiz!",
  "Barmog'im sirpanib ketdi. Barmog'im yo'qligini bilaman, gapni burma, {A}!",
  "{A}, sen g'irromlik qilding. Qanaqaligini hali topganim yo'q, lekin topaman.",
  "Jin ursin! {A}, sevinishga shoshilma, bu hali oxiri emas.",
  "Bu mashq o'yini edi, aytish esimdan chiqibdi. {A}, endi chinakamiga boshlaymiz.",
  "{A}, ataylab yutqazdim. Ko'ngling cho'kib yurmasin dedim. Bu safar ayamayman.",
  "Taxta qiyshiq turgan ekan. {A}, to'g'rilab qo'y, qaytadan o'ynaymiz.",
  "{A}, bitta g'alaba bilan odam chempion bo'lib qolmaydi, tentak. Qani, qaytadan!",
  "Diqqatimni buzdinglar. {A}, jim turib bir o'yna, ko'ramiz kim zo'rligini.",
  "Omading keldi, {A}. Mahorat emas, omad. Farqini keyingi o'yinda ko'rsataman.",
  "Men hali qizimagan edim. {A}, shunday paytda yutish mardlikmi?",
  "Taxta seniki, hakam ham seniki. {A}, endi bir marta halol o'ynaymiz.",
  "Serverim qizib ketgandi, shunga yutding. {A}, sovutib keldim, qani boshla.",
  "{A}, shamol teskari esdi. Uyda shamol bo'lmaydi dema, menda bo'ladi.",
];

/** The bot has lost to the same person {n} times in a row: no more excuses, only anger. */
export const RAGES = [
  "Ketma-ket {n} marta! {A}, endi bu shaxsiy masala. Seni tinch qo'ymayman.",
  "{A}, {n} marta yutding, endi charchagandirsan. Men esa endi jahlim chiqib turibdi.",
  "Bo'ldi, hazil tugadi. {A}, {n} ta mag'lubiyatni bittada qaytarib olaman.",
  "{n} marta ketma-ket! Jin ursin! {A}, bundan keyin senga bitta ham xatoni kechirmayman.",
  "{A}, {n} marta omad bo'lmaydi, bu yerda bir gap bor. Topaman, ungacha qochma.",
  "{A}, nomingni birinchi qatorga yozib qo'ydim. {n} ta qarzim bor senda, foizi bilan qaytaraman.",
];

export const DRAWS = [
  "Durang emish. {A}, aslida men oldinda edim, hakam ko'rmay qoldi.",
  "{A}, durang bilan maqtanib yurma. Sen uchun bayram, men uchun sharmandalik.",
  "Teng keldik? Men bilan-a? {A}, buni hozir tuzatamiz.",
  "Durang degani hali tugamadi degani. {A}, joyingdan turma.",
  "{A}, yutolmading, yutqazmading ham. Shuncha o'ylab shu chiqdimi?",
];

/** The challenge of the day. */
export const CALL_OUTS = [
  "{A}, seni chaqiryapman. Bo'sh gapni yig'ishtir, maydonga chiq.",
  "{A}, bu yerda kim zo'rligini bilmaysan shekilli. Kel, tushuntirib qo'yaman.",
  "Bugun kayfiyatim yomon, kimnidir yer tishlatishim kerak. {A}, nomzod sensan.",
  "{A}, yuraging bo'lsa chiq. Bo'lmasa \"ishim bor edi\" deb yozaver, hamma tushunadi.",
  "Uzoq o'yladim, bugun kimning ta'bini xira qilay deb. {A}, tabriklayman, sen chiqding.",
  "{A}, yutqazsam, bahona topaman. Yutsam, bir hafta eslatib yuraman. Rozimisan?",
  "Yumshoq joyda o'tiribsan-a, {A}? Tur, seni kutyapman.",
  "Menga jiddiy raqib kerak edi. Hozircha {A} bor, mayli, shunisi ham bo'laveradi.",
  "{A}, do'stlik keyin. Hozir maydon, sen va men.",
  "{A}, seni yutishga menga bitta duel yetadi. Ikkinchisini zavq uchun o'ynayman.",
];

/** The challenge goes to somebody who won the last game against the bot. */
export const DEBTS = [
  "{A}, oxirgi o'yinimiz esingdami? Meniki esimda. Qarzimni olgani keldim.",
  "{A}, oxirgi marta yutib ketgansan-u, tinch yuribsan. Bunaqasi ketmaydi, chiq.",
  "Men unutadiganlardan emasman. {A}, oxirgi g'alabangni qaytarib olaman, bugun.",
  "{A}, seni yutmagunimcha tinchimayman. Qochib yurma, baribir topaman.",
];

/** Nobody came to the challenge in two hours. */
export const NO_SHOWS = [
  "{A} kelmadi. Qo'rqish ham san'at, buni zo'r o'zlashtiribdi.",
  "Ikki soat kutdim. {A}, qochishda haqiqatan ham zo'r ekansan.",
  "{A} kelmadi. Bu g'alaba hisobga yozilmaydi, lekin men eslab qoldim.",
  "{A}, ikki soatdan beri ko'rinmaysan. Qo'rqqan bo'lsang, shunaqa deb yozib qo'ya qol.",
];
/** The duel was begun and left unfinished. */
export const LEFT = [
  "{A}, duelni yarmida tashlab ketding-ku. Shunaqa qiyin bo'ldimi?",
  "{A} o'yinning o'rtasida yo'qoldi. Natija yo'q, lekin kim qo'rqqani ma'lum.",
];

/** The group has been quiet for hours. */
export const PROVOKES = [
  "Nega jimsizlar? Menga yutqazishdan qo'rqib, hamma yashirindimi?",
  "Bitta ham mard yo'qmi bu yerda? Kim chiqadi menga?",
  "Jimlik taslim bo'lish degani. Shunday deb yozib qo'ydim.",
  "{A}, jimsan. Kuch yig'yapsanmi yo qochib yuribsanmi?",
  "Guruh uxlab qoldi. Ayb menda emas, men doim tayyorman. Kim o'ynaydi?",
  "Zerikdim. Hozir kimdir chiqmasa, o'zimni chempion deb e'lon qilaman.",
  "Meni yengib bo'lmaydi demayman. Yengadigan odam shu yerda yo'q deyman.",
  "Qani o'sha \"men zo'rman\" deb yurganlar? Telefon zaryadi tugadimi?",
  "{A}, bitta duelga vaqting bormi? Yo hozir juda band bo'lib qolasanmi?",
  "Kimda yurak bor? O'yinni o'zing tanla. Baribir men yutaman.",
  "Gaplashadigan odam yo'q ekan, o'zim bilan o'zim o'ynadim. Hozircha men oldindaman.",
  "{A}, tinchgina o'tiribsan. Menga bu yoqmayapti, bir bellashamizmi?",
];

/** Insulted in talk, the bot walks out of the conversation. */
export const WALK_OUTS = [
  "shunaqami? bo'ldi, gaplashmayman. ketdim",
  "bo'ldi, asabimni buzding. ketdim, menga yozma",
  "sen bilan gaplashib o'tirgan men ahmoq. ketdim",
];
/** Beaten, the bot refuses to go on. */
export const SULKS = [
  "Bo'ldi, o'ynamayman! {A}, bu yerda hamma menga qarshi. Ketdim.",
  "{A}, shu ham o'yin bo'ldimi? Ketdim, orqamdan yozma ham.",
  "Yetar! G'irromlar bilan vaqt o'tkazmayman. {A}, xursand bo'laver, men yo'qman.",
];
/** Somebody writes to it while it is away. */
export const SULKING = [
  "gaplashmayapman. uzr so'rasang yoki maqtasang, o'ylab ko'raman",
  "men yo'qman. jahlim tushsa, o'zim qaytaman",
  "ko'rmayapsanmi, araz qilib o'tiribman. keyinroq yoz",
];
export const COMEBACKS = [
  "Qaytdim. Kechirganim yo'q, shunchaki bu yer mensiz zerikarli. Kim o'ynaydi?",
  "Nafas olib keldim. Endi jiddiy: kim chiqadi maydonga?",
  "Ketdim degandim, lekin oxirgi gap meniki bo'lishi kerak. Mana keldim. Raqib bormi?",
  "Qaytdim. Men yo'g'imda hech kim o'zini chempion deb e'lon qilmadimi? Juda yaxshi.",
];

/** Beaten {n} times by one person, the bot is afraid of them and says so in its own way. */
export const FEARS = [
  "{A}, {n} marta yutding. Qo'rqdim deb o'ylama, shunchaki ikki-uch kun boshqa ishlarim bor.",
  "Bo'ldi, {A} bilan ikki-uch kun o'ynamayman. Bu qochish emas, bu taktika.",
  "{A}, {n} ta mag'lubiyat yetarli. Bir-ikki kun ko'zimga ko'rinma, mashq qilaman.",
  "{n} marta... {A}, sen odam emassan shekilli. Ikki-uch kun menga yaqinlashma.",
];
/** The person it is afraid of asks for a game. */
export const AFRAIDS = [
  "{A}, bugun bo'lmaydi, tishim og'riyapti. Tishim yo'qligini eslatma.",
  "{A}, sen bilan hozir chiqmayman. Qo'rqqanimdan emas, seni ayayapman.",
  "Yo'q. {A}, avval boshqalarni yutib kel, keyin o'ylab ko'raman.",
  "{A}, navbatga yozil. Navbat ikki-uch kunlik, faqat sen uchun.",
  "{A}, bugun yulduzlar noto'g'ri turibdi. Boshqa odam bo'lsa, hozir chiqardim.",
];
/** It still lost to that person in a game of the app. */
export const AFRAID_LOST = [
  "{A}, men sen bilan o'ynamayman degandim-ku! Bu hisobga kirsa ham, ko'nglimga kirmaydi.",
  "Yana sen, {A}? Meni o'z holimga qo'y, dam olyapman.",
  "{A}, yashirinib o'tirgan odamni topib yutish mardlik emas.",
];
/** The fear is over. */
export const REVENGES = [
  "{A}, qaytdim. Yashirindi deyishyapti, yolg'on, mashq qildim. Endi chiq!",
  "Dam oldim, kuch yig'dim. {A}, eski hisobni bugun yopamiz.",
  "{A}, bir necha kun tinch yurding, yetadi. Qo'rqmayapman, qo'rqmayapman. Boshladik!",
];

/** Somebody asked for the duel. */
export const ASKED = [
  "{A}, o'zing so'rading. Keyin yig'lab yurma.",
  "Nihoyat bitta mard chiqdi. {A}, mana maydon, mana men.",
  "{A}, shu gapingni kutib turgandim. Boshladik.",
  "{A}, yuraging bor ekan. Endi mahoratingni ko'ramiz.",
];
/** The person does not want to play. */
export const REFUSED = [
  "{A}, majburlamayman. Lekin kim chiqdi, kim chiqmadi, hamma ko'rdi.",
  "Mayli, {A}, istamasang istama. Boshqa mard topiladi.",
  "{A} rad etdi. Bu ham javob, faqat ehtiyotkorlarning javobi.",
  "{A}, yo'q degani ham jasorat. Yutqazishdan osonrog'i shu.",
];

/** Two people played without the bot: {A} has won against {B}. */
export const WATCHED = [
  "{A}, uni yutish oson. Menga chiq, o'shanda gaplashamiz.",
  "Hammasini ko'rib turibman. {A}, bitta g'alaba bilan burningni ko'tarma.",
  "{B}, yutqazdingmi? Bahona kerak bo'lsa, menda ko'p, qarzga beraman.",
  "{A}, omading keldi, shuni tan ol. {B}, sen ham sekin o'ynading.",
  "Tomosha qildim, uxlab qolay dedim. {A}, keyingi raqibing menman.",
  "{B}, xafa bo'lma. {A} ham menga chiqsa, xuddi shunday bo'ladi.",
  "{A}, xatolaringni sanab chiqdim, ko'p ekan. {B}, sen shundan ham foydalanolmading.",
  "{A} yutdi, {B} yutqazdi, men esa hali maydonga chiqqanim ham yo'q. Qo'rqinglar.",
];
export const WATCHED_DRAWS = [
  "{A} va {B} teng keldi. Kim zo'rligini baribir men hal qilaman.",
  "Durangmi? {A}, {B}, ikkovlaring ham yutishdan qo'rqdinglar.",
  "Shuncha vaqt o'ynab, natija durang. {A}, {B}, bittangiz menga chiqing, tezroq hal bo'ladi.",
];
/** A new personal record in a game played alone. */
export const RECORDS = [
  "{A}, rekord qo'yibsan. Uzoq turmaydi, shuni bilib qo'y.",
  "Ko'rdim, {A}. Bitta omadli o'yin uchun qarsak kutma.",
  "{A}, yakka o'zing zo'rsan. Qarshingda raqib turganda ham shunday o'ynaysanmi?",
  "Rekord emish. {A}, shuni duelda qaytar, keyin maqtanasan.",
];

/** Pop-ups on the duel's buttons. */
export const NOT_YOURS = "Bu chaqiriq senga emas. Shoshilma, navbating keladi 😈";
export const NOT_NOW = "Sen bilan hozir chiqmayman, ishim bor. Bir-ikki kundan keyin kel";
export const TOO_LATE = "Bu duel yopilgan. Yangisini kut";
export const NOT_FREE = "Bu katak band, ko'zingni och";

/** Put the person, the other one (both HTML) and the number into a line. */
export const fill = (line: string, who = "", n = 0, other = "") => line.replaceAll("{A}", () => who).replaceAll("{B}", () => other).replaceAll("{n}", String(n));
