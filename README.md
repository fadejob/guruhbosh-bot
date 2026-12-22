# GURUHBOSH — AI Telegram comedian

Do'stlar guruhlari uchun avtonom AI hazilkash bot. Next.js (App Router, TypeScript) + grammY + Mistral AI + Supabase Postgres (Prisma) + Redis/BullMQ.

## Arxitektura

```
Telegram ──(polling yoki webhook)──► worker: grammY bot
                                        │ 1. dedupe (Redis NX + bot_events PK)
                                        │ 2. users / groups / group_members upsert
                                        │ 3. messages ga yozish (shaxsiy ma'lumot redaksiyasi)
                                        │ 4. o'yin bormi? → games engine
                                        │ 5. javob kerakmi? (mention / reply / ambient gate)
                                        ▼
                              BullMQ "ai" queue (Redis, restartda yo'qolmaydi)
                                        │  guruh bo'yicha Redis lock → tartibli javoblar
                                        ▼
         comedian · memes · roast · games · context(memory) · scheduler
                                        │
                     Mistral API (chat JSON, vision, voxtral, embed, image_generation)
```

| Modul | Fayl | Vazifa |
|---|---|---|
| telegram | `src/modules/telegram/*` | bot, buyruqlar, ingest, API wrapper |
| ai | `src/modules/ai/*` | Mistral client (timeout, retry, circuit breaker), persona, zod JSON sxemalar |
| comedian | `src/modules/comedian/*` | javob qarori, welcome, idle, bashorat, haftalik hisobot, media (ovoz/rasm) |
| context | `src/modules/context/memory.ts` | short-term, long-term, embedding retrieval, summarisation, cleanup |
| mentions | `src/modules/mentions/mentions.ts` | `{{u:ID}}` → mention, faqat guruh a'zolari, ikki xil ism → mention yo'q |
| memes | `src/modules/memes/meme.ts` | g'oya → prompt → rasm → caption overlay → storage → Telegram |
| roast | `src/modules/roast/roast.ts` | roast, rozilik (`/roastoff`) |
| games | `src/modules/games/*` | 10 ta o'yin, holat DB'da, taymerlar BullMQ delayed jobs |
| scoring | `src/modules/scoring/xp.ts` | XP, level, anti-spam, kunlik/haftalik/oylik/umumiy reyting |
| scheduler | `src/modules/scheduler/scheduler.ts` | jimlikda gap boshlash, haftalik hisobot, xotira yangilash |
| moderation | `src/modules/moderation/moderation.ts` | redaksiya, xavfsiz chiqish, rate limit, takror hazil filtri |
| admin | `src/modules/admin/*`, `src/app/(admin)` | veb-panel: limitlar, xotira boshqaruvi, guruhdan chiqish |
| storage | `src/modules/storage/storage.ts` | S3-compatible yoki lokal disk |

## Ishga tushirish (lokal)

```bash
npm install
cp .env.example .env        # qiymatlarni to'ldiring
npx prisma db push          # jadvallar
redis-server --appendonly yes
npm run worker              # bot + queue + scheduler
npm run build && npm start  # dashboard / health / webhook (port 3100)
```

Tekshiruvlar: `npm run check` (typecheck + lint + unit), integratsiya: `RUN_INTEGRATION=1 npx vitest run`, Mistral jonli test: `npx tsx scripts/smoke-ai.ts`.

## BotFather sozlamalari
- `/setprivacy` → **Disable** (guruhdagi barcha xabarlarni ko'rish uchun) — bajarilgan.
- Botni guruhga qo'shib **admin** qiling (xabarlarni o'qish, pin, o'chirish uchun).

## Guruhdagi buyruqlar
`/help` da to'liq ro'yxat. Asosiylari: `/roast`, `/roastme`, `/meme`, `/oyin`, `/reyting`, `/profil`, `/bashorat`, `/eslab`, `/xotiram`, `/unut`, `/roastoff`; adminlar: `/sozlamalar`, `/tinch`, `/cheklash`, `/ruxsat`, `/xotira_tozalash`, `/hisobot`.

## Xavfsizlik va maxfiylik
- Har bir so'rov va jadval `group_id` bilan ajratilgan; retrieval faqat o'sha guruh embedding'lari ustida.
- Telefon, karta, email, token, parol, pasport AI kontekstiga tushishdan oldin redaksiya qilinadi.
- AI taxmini (`source=inferred`) hech qachon fakt sifatida saqlanmaydi va promptda "TAXMIN" deb belgilanadi.
- Foydalanuvchi `/xotiram` bilan o'z xotirasini ko'radi, `/unut` bilan o'chiradi va profillashdan chiqadi.
- Bot va boshqa botlarning xabarlari hech qachon AI trigger bo'lmaydi (cheksiz sikl yo'q).
- Mistral ishlamasa: circuit breaker, fallback javoblar; saqlash, o'yin hisoblari, reyting, admin funksiyalar ishlashda davom etadi.

Deployment: [DEPLOY.md](DEPLOY.md).

## Eski yozishmalarni import qilish (kontekst uchun)
```bash
npx tsx scripts/import-export.ts "C:/.../ChatExport_2026-12-21" "C:/.../ChatExport_2026-12-21 (1)"
```
- Telegram Desktop HTML eksporti o'qiladi, takrorlar hash bilan tashlanadi, ovozli xabarlar `storage/imports` ga nusxalanadi → `imported_messages`.
- Bot nomi bir xil guruhga qo'shilganda tarix avtomatik ulanadi (yoki admin: `/tarix_ulash`).
- Ulangandan keyin scheduler tarixni 150 xabarlik bo'laklarda AI bilan o'qib, ichki hazillar, laqablar, qiziqishlar va voqealarni xotiraga yozadi (ovozlilarni Voxtral bilan matnga aylantirib). Holat: `/tarix`.
- AI'siz ham: tarix statistikasi va joriy suhbatga mos eski xabarlar har bir promptga qo'shiladi.
- Eksportda Telegram ID yo'q, shuning uchun ismlar a'zolarga `member_aliases` orqali faqat bir ma'noli mos kelganda bog'lanadi.

## @ovozqanibot bilan ishlash
- `via @ovozqanibot` orqali yuborilgan ovozli memlar `voice_clips` kutubxonasiga yoziladi, har biri bir marta transkripsiya qilinadi (keshlanadi).
- Bot o'zi ham vaziyatga mos bo'lsa matn o'rniga shu ovozlardan birini qayta yuboradi (Telegram file_id qayta ishlatiladi). Ro'yxat: `/ovozlar`.
- Boshqa ovoz botlarini qo'shish: `.env` → `VOICE_BOTS=ovozqanibot,boshqabot`.
