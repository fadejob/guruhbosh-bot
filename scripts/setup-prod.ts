/**
 * One-time (safe to repeat) production setup: npx tsx scripts/setup-prod.ts
 *  - Supabase: a per-minute pg_cron job that wakes the scheduler only when something is due
 *  - Supabase: row level security on every table (the app connects as the owner and is not affected)
 *  - Telegram: commands, menu button, webhook update types
 */
import { env } from "../src/lib/env";
import { prisma } from "../src/lib/infra";
import { tg } from "../src/modules/telegram/api";
import { BOT_COMMANDS } from "../src/modules/telegram/bot";

const url = process.env.PROD_URL ?? "https://guruhbosh-bot.vercel.app";
const sql = (q: string) => prisma.$executeRawUnsafe(q);

await sql(`create extension if not exists pg_net`);
await sql(`create extension if not exists pg_cron`);
await prisma.$queryRawUnsafe(`select cron.schedule('guruhbosh-tick', '* * * * *', $$
  select net.http_get(url := '${url}/api/cron/tick', timeout_milliseconds := 20000)
  where extract(minute from now())::int % 10 = 0
     or exists (select 1 from public.scheduled_events where not done and "runAt" <= now())
$$)::text`);
await prisma.$queryRawUnsafe(`select cron.schedule('guruhbosh-clean', '17 3 * * *', $$
  delete from cron.job_run_details where end_time < now() - interval '2 days';
  delete from public.game_rooms where "updatedAt" < now() - interval '2 days'
$$)::text`);

const open = await prisma.$queryRawUnsafe<{ t: string }[]>(`select relname::text t from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity`);
for (const { t } of open) await sql(`alter table public."${t}" enable row level security`);

const api = tg();
await api.setMyName("Zarda");
await api.setMyCommands(BOT_COMMANDS, { scope: { type: "all_group_chats" } });
await api.setMyCommands(BOT_COMMANDS.filter((c) => !c.command.startsWith("roast")), { scope: { type: "default" } });
await api.setChatMenuButton({ menu_button: { type: "web_app", text: "O'yinlar", web_app: { url: `${url}/play` } } });
const secret = process.env.TELEGRAM_WEBHOOK_SECRET_PROD ?? env().TELEGRAM_WEBHOOK_SECRET;
if (!secret) throw new Error("webhook secret missing");
await api.setWebhook(`${url}/api/telegram/webhook`, { secret_token: secret, allowed_updates: ["message", "callback_query", "my_chat_member", "chat_member", "message_reaction", "poll_answer"] });

const jobs = await prisma.$queryRawUnsafe<{ jobname: string; active: boolean }[]>(`select jobname::text, active from cron.job`);
const hook = await api.getWebhookInfo();
console.log({ jobs, rlsEnabledNow: open.length, webhook: hook.url, updates: hook.allowed_updates, pending: hook.pending_update_count, lastError: hook.last_error_message });
await prisma.$disconnect();
