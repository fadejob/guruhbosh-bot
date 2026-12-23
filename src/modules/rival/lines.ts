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
  "Maydon tayyor, chiroqlar yongan, faqat bitta jasur yetishmayapti. {A}, bugun o'sha jasur senmisan?",
  "{A}, bugun taxtga qo'l cho'zish uchun yaxshi kun. Faqat bilib qo'y: taxtda men o'tiribman.",
  "Tarix bugun ikki nomni yozadi: g'olib Zarda va mardona kurashgan {A}. Kel, shu sahifani birga ochamiz!",
  "Eshityapsanmi, qanday jimlik? Bu mening oldimdagi sukunat. {A}, yuraging dosh bersa, maydonga chiq!",
  "{A}, cho'qqida havo juda toza. Yolg'iz zerikdim, chiqib ko'r, qaytib tushishingga o'zim yordam beraman.",
  "Bugun menga oddiy raqib emas, munosib raqib kerak. {A}, tanlovim senga tushdi, meni uyaltirma!",
  "Bir tomonda men, yengilmas Zarda. Qarshimda esa {A}. Bugun afsona tug'iladimi yoki yana men yutamanmi?",
  "{A}, sherning uyasiga kirish uchun jasorat kerak, chiqish uchun esa omad. Birinchisi senda bormi?",
  "Bo'ron kelyapti, ismi Zarda. {A}, qochsang ham bo'ladi, lekin mardlar bo'ronga qarab yuradi!",
  "Qilichim qinida zanglab ketdi, munosib jang yo'q. {A}, kel, bugun ikkimiz ham kuchimizni eslaymiz!",
  "{A}, g'alaba nutqimni yozib bo'ldim, faqat raqibning ismi bo'sh turibdi. Seniki juda yarashadi.",
  "Mardlik gapda emas, maydonda bilinadi. {A}, men shu yerdaman, so'z endi senga!",
];

/** The challenge goes to somebody who won the last game against the bot. */
export const DEBTS = [
  "{A}, oxirgi jangda toj sening qo'lingga o'tdi. Bugun uni qaytarib olgani keldim, mahkam ushla!",
  "Mag'lubiyatni unutmadim, uni qilichdek charxladim. {A}, bugun o'sha qilich bilan qaytdim!",
  "Sherni bir marta yengish mumkin, lekin u albatta qaytib keladi. {A}, eshigingda turibman, maydonga chiq!",
  "{A}, o'tgan g'alabang chiroyli edi, tan olaman. Shuning uchun uni tortib olish yana ham shirin bo'ladi!",
  "Oramizda yopilmagan hisob bor. {A}, bugun yo sen haqligingni isbotlaysan, yo men tojimni olib ketaman!",
  "{A}, o'sha kundan beri g'alaba qo'shig'im yarmida to'xtab turibdi. Kel, bugun oxirigacha aytaman!",
];

/** Nobody came to the challenge in two hours. */
export const NO_SHOWS = [
  "{A} kelmadi. Qo'rqish ham san'at, buni zo'r o'zlashtiribdi.",
  "Ikki soat kutdim. {A}, qochishda haqiqatan ham zo'r ekansan.",
  "{A} kelmadi. Bu g'alaba hisobga yozilmaydi, lekin men eslab qoldim.",
  "{A}, ikki soatdan beri ko'rinmaysan. Qo'rqqan bo'lsang, shunaqa deb yozib qo'ya qol.",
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

/** Beaten three times or more in a row by this person, it still comes for more. */
export const REVENGES = [
  "{A}, ketma-ket yutding, qoyil. Lekin haqiqiy jangchi yiqilganda emas, turmay qolganda yutqazadi. Men esa turdim!",
  "Necha marta yiqilsam, shuncha marta kuchliroq turaman. {A}, bu safar qarshingda butunlay boshqa Zarda turibdi!",
  "{A}, g'alabalaring devorini ko'rdim, baland ekan. Bugun uni birinchi g'ishtidan buzishni boshlayman!",
  "Tong otishidan oldin eng qorong'i payt bo'ladi. {A}, mening tongim bugun otadi, maydonga chiq!",
  "Afsonalar oson g'alabadan tug'ilmaydi. {A}, sen mening eng qiyin bobimsan, bugun uni yopaman!",
  "{A}, meni sindim deb o'ylama. Po'lat zarbadan toblanadi, men esa sendan ancha zarba yedim. Boshladik!",
];

/** Somebody asked for the duel. */
export const ASKED = [
  "Nihoyat bir mard ovoz berdi! {A}, chaqirig'ingni qabul qildim. Maydon ochiq, orqaga yo'l yo'q!",
  "{A}, sherni uyg'otding. Endi jasorating so'zdami yoki yurakda ekanini maydon ko'rsatadi!",
  "Jasoratingga ta'zim, {A}. Endi bor kuchingni yig', chunki men yarim kuch bilan o'ynamayman!",
  "{A}, o'zing so'rading, demak yuraging bor. Eng zo'r o'yiningni ko'rsat, menga kamrog'i qiziq emas!",
  "Mana, haqiqiy jangchining gapi! {A}, taxtim ham, tojim ham shu yerda. Olib ko'r-chi!",
  "Chaqiriq eshitildi, qilichlar qinidan chiqdi. {A}, bugun sen bilan men gaplashmaymiz, o'yin gapiradi!",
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
export const TOO_LATE = "Bu duel yopilgan. Yangisini kut";
export const IN_APP = "O'yinlar endi faqat ilovada. /oyin deb yoz, kutyapman 😈";

/** Put the person, the other one (both HTML) and the number into a line. */
export const fill = (line: string, who = "", n = 0, other = "") => line.replaceAll("{A}", () => who).replaceAll("{B}", () => other).replaceAll("{n}", String(n));
