import Link from "next/link";
import { prisma } from "@/lib/infra";
import { login, logout } from "./actions";
import { Note, when } from "./notes";
import { signedIn } from "./session";
import { Submit } from "./ui";

export const dynamic = "force-dynamic";

export default async function Home() {
  if (!(await signedIn()))
    return (
      <main className="login">
        <h1>GURUHBOSH</h1>
        <Note />
        {process.env.ADMIN_PASSWORD ? (
          <form action={login}>
            <label htmlFor="password">Admin paroli</label>
            <input id="password" name="password" type="password" autoComplete="current-password" required />
            <Submit>Kirish</Submit>
          </form>
        ) : (
          <p>Kirish uchun serverda ADMIN_PASSWORD o&apos;rnatilishi kerak.</p>
        )}
      </main>
    );

  const since = new Date(Date.now() - 864e5);
  const [groups, messages, ai, failed] = await Promise.all([
    prisma.group.findMany({ include: { _count: { select: { members: { where: { status: { not: "left" } } }, memories: true, userMemories: true } } }, orderBy: [{ isActive: "desc" }, { lastMessageAt: { sort: "desc", nulls: "last" } }] }),
    prisma.message.count({ where: { createdAt: { gte: since } } }),
    prisma.aiInteraction.count({ where: { createdAt: { gte: since } } }),
    prisma.aiInteraction.count({ where: { createdAt: { gte: since }, success: false } }),
  ]);
  return (
    <main>
      <header className="top">
        <h1>Guruhlar</h1>
        <form action={logout}>
          <button className="quiet">Chiqish</button>
        </form>
      </header>
      <Note />
      <p className="sub">
        Oxirgi 24 soatda {messages} ta xabar, {ai} ta AI javobi, {failed} ta xato
      </p>
      <ul className="groups">
        {groups.map((g) => (
          <li key={g.id.toString()}>
            <Link href={`/guruh/${g.id}`}>
              <span>
                <b>{g.title}</b>
                <small>
                  {g._count.members} a&apos;zo, xotirada {g._count.memories + g._count.userMemories} ta yozuv, oxirgi xabar {when(g.lastMessageAt)}
                </small>
              </span>
              <i className={g.isActive ? "on" : ""}>{g.isActive ? "Faol" : "Chiqqan"}</i>
            </Link>
          </li>
        ))}
        {!groups.length && <li className="empty">Bot hali hech qaysi guruhga qo&apos;shilmagan.</li>}
      </ul>
    </main>
  );
}
