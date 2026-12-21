import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/infra";

export const dynamic = "force-dynamic";

async function login(formData: FormData) {
  "use server";
  if (process.env.ADMIN_PASSWORD && formData.get("password") === process.env.ADMIN_PASSWORD) {
    (await cookies()).set("gb_admin", process.env.ADMIN_PASSWORD, { httpOnly: true, sameSite: "strict", maxAge: 86400 * 7 });
  }
  redirect("/");
}

export default async function Dashboard() {
  const pass = process.env.ADMIN_PASSWORD;
  const authed = pass && (await cookies()).get("gb_admin")?.value === pass;
  if (!authed) {
    return (
      <main style={{ fontFamily: "system-ui", maxWidth: 380, margin: "15vh auto", padding: 24 }}>
        <h1>GURUHBOSH</h1>
        {pass ? (
          <form action={login}>
            <input name="password" type="password" placeholder="Admin parol" style={{ width: "100%", padding: 8 }} />
            <button style={{ marginTop: 8, padding: "8px 16px" }}>Kirish</button>
          </form>
        ) : (
          <p>Dashboard uchun ADMIN_PASSWORD o'rnating.</p>
        )}
      </main>
    );
  }

  const since = new Date(Date.now() - 864e5);
  const [groups, msgs24, ai24, aiFail24, media] = await Promise.all([
    prisma.group.findMany({ include: { settings: true, _count: { select: { members: true, messages: true, memories: true } } }, orderBy: { lastMessageAt: "desc" } }),
    prisma.message.count({ where: { createdAt: { gte: since } } }),
    prisma.aiInteraction.count({ where: { createdAt: { gte: since } } }),
    prisma.aiInteraction.count({ where: { createdAt: { gte: since }, success: false } }),
    prisma.generatedMedia.count(),
  ]);
  const cell = { padding: "6px 10px", borderBottom: "1px solid #ddd", textAlign: "left" as const };
  return (
    <main style={{ fontFamily: "system-ui", maxWidth: 1000, margin: "40px auto", padding: 16 }}>
      <h1>GURUHBOSH — boshqaruv</h1>
      <p>
        24 soat: {msgs24} xabar · {ai24} AI chaqiruv ({aiFail24} xato) · jami {media} meme
      </p>
      <table style={{ borderCollapse: "collapse", width: "100%" }}>
        <thead>
          <tr>
            {["Guruh", "A'zolar", "Xabarlar", "Xotira", "Faollik", "Oxirgi xabar", "Holat"].map((h) => (
              <th key={h} style={cell}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <tr key={g.id.toString()}>
              <td style={cell}>{g.title}</td>
              <td style={cell}>{g._count.members}</td>
              <td style={cell}>{g._count.messages}</td>
              <td style={cell}>{g._count.memories}</td>
              <td style={cell}>{g.settings?.activityLevel ?? "-"}/3</td>
              <td style={cell}>{g.lastMessageAt?.toLocaleString("uz-UZ", { timeZone: "Asia/Tashkent" }) ?? "-"}</td>
              <td style={cell}>{g.isActive ? "faol" : "chiqarilgan"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p style={{ color: "#666", marginTop: 24 }}>Guruh sozlamalari Telegram ichida: /sozlamalar (faqat adminlar).</p>
    </main>
  );
}
