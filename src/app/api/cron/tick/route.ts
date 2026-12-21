/** Scheduler tick for serverless. Idempotent (scheduled_events guards), so it is safe to call often. */
import { NextResponse } from "next/server";
import { tick } from "@/modules/scheduler/scheduler";
import { kvSetNx, kvSet } from "@/lib/kv";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  if (!(await kvSetNx("tick:running", "1", 120))) return NextResponse.json({ ok: true, skipped: true });
  await tick();
  await kvSet("tick:last", new Date().toISOString());
  return NextResponse.json({ ok: true });
}
