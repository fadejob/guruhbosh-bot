/**
 * Serverless job runner (JOB_MODE=http). Verifies the HMAC, acks immediately and runs the
 * job in `after()`. Delays longer than one invocation are chained through re-dispatch.
 */
import { NextResponse, after } from "next/server";
import { dispatchHttp, signJob, type AiJob } from "@/queue/queues";
import { runAiJob } from "@/worker/processor";
import { captureError, sleep } from "@/lib/infra";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MAX_SLEEP = 200_000;

export async function POST(req: Request) {
  const body = await req.text();
  if (req.headers.get("x-job-signature") !== signJob(body)) return NextResponse.json({ ok: false }, { status: 401 });
  const { job, runAt, enqueuedAt } = JSON.parse(body) as { job: AiJob; runAt: number; enqueuedAt: number };
  after(async () => {
    try {
      const wait = runAt - Date.now();
      if (wait > MAX_SLEEP) {
        await sleep(MAX_SLEEP);
        await dispatchHttp(job, runAt - Date.now(), undefined, enqueuedAt);
        return;
      }
      if (wait > 0) await sleep(wait);
      await runAiJob(job, enqueuedAt);
    } catch (e) {
      captureError(e, { job: job.type });
    }
  });
  return NextResponse.json({ ok: true });
}
