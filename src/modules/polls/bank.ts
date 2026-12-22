/** Ready polls and contest questions: they need no AI, so nothing in them is made up. */
export interface PollIdea {
  question: string;
  /** "{M}" = the members of the group, one option each */
  options: string[];
  many?: boolean;
}

export const POLLS: PollIdea[] = [
  { question: "Bugun menga birinchi bo'lib kim yutqazadi?", options: ["{M}", "Hech kim, bugun qochaman deyman"] },
  { question: "Guruhda eng ko'p bahona topadigan odam kim?", options: ["{M}", "Zarda, tan olamiz"] },
  { question: "Meni nima bilan yutmoqchisiz?", options: ["Mahorat bilan", "Omad bilan", "G'irromlik bilan", "Yutolmaymiz, ochig'i"] },
  { question: "Bugun qaysi o'yinda jang qilamiz?", options: ["X-O", "Shashka", "UNO", "Sakrash", "Ping-pong", "Xodilka", "Mafiya"], many: true },
  { question: "Yutqazsam, qaysi bahonamga ishonasiz?", options: ["Internet yomon edi", "Quyosh ko'zimga tushdi", "Ataylab yutqazdim", "Hech qaysisiga"], many: true },
  { question: "Kim xabarga eng kech javob beradi?", options: ["{M}", "Hammamiz bir xilmiz"] },
  { question: "Choymi yoki kofe?", options: ["Ko'k choy", "Qora choy", "Kofe", "Suv, sog'liq muhim"] },
  { question: "Ertalab turganda birinchi nima qilasiz?", options: ["Telefonni ochaman", "Yana besh daqiqa uxlayman", "Yuz yuvaman", "Zardani yutish rejasini tuzaman"] },
  { question: "Kim bugun eng jim?", options: ["{M}", "Zarda, lekin hozir gapiradi"] },
  { question: "Palovga nima shart?", options: ["Qazi", "Achchiq chuchuk", "Bedana tuxum", "Katta qoshiq"], many: true },
  { question: "Kechasi soat 23:00 da siz nima qilasiz?", options: ["Uxlayman", "Video ko'raman", "Ovqat qidiraman", "Ertangi kundan qo'rqaman"] },
  { question: "Orangizda eng qaysar kim?", options: ["{M}", "Zarda, bahslashmayman"] },
  { question: "Yutgan odamga nima beramiz?", options: ["Qarsak", "Bir piyola choy", "Bir hafta maqtanish huquqi", "Hech narsa, meni yutgan bo'lsa"] },
  { question: "Qaysi biri qiyinroq?", options: ["Ertalab turish", "Birinchi bo'lib uzr so'rash", "Meni yutish", "Dushanba kuni ishlash"] },
  { question: "Dam olish kuni eng yaxshi reja?", options: ["Uxlash", "Tabiatga chiqish", "Mehmonga borish", "Kun bo'yi o'yin"] },
  { question: "Kim duelga chaqirsa, qochadi?", options: ["{M}", "Hech kim qochmaydi", "Zarda ham qochib turadi"] },
  { question: "Telefon zaryadi 5 foiz qoldi. Nima qilasiz?", options: ["Zaryadlovchi qidiraman", "Yorug'likni pasaytiraman", "Yana bitta video ko'raman", "Taqdirga tan beraman"] },
  { question: "Qaysi ovqat bilan menga pora berish mumkin edi?", options: ["Somsa", "Manti", "Shashlik", "Pora olmayman, faqat g'alaba"] },
  { question: "Eng yomon odat qaysi?", options: ["Kechikish", "Xabarni o'qib javob bermaslik", "Gapni bo'lish", "Yutqazib bahona topish"] },
  { question: "Bir kunga boshqa odam bo'lsangiz, kim bo'lardingiz?", options: ["{M}", "Zarda", "O'zim yaxshiman"] },
  { question: "Qish yaxshimi yoki yoz?", options: ["Qish", "Yoz", "Bahor", "Kuz"] },
  { question: "Bugungi kayfiyat qanaqa?", options: ["Zo'r", "O'rtacha", "Charchaganman", "Kim bilan urishsam deb turibman"] },
  { question: "Guruhda kim eng ko'p yutadi deb o'ylaysiz?", options: ["{M}", "Zarda, albatta"] },
  { question: "Men bilan qanday gaplashish kerak?", options: ["Hurmat bilan", "Ehtiyot bo'lib", "Umuman gaplashmaslik kerak", "O'yinda gaplashamiz"] },
];

