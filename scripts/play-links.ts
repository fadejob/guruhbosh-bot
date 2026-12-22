/**
 * Local rehearsal of the web app without Telegram: npx tsx scripts/play-links.ts [clean]
 * Creates a throwaway inactive group with two test people and prints signed launch links for localhost.
 */
import { createHmac } from "node:crypto";
import { env } from "../src/lib/env";
import { prisma } from "../src/lib/infra";

const gid = -999100009n;
const people = [{ id: 999100001n, firstName: "Aziz" }, { id: 999100002n, firstName: "Sherzod" }];
if (process.argv[2] === "clean") {
  await prisma.group.deleteMany({ where: { id: gid } });
  await prisma.user.deleteMany({ where: { id: { in: people.map((p) => p.id) } } });
  console.log("cleaned");
} else {
  await prisma.group.upsert({ where: { id: gid }, create: { id: gid, title: "Sinov guruhi", isActive: false }, update: {} });
  for (const p of people) {
    await prisma.user.upsert({ where: { id: p.id }, create: p, update: {} });
    await prisma.groupMember.upsert({ where: { groupId_userId: { groupId: gid, userId: p.id } }, create: { groupId: gid, userId: p.id }, update: {} });
    const q = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), start_param: `g${-gid}`, user: JSON.stringify({ id: Number(p.id), first_name: p.firstName }) });
    const check = [...q].map(([k, v]) => `${k}=${v}`).sort().join("\n");
    q.set("hash", createHmac("sha256", createHmac("sha256", "WebAppData").update(env().TELEGRAM_BOT_TOKEN).digest()).update(check).digest("hex"));
    console.log(`${p.firstName}: http://localhost:3100/play#tgWebAppData=${encodeURIComponent(q.toString())}`);
  }
}
await prisma.$disconnect();
