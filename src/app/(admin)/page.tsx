import Link from "next/link";
import { prisma } from "@/lib/infra";
import { env } from "@/lib/env";
import { geminiKeys, groqKeys } from "@/modules/ai/mistral";
import { usageReport, type UsageRow } from "@/modules/ai/usage";
import { login, logout } from "./actions";
import { Note, when } from "./notes";
import { signedIn } from "./session";
import { Submit } from "./ui";

export const dynamic = "force-dynamic";

export default async function Home() {
  if (!(await signedIn()))
    return (
      <main className="login">
        <h1>ZARDA</h1>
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
  const [usage, groups, messages, ai, failed] = await Promise.all([
    Promise.resolve()
      .then(() =>
        usageReport([
          { provider: "groq", keys: groqKeys() },
          { provider: "gemini", keys: geminiKeys() },
          { provider: "mistral", keys: env().MISTRAL_API_KEY ? [env().MISTRAL_API_KEY] : [] },
        ]),
      )
      .catch(() => null),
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
              <i className={g.isActive && g.approved ? "on" : g.isActive ? "wait" : ""}>{!g.isActive ? "Chiqqan" : g.approved ? "Faol" : "Ruxsat kutilmoqda"}</i>
            </Link>
          </li>
        ))}
        {!groups.length && <li className="empty">Bot hali hech qaysi guruhga qo&apos;shilmagan.</li>}
      </ul>
      <Usage rows={usage} />
    </main>
  );
}

const n = (x: number) => new Intl.NumberFormat("ru-RU").format(x);
const clock = (iso: string) => new Intl.DateTimeFormat("ru-RU", { timeZone: "Asia/Tashkent", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

/** Today's use of every AI key: requests, tokens, errors, and what the provider says is left. */
function Usage({ rows }: { rows: UsageRow[] | null }) {
  if (!rows) return <p className="note bad">AI kalitlari bo&apos;yicha ma&apos;lumotni o&apos;qib bo&apos;lmadi</p>;
  const keys = [...new Map(rows.map((r) => [`${r.provider}:${r.key}`, rows.filter((x) => x.provider === r.provider && x.key === r.key)])).values()];
  return (
    <section>
      <h2>
        AI kalitlari <i>bugun, Toshkent vaqti bilan</i>
      </h2>
      {!keys.length && <p className="empty">Serverda birorta AI kaliti o&apos;rnatilmagan.</p>}
      <ul className="keys">
        {keys.map((models) => {
          const k = models[0];
          const total = models.reduce((s, m) => ({ req: s.req + m.requests, tok: s.tok + m.tokens }), { req: 0, tok: 0 });
          return (
            <li key={`${k.provider}:${k.key}`}>
              <div className="key-head">
                <b>{k.label}</b>
                <small>
                  {n(total.req)} so&apos;rov, {n(total.tok)} token{k.configured ? "" : ", serverda endi yo'q"}
                </small>
              </div>
              {models
                .filter((m) => m.model !== "-" || models.length === 1)
                .map((m) => (
                  <Model key={m.model} m={m} />
                ))}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Model({ m }: { m: UsageRow }) {
  const l = m.limits;
  const resting = l?.restUntil && new Date(l.restUntil) > new Date() ? l.restUntil : null;
  const used = l?.reqLimit && l.reqLeft != null ? (l.reqLimit - l.reqLeft) / l.reqLimit : null;
  return (
    <div className="model">
      <div className="row-line">
        <span>{m.model === "-" ? "Bugun ishlatilmadi" : m.model}</span>
        <i className={resting ? "bad" : m.requests ? "on" : ""}>{resting ? `Limitga urildi, ${clock(resting)} gacha dam oladi` : m.requests ? "Ishlayapti" : "Bo'sh"}</i>
      </div>
      {m.model !== "-" && (
        <small>
          {n(m.requests)} so&apos;rov, {n(m.tokens)} token
          {m.errors ? `, ${n(m.errors)} xato` : ""}
          {m.limited ? `, ${n(m.limited)} marta limitga urildi (429)` : ""}
        </small>
      )}
      {l?.reqLimit != null && (
        <>
          <div className="bar" role="img" aria-label={`Kunlik so'rovlarning ${Math.round((used ?? 0) * 100)}% ishlatilgan`}>
            <span style={{ width: `${Math.min(100, Math.round((used ?? 0) * 100))}%` }} className={used != null && used > 0.9 ? "bad" : ""} />
          </div>
          <small>
            Kunlik so&apos;rov limiti: {n(l.reqLeft ?? 0)} / {n(l.reqLimit)} qoldi{l.reqReset ? ` (to'lishiga ${l.reqReset})` : ""}
            {l.tokLimit != null ? ` · Daqiqalik token limiti: ${n(l.tokLeft ?? 0)} / ${n(l.tokLimit)} qoldi` : ""}
            <br />
            Limit {clock(l.at)} dagi javobdan olingan
          </small>
        </>
      )}
      {l?.reqLimit == null && m.model !== "-" && <small>Provayder limitni aytmaydi, faqat sarf sanaladi</small>}
      {l?.error && l.status !== 200 && (
        <small className="err">
          Oxirgi xato ({clock(l.at)}, {l.status || "tarmoq"}): {l.error}
        </small>
      )}
    </div>
  );
}