/** The right answer stands first; shuffled before posting. */
export const CONTEST: { q: string; o: [string, string, string, string] }[] = [
  { q: "Eng katta okean qaysi?", o: ["Tinch okeani", "Atlantika okeani", "Hind okeani", "Shimoliy Muz okeani"] },
  { q: "Quyoshga eng yaqin sayyora qaysi?", o: ["Merkuriy", "Venera", "Mars", "Yer"] },
  { q: "Odam tanasidagi eng katta a'zo qaysi?", o: ["Teri", "Jigar", "O'pka", "Yurak"] },
  { q: "Shaxmat taxtasida nechta katak bor?", o: ["64", "48", "72", "81"] },
  { q: "Quruqlikdagi eng tez hayvon qaysi?", o: ["Gepard", "Sher", "Ot", "Bo'ri"] },
  { q: "Futbolda bitta jamoadan maydonda nechta o'yinchi bo'ladi?", o: ["11", "10", "12", "9"] },
  { q: "Suvning kimyoviy formulasi qaysi?", o: ["H2O", "CO2", "O2", "NaCl"] },
  { q: "Bir sutkada necha soniya bor?", o: ["86 400", "84 600", "36 000", "64 800"] },
  { q: "Alisher Navoiy qaysi shaharda tug'ilgan?", o: ["Hirot", "Samarqand", "Buxoro", "Toshkent"] },
  { q: "\"O'tkan kunlar\" romanini kim yozgan?", o: ["Abdulla Qodiriy", "Cho'lpon", "Oybek", "G'afur G'ulom"] },
  { q: "Mirzo Ulug'bek rasadxonasi qaysi shaharda?", o: ["Samarqand", "Buxoro", "Xiva", "Toshkent"] },
  { q: "Quyosh sistemasidagi eng katta sayyora qaysi?", o: ["Yupiter", "Saturn", "Neptun", "Uran"] },
  { q: "Afrikadagi eng baland tog' qaysi?", o: ["Kilimanjaro", "Everest", "Elbrus", "Monblan"] },
  { q: "Odam yuragi nechta bo'lmadan iborat?", o: ["4", "2", "3", "5"] },
  { q: "Eyfel minorasi qaysi shaharda?", o: ["Parij", "London", "Rim", "Berlin"] },
  { q: "Aholisi eng ko'p davlat qaysi?", o: ["Hindiston", "Xitoy", "AQSh", "Indoneziya"] },
  { q: "Basketbolda bitta jamoadan maydonda nechta o'yinchi bo'ladi?", o: ["5", "6", "7", "4"] },
  { q: "Olimpiya bayrog'ida nechta halqa bor?", o: ["5", "4", "6", "7"] },
  { q: "Oltinning kimyoviy belgisi qaysi?", o: ["Au", "Ag", "Fe", "Cu"] },
  { q: "Eng kichik tub son qaysi?", o: ["2", "1", "3", "0"] },
  { q: "Havoda eng ko'p qaysi gaz bor?", o: ["Azot", "Kislorod", "Karbonat angidrid", "Vodorod"] },
  { q: "Xiva qaysi viloyatda?", o: ["Xorazm", "Buxoro", "Navoiy", "Samarqand"] },
  { q: "Sakkizoyoqning nechta yuragi bor?", o: ["3", "1", "2", "8"] },
  { q: "Avstraliya poytaxti qaysi shahar?", o: ["Kanberra", "Sidney", "Melburn", "Pert"] },
  { q: "Turkiya poytaxti qaysi shahar?", o: ["Anqara", "Istanbul", "Izmir", "Antalya"] },
  { q: "\"Mona Liza\" rasmini kim chizgan?", o: ["Leonardo da Vinchi", "Mikelanjelo", "Rafael", "Van Gog"] },
  { q: "Kabisa yilida nechta kun bor?", o: ["366", "365", "364", "367"] },
  { q: "Oyga birinchi bo'lib kim qadam qo'ygan?", o: ["Nil Armstrong", "Yuriy Gagarin", "Bazz Oldrin", "Maykl Kollinz"] },
  { q: "Koinotga birinchi bo'lib kim chiqqan?", o: ["Yuriy Gagarin", "Nil Armstrong", "German Titov", "Aleksey Leonov"] },
  { q: "Bu qushlardan qaysi biri ucha olmaydi?", o: ["Pingvin", "Laylak", "Burgut", "Kaptar"] },
  { q: "Bir gektar necha kvadrat metr?", o: ["10 000", "1 000", "100", "100 000"] },
  { q: "Algebra faniga kim asos solgan?", o: ["Al-Xorazmiy", "Ibn Sino", "Beruniy", "Mirzo Ulug'bek"] },
  { q: "\"Tib qonunlari\" kitobini kim yozgan?", o: ["Ibn Sino", "Beruniy", "Al-Xorazmiy", "Forobiy"] },
  { q: "Odam tanasidagi eng uzun suyak qaysi?", o: ["Son suyagi", "Yelka suyagi", "Bilak suyagi", "Boldir suyagi"] },
  { q: "O'zbekiston mustaqilligi qaysi yilda e'lon qilingan?", o: ["1991", "1990", "1992", "1989"] },
  { q: "Yaponiya poytaxti qaysi shahar?", o: ["Tokio", "Osaka", "Kioto", "Seul"] },
];

/** The rival's word on a closed poll. */
export const POLL_ENDS = [
  "Men boshqacha o'ylagandim, lekin mayli, bu safar indamayman.",
  "Ko'pchilik haq degani emas. Haq odam bitta, u ham menman.",
  "Natijani tan olaman. O'yindagisini emas, faqat shunisini.",
  "Qiziq fikr ekan. Keyingi safar mendan so'ranglar, tezroq hal qilamiz.",
  "Shuncha ovoz, bitta ham menga maslahat bermadi.",
];
export const POLL_EMPTY = [
  "So'rovnomaga hech kim javob bermadi. Fikringiz yo'qmi yoki yurakmi?",
  "Uch soat kutdim, bitta ham ovoz yo'q. O'zim hal qildim, xafa bo'lmanglar.",
];
export const CONTEST_WON = [
  "Bilar ekansiz. Lekin maydonda bilim emas, yurak kerak.",
  "To'g'ri topibsiz. Menda ham shu javob bor edi, shunchaki aytmadim.",
  "Qoyil demayman, lekin yomon emas.",
];
export const CONTEST_LOST = [
  "Hech kim topolmadi. Endi kim kuchsiz ekani ma'lum bo'ldi.",
  "Bitta ham to'g'ri javob yo'q. Menga ichim achidi, rostdan.",
];
