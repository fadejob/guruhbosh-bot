import type { NextConfig } from "next";

const config: NextConfig = {
  serverExternalPackages: ["@prisma/client", "bullmq", "ioredis", "sharp", "pino", "pino-pretty", "grammy"],
  output: "standalone",
  // the pictures of the games: the phone keeps them instead of asking for each one again
  headers: async () => [
    { source: "/play/:file+", headers: [{ key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=2592000" }] },
    { source: "/play-sw.js", headers: [{ key: "Cache-Control", value: "public, max-age=0, must-revalidate" }] },
  ],
};
export default config;
