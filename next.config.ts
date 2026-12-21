import type { NextConfig } from "next";

const config: NextConfig = {
  serverExternalPackages: ["@prisma/client", "bullmq", "ioredis", "sharp", "pino", "pino-pretty", "grammy"],
  output: "standalone",
};
export default config;
