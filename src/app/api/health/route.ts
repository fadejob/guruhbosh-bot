import { NextResponse } from "next/server";
import { prisma } from "@/lib/infra";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const out: Record<string, unknown> = { ok: true, time: new Date().toISOString() };
  try {
    await prisma.$queryRaw`SELECT 1`;
    out.db = "ok";
  } catch (e) {
    out.ok = false;
    out.db = (e as Error).message.slice(0, 120);
  }
  out.mode = process.env.JOB_MODE ?? "queue";
  out.lastTick = (await prisma.kv.findUnique({ where: { key: "tick:last" } }))?.value ?? null;
  return NextResponse.json(out, { status: out.ok ? 200 : 503 });
}
