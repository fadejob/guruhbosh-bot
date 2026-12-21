# Deployment (Ubuntu VPS + Docker)

## 1. Server
```bash
sudo apt update && sudo apt install -y docker.io docker-compose-plugin git
git clone <repo> guruhbosh && cd guruhbosh
cp .env.example .env && nano .env
```

## 2. Rejim tanlash
**Polling (oddiy, bitta server):** `TELEGRAM_MODE=polling`. Ochiq port yoki domen shart emas.

**Webhook (production, ko'p trafik):**
```
TELEGRAM_MODE=webhook
PUBLIC_URL=https://bot.example.com
TELEGRAM_WEBHOOK_SECRET=<uzun tasodifiy satr>
```
Nginx/Caddy orqali `https://bot.example.com` → `127.0.0.1:3100`. Worker ishga tushganda webhook'ni o'zi o'rnatadi. Route Handler update'ni darhol queue'ga yozib 200 qaytaradi; qayta ishlash worker'da.

Caddy misoli:
```
bot.example.com {
  reverse_proxy 127.0.0.1:3100
}
```

## 3. Ishga tushirish
```bash
docker compose up -d --build
docker compose logs -f worker
curl -s localhost:3100/api/health
```
`migrate` servisi `prisma db push` ni bajaradi (Supabase `DIRECT_URL` orqali).

## 4. Yangilash
```bash
git pull && docker compose up -d --build
```
BullMQ navbatlari Redis AOF'da saqlanadi — restartda vazifalar yo'qolmaydi. Update dedupe Redis + `bot_events` jadvali orqali.

## 5. Monitoring
- `SENTRY_DSN` — xatolar Sentry'ga.
- Strukturali JSON loglar (pino): `docker compose logs worker`.
- `/` — admin dashboard (`ADMIN_PASSWORD`), `/api/health` — DB, Redis, queue holati.
- `ai_interactions`, `usage_logs` jadvallari — har bir AI chaqiruv: model, tokenlar, latency, xato.

## 6. Mistral talablari
Free tarifda API faqat **pay-as-you-go** yoqilganda ishlaydi: admin.mistral.ai → Subscription → API pay-as-you-go → Enable (to'lov usuli kerak). Busiz har bir so'rov `429 rate_limited` qaytaradi; bot ishlashda davom etadi, lekin AI javoblari o'rniga fallback matnlar chiqadi.
