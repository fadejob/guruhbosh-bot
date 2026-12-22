/** Scheduler tick for serverless. Idempotent (events are claimed, runs are locked), so it is safe to call often. */
import { NextResponse } from "next/server";
import { tick } from "@/modules/scheduler/scheduler";
import { kvSet } from "@/lib/kv";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  await tick();
  await kvSet("tick:last", new Date().toISOString());
  return NextResponse.json({ ok: true });
}
