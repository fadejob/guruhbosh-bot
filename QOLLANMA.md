# GURUHBOSH — foydalanish qo'llanmasi

Guruhning hazilkash a'zosi: gaplashadi, tuzlaydi, latifa aytadi, video topadi, savol beradi va o'yin o'ynatadi. Yozishmalarni o'qib, guruhning ohangini o'rganib boradi.

## O'yinlar
- Guruhda `/oyin` yozing va **O'yinlarni ochish** tugmasini bosing.
- O'yin ochsangiz, guruhga "Qo'shilish" tugmasi bilan taklif boradi.

| O'yin | Qanday o'ynaladi |
|---|---|
| **UNO** (2-8 kishi) | Rangi yoki belgisi mos kartani tashlang. Bitta karta qolsa, UNO tugmasini bosing, aks holda tutib olishadi (+2). +4 ga ishonmasangiz, tekshirsa bo'ladi. |
| **Xodilka** (2-6 kishi) | Tosh tashlab, marraga birinchi yeting. 5 ta taxta bor: Ipak yo'li (uchta sandiq), Dengiz yo'li (shamol), Tungi shahar (metro), Tog' dovoni (ko'chki), Oy (portal). `?` katagida nima qilishni o'zingiz tanlaysiz. Odam yetmasa, o'rnini kompyuter to'ldiradi. |
| **X-O** | 3×3 taxta. Klassik yoki Cheksiz: har kimda 3 ta belgi, to'rtinchisi eskisini o'chiradi. Do'st bilan ikki g'alabagacha yoki kompyuterga qarshi 3 darajada. |
| **Mafiya** (5-12 kishi) | Tunda mafiya tanlaydi, doktor himoya qiladi, detektiv tekshiradi. Kunduzi muhokama va ovoz berish. Odam yetmasa, o'rnini kompyuter to'ldiradi. |
| **Shashka** | Do'st bilan (yurishga 1 daqiqa) yoki kompyuterga qarshi 3 darajada. |
| **Sakrash** | Bosib turing, qo'yib yuboring. O'rtaga tushsa, ball ko'payadi. Duel: hammaga bir xil yo'l, 60 soniya. |
| **Ping-pong** | Barmoq bilan raketkani yon tomonga va oldinga suring, yuqoriga qancha tez siltasangiz, to'p shuncha tez uchadi. 11 ochkogacha. |

## Ballar
| Natija | Ball |
|---|---|
| UNO g'alabasi | 20 dan 40 gacha, o'yinchi ko'p bo'lsa ko'proq |
| Mafiya, Shashka yoki Xodilka g'alabasi | 25, durang 10 |
| Sakrash dueli g'alabasi | 20 |
| X-O (do'st bilan) | g'alaba 15, durang 5, yutqazsa 2 |
| Yutqazgan ham o'ynagani uchun | 5 |
| UNO, Mafiya, Xodilkada faqat kompyuterlar bilan | g'alaba 15, yutqazsa 3 |
| Kompyuterga qarshi (Shashka, X-O, Ping-pong) | oson 5, o'rta 10, qiyin 15; durang 5, yutqazsa 2 |
| Sakrash (yakka) | har 4 ochko uchun 1 ball, 25 gacha |
| Yakka o'yinlardan kuniga | jami 100 gacha (admin panelda o'zgaradi) |

Reyting web app ichida: bugungi va jami, har bir o'yin bo'yicha alohida.

## Bot bilan gaplashish
- `@kuldir_bizni_bot` deb belgilang yoki xabariga **reply** qiling. Aynan yozgan gapingizga qisqa javob beradi. Kayfiyati har safar tasodifiy: jahl, kulgi, hayrat, kinoya va boshqalar. Xafa odamga faqat dalda beradi.
- **Latifa:** botni belgilab, "latifa ayt" yoki "futbol haqida latifa ayt" deb yozing. Qahramoni guruhdagi odam bo'ladi. Latifa yoqmasa, unga "tushunmadim" yoki "manosiz" deb reply qiling: bot uni bu guruhda boshqa aytmaydi.
- **Tuzlash:** botni belgilab, "Azizni roast qil" yoki shunchaki "roast qil" deb yozing. Ism aytilmasa, kimni tuzlashni o'zi tanlaydi.
- **Video:** botni belgilab, "video tashla futbol haqida" deb yozing.
- `/roast @user` yoki xabarga reply + `/roast` o'sha odamni tuzlaydi, `/roastme` o'zingizni.

## O'zi nima qiladi
- O'zidan faqat aniq narsa bilan chiqadi: ertalabki chaqiriq, latifa, mantiqiy savol, duel, o'yinga taklif va natijalar. Boshqa gap yozmaydi, videoni faqat so'rasangiz tashlaydi.
- Ertalab 8:15-9:00 da kunni ochadi: qatnashishga chaqiradi va bu hafta kim oldinda ekanini aytadi. Kunduzi 15:00-16:00 da o'yinga taklif qiladi.
- Kuniga bitta latifa aytadi, 9:00 dan 18:00 gacha tasodifiy vaqtda.
- Kuniga 3 ta mantiqiy savol beradi, har birida 4 variant va bitta urinish.
- **Har kuni soat 19:30 da natijalar:** to'g'ri javoblar, kim nima degani va kunning ballari. Eng past ball olgan tuzlanadi.
- **Yakshanba kuni 19:35 da haftalik ballar:** savollar va duellardan yig'ilgan ballar qo'shib hisoblanadi, hafta g'olibi e'lon qilinadi. Har to'g'ri javob 5 ball, duel ballari yuqoridagi jadvaldagidek (Sakrash dueli va do'st bilan Shashka).
- Kuniga 2 marta kun duelini e'lon qiladi (11:00-12:30 va 17:30-18:30 oralig'ida): ikki a'zoni belgilaydi, soatini aytadi va maydon tugmasini beradi. Stolga faqat shu ikki kishi o'tiradi, qolganlar tomosha qiladi. Vaqti kelganda kelmagan raqibni chaqiradi, oxirida g'olibni e'lon qiladi.
- Xabariga 😂 yoki 👎 bossangiz, keyingi videolarni shunga qarab tanlaydi.
- 23:00 dan 08:00 gacha o'zidan yozmaydi, chaqirsangiz javob beradi.

## Qoidalar
- Bot so'kinmaydi, tashqi ko'rinish, millat, din, oila ustidan kulmaydi.
- Bir odam daqiqasiga 6 martadan ko'p chaqirsa, bot vaqtincha javob bermaydi (bu son admin panelda o'zgaradi).

## Admin panel
Bot egasi uchun: https://guruhbosh-bot.vercel.app, admin paroli bilan kiriladi. Guruhni tanlang:
- **Limitlar:** bir odam va butun guruh botga daqiqasiga, kuniga necha marta murojaat qilishi, tuzlash, meme va yakka o'yin ballari. Kunlik latifa, savollar, tuzlash va memeni o'chirib qo'ysa ham bo'ladi.
- **Xotira:** bot guruh va odamlar haqida nimalarni bilishini ko'rish, qidirish, tuzatish, o'chirish yoki yangi narsa qo'shish. Hammasini birdan tozalash ham shu yerda.
- **Guruhdan chiqish:** bot guruhdan chiqadi, ballar va xotira saqlanadi. Keyin xohlasangiz, ma'lumotlarini ham o'chirasiz.

## Muammo bo'lsa
- Javob bermasa: bot admin ekanini tekshiring va `/help` yozing.
- "Miyam qizib ketdi" desa, AI limiti tugagan: 1 daqiqadan keyin qayta yozing.
