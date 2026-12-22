import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.string().default("development"),
  TELEGRAM_BOT_TOKEN: z.string().min(20),
  TELEGRAM_MODE: z.enum(["polling", "webhook"]).default("polling"),
  TELEGRAM_WEBHOOK_SECRET: z.string().optional(),
  PUBLIC_URL: z.string().optional(),
  MISTRAL_API_KEY: z.string().default(""),
  /** Comma-separated Groq keys, used round-robin (primary AI provider when set). */
  GROQ_API_KEYS: z.string().default(""),
  /** Comma-separated Gemini keys: when set, Gemini writes the bot's own lines and helps to choose them; Groq takes over whenever it is busy. */
  GEMINI_API_KEYS: z.string().default(""),
  GEMINI_CHAT_MODEL: z.string().default("gemini-4-hydrogen"),
  GEMINI_FAST_MODEL: z.string().default("gemini-3.5-flash-lite"),
  GROQ_CHAT_MODEL: z.string().default("openai/gpt-oss-120b"),
  /** Model that writes the jokes (separate daily quota); GROQ_CHAT_MODEL is the fallback and does everything else. */
  GROQ_BANTER_MODEL: z.string().default("qwen/qwen3.8-27b"),
  /** Third free quota, used when the other two are spent. */
  GROQ_SPARE_MODEL: z.string().default("openai/gpt-oss-20b"),
  GROQ_REASONING: z.enum(["low", "medium", "high"]).default("medium"),
  GROQ_VISION_MODEL: z.string().default("qwen/qwen3.8-27b"),
  GROQ_TRANSCRIBE_MODEL: z.string().default("whisper-large-v3"),
  /** local = API-free hashed embeddings; mistral = mistral-embed */
  EMBED_PROVIDER: z.enum(["local", "mistral"]).default("local"),
  MISTRAL_CHAT_MODEL: z.string().default("mistral-medium-latest"),
  MISTRAL_FAST_MODEL: z.string().default("mistral-small-latest"),
  MISTRAL_VISION_MODEL: z.string().default("mistral-small-latest"),
  MISTRAL_IMAGE_MODEL: z.string().default("mistral-medium-latest"),
  MISTRAL_TRANSCRIBE_MODEL: z.string().default("voxtral-mini-transcribe-3"),
  MISTRAL_EMBED_MODEL: z.string().default("mistral-embed"),
  DATABASE_URL: z.string(),
  /** Both set = opponents' moves arrive through Supabase Realtime; otherwise the games use long polling only. */
  SUPABASE_URL: z.string().optional(),
  SUPABASE_PUBLISHABLE_KEY: z.string().optional(),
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
  VIDEO_CHANNELS: z.string().default("kulgi_kulgu_tiktok_instagram"), // public channels searched for funny clips
  VOICE_BOTS: z.string().default("ovozqanibot"), // inline voice-clip bots whose clips we learn and reuse
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;
export function env(): Env {
  if (!cached) cached = schema.parse(process.env);
  return cached;
}
