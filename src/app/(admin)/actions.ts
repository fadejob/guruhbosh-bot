"use server";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { captureError } from "@/lib/infra";
import { rateLimit } from "@/lib/kv";
import { makeSession, passwordOk, SESSION_SEC } from "@/modules/admin/auth";
import { forgetGroup, leaveGroup } from "@/modules/admin/groups";
import { readLimits, saveLimits } from "@/modules/admin/limits";
import { addMemory, cleanText, clearMemories, clearMessages, deleteMemory, editMemory, SCOPES, setLearning } from "@/modules/admin/memories";
import { COOKIE, NOTE, requireAdmin } from "./session";

const cookie = { httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/" } as const;

/** What the page says after an action. A cookie, because Next then redraws the page in the same answer instead of loading it anew. */
const say = async (code: string) => void (await cookies()).set(NOTE, code, { ...cookie, maxAge: 2 });

export async function login(form: FormData) {
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0].trim() ?? "?";
  if (!(await rateLimit(`panel:${ip}`, 8, 900))) return say("kop");
  const real = process.env.ADMIN_PASSWORD;
  if (!real || !passwordOk(String(form.get("password") ?? ""), real)) return say("parol");
  (await cookies()).set(COOKIE, makeSession(real), { ...cookie, maxAge: SESSION_SEC });
}

export async function logout() {
  (await cookies()).delete(COOKIE);
}

/** Check the admin and the group id, do the work, then say what happened. */
async function run(gid: string, work: (groupId: bigint) => Promise<string>) {
  await requireAdmin();
  if (!/^-?\d{1,19}$/.test(gid)) return say("xato");
  const code = await work(BigInt(gid)).catch((e) => {
    captureError(e, { panel: gid });
    return "xato";
  });
  await say(code);
}

export async function saveLimitsAction(gid: string, form: FormData) {
  await run(gid, async (id) => {
    const data = readLimits((k) => form.get(k));
    if (data) await saveLimits(id, data);
    return data ? "saqlandi" : "son";
  });
}

export async function learningAction(gid: string, on: boolean) {
  await run(gid, async (id) => {
    await setLearning(id, on);
    return "saqlandi";
  });
}

export async function addMemoryAction(gid: string, form: FormData) {
  await run(gid, async (id) => {
    const text = cleanText(form.get("text"));
    const [about, value] = String(form.get("about") ?? "").split(":"); // "g:fact" or "u:<user id>"
    const ok = !!text && (about === "g" ? await addMemory(id, value, text) : /^\d+$/.test(value ?? "") && (await addMemory(id, "stated_fact", text, BigInt(value))));
    return ok ? "saqlandi" : "matn";
  });
}

export async function memoryAction(gid: string, scope: string, mid: string, form: FormData) {
  await run(gid, async (id) => {
    const kind = SCOPES.find((s) => s === scope);
    if (!kind || !/^\d+$/.test(mid)) return "xato";
    if (form.get("do") === "delete") {
      await deleteMemory(id, kind, BigInt(mid));
      return "ochirildi";
    }
    const text = cleanText(form.get("text"));
    return !!text && kind !== "talk" && (await editMemory(id, kind, BigInt(mid), text)) ? "saqlandi" : "matn";
  });
}

export async function clearAction(gid: string, what: "memories" | "messages") {
  await run(gid, async (id) => {
    await (what === "messages" ? clearMessages(id) : clearMemories(id));
    return "ochirildi";
  });
}

export async function leaveAction(gid: string) {
  await run(gid, async (id) => {
    await leaveGroup(id);
    return "chiqdi";
  });
}

export async function forgetAction(gid: string) {
  let gone = false;
  await run(gid, async (id) => {
    gone = await forgetGroup(id);
    return gone ? "ochirildi" : "xato";
  });
  if (gone) redirect("/");
}
