"use server";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { captureError } from "@/lib/infra";
import { rateLimit } from "@/lib/kv";
import { makeSession, passwordOk, SESSION_SEC } from "@/modules/admin/auth";
import { forgetGroup, leaveGroup } from "@/modules/admin/groups";
import { readLimits, saveLimits } from "@/modules/admin/limits";
import { BLOCKS, MAX_POST, PAUSES, pause, postToGroup, readTime, saveHours, type PostKind } from "@/modules/admin/control";
import { blockUser, unblockUser } from "@/modules/moderation/abuse";
import { setApproved } from "@/modules/admin/approval";
import { sendHtml } from "@/modules/telegram/api";
import { prisma } from "@/lib/infra";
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

export async function hoursAction(gid: string, form: FormData) {
  await run(gid, async (id) => {
    const start = readTime(form.get("start"));
    const end = readTime(form.get("end"));
    if (start === null || end === null) return "vaqt";
    await saveHours(id, start, end);
    return "saqlandi";
  });
}

export async function pauseAction(gid: string, form: FormData) {
  await run(gid, async (id) => {
    const v = String(form.get("for") ?? "");
    if (form.get("do") === "on") {
      await pause(id, null);
      return "yoqildi";
    }
    if (!Object.hasOwn(PAUSES, v)) return "xato";
    await pause(id, Number(v));
    return "toxtadi";
  });
}

export async function postAction(gid: string, form: FormData) {
  await run(gid, async (id) => {
    const group = await prisma.group.findUnique({ where: { id }, select: { isActive: true } });
    if (!group?.isActive) return "faolemas";
    const kind = String(form.get("kind") ?? "") as PostKind;
    if (!["text", "joke", "video"].includes(kind)) return "xato";
    const text = String(form.get("text") ?? "").trim().slice(0, MAX_POST);
    const hero = String(form.get("hero") ?? "");
    return postToGroup(id, kind, text, /^\d+$/.test(hero) ? BigInt(hero) : undefined);
  });
}

export async function blockAction(gid: string, uid: string, form: FormData) {
  await run(gid, async () => {
    if (!/^\d{1,19}$/.test(uid)) return "xato";
    if (form.get("do") === "unblock") {
      await unblockUser(BigInt(uid));
      return "ochildi";
    }
    const days = String(form.get("days") ?? "");
    if (!Object.hasOwn(BLOCKS, days)) return "xato";
    await blockUser(BigInt(uid), Number(days) * 86_400, true);
    return "bloklandi";
  });
}

/** Allow the bot in this group, or take it back. When allowed, Zarda introduces itself in the group. */
export async function approveAction(gid: string, on: boolean) {
  await run(gid, async (id) => {
    await setApproved(id, on);
    if (on)
      await sendHtml(id, "Keldim. Men <b>ZARDA</b>, bu guruhning eng kuchli raqibi 😈\nOldingi zo'rlaringiz endi iste'foga chiqsin. Kimligimni bilmoqchi bo'lsangiz: /help").catch(() => undefined);
    return on ? "ruxsat" : "ruxsatsiz";
  });
}
