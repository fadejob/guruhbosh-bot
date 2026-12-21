# GURUHBOSH — foydalanish qo'llanmasi

Guruhning AI hazilkash a'zosi. Guruhdagilarni taniydi, eski chatni eslaydi, hazil qiladi, o'yin o'ynatadi va reyting yuritadi.

## Bot bilan gaplashish
- `@kuldir_bizni_bot` deb tag qiling yoki bot xabariga **reply** qiling — albatta javob beradi.
- O'zi ham ba'zan suhbatga qo'shiladi (sozlamalarda yoqiladi/o'chiriladi).
- Ovozli xabar, rasm va @ovozqanibot ovozlarini tushunadi; mos joyda o'sha ovozlarni o'zi qaytarib yuboradi.

## Hazil
| Buyruq | Nima qiladi |
|---|---|
| `/roast @user` yoki xabarga reply + `/roast` | Do'stona "tuzlash" |
| `/roastme` | O'zingizni roast qildirish |
| `/meme g'oya` | AI rasm + yozuvli meme (bo'sh qoldirilsa — oxirgi suhbatdan) |
| `/bashorat` | Kulgili bashorat |

## O'yinlar — `/oyin nomi`, to'xtatish: `/stop`
| Buyruq | O'yin |
|---|---|
| `/oyin rost` | Rost yoki Jur'at |
| `/oyin kim` | Kim ko'proq? |
| `/oyin emoji` | Emoji film |
| `/oyin 2r1y` | 2 ta rost, 1 ta yolg'on |
| `/oyin soz` | So'z zanjiri |
| `/oyin quiz` | Tezkor savol-javob |
| `/oyin kimman` | Kimman? |
| `/oyin battle @a @b` | Roast Battle |
| `/oyin topshiriq` | Tasodifiy topshiriq |
| `/oyin sirli` | Sirli ishtirokchi |

## Reyting
- `/reyting` — haftalik; `/reyting kun|oy|umumiy`
- `/profil` — XP, level, g'alabalar
- XP: faol yozish, o'yinda yutish, roast battle g'alabasi.

## Xotira va maxfiylik
| Buyruq | Nima qiladi |
|---|---|
| `/eslab men futbolni yaxshi ko'raman` | Bot siz haqingizda eslab qoladi |
| `/xotiram` | Bot siz haqingizda nimani biladi |
| `/unut` | Siz haqingizdagi xotirani o'chiradi |
| `/roastoff`, `/roaston` | Roastdan chiqish / qaytish |
| `/tarix` | Eski chatdan qanchasi o'qilgani |
| `/ovozlar` | O'rganilgan ovozli memlar |

Telefon, karta, parol kabi ma'lumotlar saqlanmaydi va AIga yuborilmaydi.

## Adminlar uchun
| Buyruq | Nima qiladi |
|---|---|
| `/sozlamalar` | Tugmalar bilan: o'zi gapirishi, roast, meme, o'yinlar, salomlashish, kunlik postlar |
| `/tinch 23 8` | 23:00–08:00 o'zidan gapirmaydi (`/tinch off` — o'chirish) |
| reply + `/cheklash 60` | O'sha odam 60 daqiqa bot bilan gaplasha olmaydi; `/ruxsat` — bekor |
| `/hisobot` | Haftalik hisobotni hozir chiqaradi (o'zi har juma 19:00 da) |
| `/xotira_tozalash` | Guruh xotirasini butunlay o'chiradi |
| `/tarix_ulash` | Import qilingan eski chatni guruhga ulaydi |

## O'zi nima qiladi
- Yangi a'zoni hazil bilan kutib oladi.
- Guruh uzoq jim qolsa — savol beradi yoki o'yin taklif qiladi.
- Har juma: haftaning eng faollari va kulgili lahzalari.

## Muammo bo'lsa
- Javob bermasa: bot admin ekanini tekshiring, keyin `/help` yozing.
- "Miyam qizib ketdi" desa — AI limiti; 1 daqiqadan keyin qayta urinib ko'ring.
- Meme 30 soniyagacha chiziladi; bepul rasm xizmati 45 soniyada 1 ta rasm beradi.
- Server holati: https://guruhbosh-bot.vercel.app/api/health
- Admin panel: https://guruhbosh-bot.vercel.app (parol `.env` dagi `ADMIN_PASSWORD`)
