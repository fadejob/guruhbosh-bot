import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.string().default("development"),
  TELEGRAM_BOT_TOKEN: z.string().min(20),
  TELEGRAM_MODE: z.enum(["polling", "webhook"]).default("polling"),
  TELEGRAM_WEBHOOK_SECRET: z.string().optional(),
  PUBLIC_URL: z.string().optional(),
  MISTRAL_API_KEY: z.string().min(10),
  MISTRAL_CHAT_MODEL: z.string().default("mistral-medium-latest"),
  MISTRAL_FAST_MODEL: z.string().default("mistral-small-latest"),
  MISTRAL_VISION_MODEL: z.string().default("mistral-small-latest"),
  MISTRAL_IMAGE_MODEL: z.string().default("mistral-medium-latest"),
  MISTRAL_TRANSCRIBE_MODEL: z.string().default("voxtral-mini-transcribe-3"),
  MISTRAL_EMBED_MODEL: z.string().default("mistral-embed"),
  DATABASE_URL: z.string(),
  REDIS_URL: z.string().default("redis://127.0.0.1:6379"),
  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().default("auto"),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  LOCAL_STORAGE_DIR: z.string().default("./storage"),
  ADMIN_PASSWORD: z.string().optional(),
  SENTRY_DSN: z.string().optional(),
  LOG_LEVEL: z.string().default("info"),
  JOB_MODE: z.enum(["queue", "http"]).default("queue"),
  JOB_SECRET: z.string().optional(),
  VOICE_BOTS: z.string().default("ovozqanibot"), // inline voice-clip bots whose clips we learn and reuse
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;
export function env(): Env {
  if (!cached) cached = schema.parse(process.env);
  return cached;
}
