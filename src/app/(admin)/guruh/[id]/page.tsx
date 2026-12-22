import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/infra";
import { answersToday, LIMITS, SWITCHES } from "@/modules/admin/limits";
import type { LimitKey, SwitchKey } from "@/modules/admin/limits";
import { GROUP_TYPES, MAX_TEXT, memoriesOf, USER_TYPES } from "@/modules/admin/memories";
import { getSettings } from "@/modules/admin/settings";
import { addMemoryAction, approveAction, blockAction, clearAction, forgetAction, hoursAction, learningAction, leaveAction, memoryAction, pauseAction, postAction, saveLimitsAction } from "../../actions";
import { BLOCKS, MAX_POST, PAUSES, forever, showTime } from "@/modules/admin/control";
import { isPaused } from "@/modules/admin/settings";
import { blockedUntil } from "@/modules/moderation/abuse";
import { Note, when } from "../../notes";
import { requireAdmin } from "../../session";
import { Ask, Submit } from "../../ui";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ bolim?: string; q?: string }>;
}

export default async function GroupPage({ params, searchParams }: Props) {
  await requireAdmin();
  const { id } = await params;
  const { bolim, q = "" } = await searchParams;
  const group = /^-?\d{1,19}$/.test(id) ? await prisma.group.findUnique({ where: { id: BigInt(id) } }) : null;
  if (!group) notFound();
  const members = await prisma.groupMember.findMany({ where: { groupId: group.id, status: { not: "left" }, user: { isBot: false } }, select: { userId: true, user: { select: { firstName: true } } }, orderBy: { messageCount: "desc" } });
  const tabs = { boshqaruv: "Boshqaruv", limitlar: "Limitlar", azolar: "A'zolar", xotira: "Xotira", chiqish: group.isActive ? "Guruhdan chiqish" : "O'chirish" };
  const tab = bolim && Object.hasOwn(tabs, bolim) ? bolim : "boshqaruv";
  return (
    <main>
      <Link className="up" href="/">
        Guruhlar
      </Link>
      <h1>{group.title}</h1>
      <p className="sub">{!group.isActive ? "Bot bu guruhdan chiqqan" : group.approved ? `Bot ishlayapti, ${members.length} a'zo` : `Ruxsat kutilmoqda, ${members.length} a'zo`}</p>
      <nav>
        {Object.entries(tabs).map(([key, label]) => (
          <Link key={key} href={`/guruh/${id}?bolim=${key}`} aria-current={key === tab ? "page" : undefined}>
            {label}
          </Link>
        ))}
      </nav>
      <Note />
      {tab === "boshqaruv" && (
        <form className={`row approval ${group.approved ? "" : "wait"}`} action={approveAction.bind(null, id, !group.approved)}>
          <span>
            {group.approved ? "Bot bu guruhda ishlashiga ruxsat bor" : "Ruxsat berilmagan: bot bu guruhda hech narsa qilmayapti"}
            <small>{group.approved ? "Ruxsat olinsa, bot jim bo'ladi va hech narsa qilmaydi" : "Ruxsat bergandan keyin bot guruhda o'zini tanishtiradi va ishlay boshlaydi"}</small>
          </span>
          <Submit className={group.approved ? "line bad small" : "small"}>{group.approved ? "Ruxsatni olish" : "Ruxsat berish"}</Submit>
        </form>
      )}
      {tab === "boshqaruv" && <Control gid={id} active={group.isActive} members={members.map((m) => ({ id: m.userId.toString(), name: m.user.firstName }))} />}
      {tab === "limitlar" && <Limits gid={id} />}
      {tab === "azolar" && <Members gid={id} q={q.slice(0, 80)} members={members.map((m) => ({ id: m.userId, name: m.user.firstName }))} />}
      {tab === "xotira" && <Memory gid={id} q={q.slice(0, 80)} style={group.humorStyle} members={members.map((m) => ({ id: m.userId.toString(), name: m.user.firstName }))} />}
      {tab === "chiqish" && <Leave gid={id} title={group.title} active={group.isActive} />}
    </main>
  );
}

async function Control({ gid, active, members }: { gid: string; active: boolean; members: { id: string; name: string }[] }) {
  const s = await getSettings(BigInt(gid));
  const paused = isPaused(s);
  return (
    <>
      <h2>Zarda holati</h2>
      <form className="row" action={pauseAction.bind(null, gid)}>
        <span>
          {paused ? "Zarda o'chirilgan" : "Zarda ishlayapti"}
          <small>
            {paused
              ? forever(s.pausedUntil!) ? "Qayta yoqmaguningizcha jim turadi" : `${when(s.pausedUntil)} gacha jim turadi, keyin o'zi yoqiladi`
              : "O'chirilsa guruhda hech narsa yozmaydi: javob, latifa, savol, chaqiruv yo'q. Ilovadagi o'yinlar ishlayveradi."}
          </small>
        </span>
        {paused ? (
          <Submit className="small" name="do" value="on">Yoqish</Submit>
        ) : (
          <span className="pair">
            <select name="for" aria-label="Qancha vaqtga" defaultValue="180">
              {Object.entries(PAUSES).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
            </select>
            <Submit className="line bad small" name="do" value="off">O&apos;chirish</Submit>
          </span>
        )}
      </form>

      <h2>Ishlash vaqti</h2>
      <form action={hoursAction.bind(null, gid)} key={`h-${s.updatedAt.getTime()}`}>
        <p className="sub">Zarda guruhda faqat shu vaqt ichida javob beradi (guruh vaqti bilan). Boshlanishi tugashidan keyin bo&apos;lsa, tun orqali o&apos;tadi; ikkalasi teng bo&apos;lsa, kun bo&apos;yi.</p>
        <div className="pair hours">
          <label>Boshlanadi<input type="time" name="start" defaultValue={showTime(s.chatStart)} required /></label>
          <label>Tugaydi<input type="time" name="end" defaultValue={showTime(s.chatEnd)} required /></label>
        </div>
        <Submit>Saqlash</Submit>
      </form>

      <h2>Guruhga yuborish</h2>
      {active ? (
        <form className="post" action={postAction.bind(null, gid)}>
          <fieldset>
            <legend>Nima yuboriladi</legend>
            <label><input type="radio" name="kind" value="text" defaultChecked /> Matn<small>Siz yozgan matn o&apos;zi, Zarda nomidan</small></label>
            <label><input type="radio" name="kind" value="joke" /> Latifa<small>Zarda latifa aytadi; mavzu yozsangiz, shunga mosini tanlaydi</small></label>
            <label><input type="radio" name="kind" value="video" /> Video<small>Yozgan mavzuingiz bo&apos;yicha video topib yuboradi</small></label>
          </fieldset>
          <label htmlFor="post-text">Matn yoki mavzu</label>
          <textarea id="post-text" name="text" rows={4} maxLength={MAX_POST} placeholder="Matn, latifa mavzusi yoki video mavzusi" />
          <label htmlFor="post-hero">Latifa qahramoni (ixtiyoriy)</label>
          <select id="post-hero" name="hero" defaultValue="">
            <option value="">Zarda o&apos;zi tanlasin</option>
            {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <Submit>Yuborish</Submit>
        </form>
      ) : (
        <p className="empty">Bot bu guruhda yo&apos;q, yuborib bo&apos;lmaydi.</p>
      )}
    </>
  );
}

/** Blocking works for the whole bot, in every group: no answers, no buttons, no games. */
async function Members({ gid, q, members }: { gid: string; q: string; members: { id: bigint; name: string }[] }) {
  const find = q.trim().toLowerCase();
  const shown = members.filter((m) => !find || m.name.toLowerCase().includes(find));
  const until = await Promise.all(shown.map((m) => blockedUntil(m.id)));
  const rows = shown.map((m, i) => ({ ...m, until: until[i] })).sort((a, b) => Number(!!b.until) - Number(!!a.until));
  const blocked = rows.filter((r) => r.until).length;
  return (
    <>
      <p className="sub">Bloklangan odamga bot hech qaysi guruhda javob bermaydi, tugmalari ishlamaydi, o&apos;yinlar yopiq. Muddat tugagach blok o&apos;zi ochiladi. So&apos;kingan odam avtomatik 2 kunga bloklanadi.</p>
      <form className="search" method="get">
        <input type="hidden" name="bolim" value="azolar" />
        <input type="search" name="q" aria-label="A'zoni qidirish" placeholder="Ism" defaultValue={q} />
        <button className="btn line small">Qidirish</button>
      </form>
      <h2>A&apos;zolar <i>{rows.length}{blocked ? `, ${blocked} bloklangan` : ""}</i></h2>
      {rows.map((m) => (
        <form className="row" key={`${m.id}-${m.until?.getTime() ?? 0}`} action={blockAction.bind(null, gid, m.id.toString())}>
          <span>
            {m.name}
            <small className={m.until ? "bad" : undefined}>{m.until ? `Bloklangan: ${when(m.until)} gacha` : "Faol"}</small>
          </span>
          {m.until ? (
            <Submit className="line small" name="do" value="unblock">Blokdan chiqarish</Submit>
          ) : (
            <span className="pair">
              <select name="days" aria-label="Muddat" defaultValue="2">
                {Object.entries(BLOCKS).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
              </select>
              <Submit className="line bad small" name="do" value="block">Bloklash</Submit>
            </span>
          )}
        </form>
      ))}
      {!rows.length && <p className="empty">{find ? "Hech kim topilmadi." : "A'zolar hali yo'q."}</p>}
    </>
  );
}

async function Limits({ gid }: { gid: string }) {
  const s = await getSettings(BigInt(gid));
  const today = await answersToday(s.groupId, s.timezone);
  return (
    <form action={saveLimitsAction.bind(null, gid)} key={s.updatedAt.getTime()}>
      <h2>Limitlar</h2>
      {(Object.keys(LIMITS) as LimitKey[]).map((key) => {
        const { label, note, min, max } = LIMITS[key];
        return (
          <label className="row" key={key}>
            <span>
              {label}
              <small>{key === "answersPerDay" ? `${note}. Bugun ${today} ta murojaat bo'ldi` : note}</small>
            </span>
            <input type="number" inputMode="numeric" name={key} min={min} max={max} defaultValue={s[key]} required />
          </label>
        );
      })}
      <h2>Bot nimalar qiladi</h2>
      {(Object.keys(SWITCHES) as SwitchKey[]).map((key) => (
        <label className="row" key={key}>
          <span>{SWITCHES[key]}</span>
          <input type="checkbox" name={key} defaultChecked={s[key]} />
        </label>
      ))}
      <Submit>Saqlash</Submit>
    </form>
  );
}

interface Item {
  id: bigint;
  type: string;
  content: string;
  createdAt: Date;
  guess?: boolean;
}

function Entry({ gid, scope, item }: { gid: string; scope: "group" | "user"; item: Item }) {
  const types: Record<string, string> = scope === "group" ? GROUP_TYPES : USER_TYPES;
  return (
    <details className="entry">
      <summary>
        {item.content}
        <small>
          {item.guess ? "Botning taxmini" : (types[item.type] ?? item.type)}, {when(item.createdAt)}
        </small>
      </summary>
      <form action={memoryAction.bind(null, gid, scope, item.id.toString())}>
        <textarea name="text" aria-label="Yozuv matni" defaultValue={item.content} minLength={3} maxLength={MAX_TEXT} rows={3} required />
        {item.guess && <small>Saqlasangiz, bot buni aniq fakt deb biladi.</small>}
        <div className="pair">
          <Submit name="do" value="save">Saqlash</Submit>
          <Submit className="line bad" name="do" value="delete">O&apos;chirish</Submit>
        </div>
      </form>
    </details>
  );
}

async function Memory({ gid, q, style, members }: { gid: string; q: string; style: string | null; members: { id: string; name: string }[] }) {
  const groupId = BigInt(gid);
  const [{ group, people, talks, messages }, { memoryEnabled }] = await Promise.all([memoriesOf(groupId), getSettings(groupId)]);
  const find = q.trim().toLowerCase();
  const hit = (...texts: string[]) => !find || texts.some((t) => t.toLowerCase().includes(find));
  const about = group.filter((m) => hit(m.content));
  const persons = new Map<string, { name: string; items: Item[] }>();
  for (const m of people.filter((x) => hit(x.content, x.user.firstName))) {
    const key = m.userId.toString();
    if (!persons.has(key)) persons.set(key, { name: m.user.firstName, items: [] });
    persons.get(key)!.items.push({ ...m, guess: m.source === "inferred" });
  }
  const shownTalks = talks.filter((t) => hit(t.topic, t.summary));
  const total = group.length + people.length;
  return (
    <>
      <form className="row" action={learningAction.bind(null, gid, !memoryEnabled)}>
        <span>
          {memoryEnabled ? "Bot suhbatdan yangi narsalarni eslab qoladi" : "Bot yangi narsalarni eslab qolmaydi"}
          <small>Hazillarda shu yozuvlardan foydalanadi</small>
        </span>
        <Submit className="line small">{memoryEnabled ? "To'xtatish" : "Yoqish"}</Submit>
      </form>
      <details className="add" key={`add-${total}`}>
        <summary className="btn line">Yangi yozuv</summary>
        <form action={addMemoryAction.bind(null, gid)}>
          <label htmlFor="about">Kim yoki nima haqida</label>
          <select id="about" name="about">
            <optgroup label="Guruh">
              {Object.entries(GROUP_TYPES).map(([k, v]) => (
                <option key={k} value={`g:${k}`}>{v}</option>
              ))}
            </optgroup>
            <optgroup label="Odam">
              {members.map((m) => (
                <option key={m.id} value={`u:${m.id}`}>{m.name}</option>
              ))}
            </optgroup>
          </select>
          <label htmlFor="text">Matn</label>
          <textarea id="text" name="text" minLength={3} maxLength={MAX_TEXT} rows={3} required />
          <Submit>Qo&apos;shish</Submit>
        </form>
      </details>
      <form className="search" method="get">
        <input type="hidden" name="bolim" value="xotira" />
        <input type="search" name="q" aria-label="Xotiradan qidirish" placeholder="Matn yoki ism" defaultValue={q} />
        <button className="btn line small">Qidirish</button>
      </form>

      {about.length > 0 && <h2>Guruh haqida <i>{about.length}</i></h2>}
      {about.map((m) => <Entry key={`${m.id}-${m.content}`} gid={gid} scope="group" item={m} />)}
      {[...persons].map(([key, p]) => (
        <section key={key}>
          <h2>{p.name} <i>{p.items.length}</i></h2>
          {p.items.map((m) => <Entry key={`${m.id}-${m.content}-${m.guess}`} gid={gid} scope="user" item={m} />)}
        </section>
      ))}
      {shownTalks.length > 0 && <h2>Oxirgi suhbatlar xulosasi <i>{shownTalks.length}</i></h2>}
      {shownTalks.map((t) => (
        <details className="entry" key={t.id.toString()}>
          <summary>
            {t.topic}
            <small>{when(t.createdAt)}</small>
          </summary>
          <form action={memoryAction.bind(null, gid, "talk", t.id.toString())}>
            <p>{t.summary}</p>
            <Submit className="line bad" name="do" value="delete">O&apos;chirish</Submit>
          </form>
        </details>
      ))}
      {!about.length && !persons.size && !shownTalks.length && <p className="empty">{find ? "Hech narsa topilmadi." : "Xotira hozircha bo'sh."}</p>}
      {style && !find && (
        <>
          <h2>Bot sezgan hazil uslubi</h2>
          <p>{style}</p>
        </>
      )}

      <h2>Tozalash</h2>
      <div className="clear">
        <Ask key={`m-${total}-${talks.length}`} label="Xotirani tozalash" question={`${total} ta yozuv, suhbat xulosalari va hazil uslubi o'chadi. Qaytarib bo'lmaydi.`} yes="Ha, tozalansin" action={clearAction.bind(null, gid, "memories")} />
        <Ask key={`t-${messages}`} label="Yozishmalarni o'chirish" question={`Bot saqlagan ${messages} ta xabar o'chadi, Telegramdagi xabarlarga tegilmaydi. Qaytarib bo'lmaydi.`} yes="Ha, o'chirilsin" action={clearAction.bind(null, gid, "messages")} />
      </div>
    </>
  );
}

function Leave({ gid, title, active }: { gid: string; title: string; active: boolean }) {
  return active ? (
    <>
      <h2>Botni guruhdan chiqarish</h2>
      <p>Bot guruhdan darhol chiqadi, bugungi latifa, savol va duellar bekor bo&apos;ladi, ochiq o&apos;yinlar yopiladi. Ballar va xotira saqlanib qoladi.</p>
      <p>Qaytarish uchun botni Telegramda guruhga yana qo&apos;shasiz.</p>
      <Ask label="Guruhdan chiqarish" question={`Bot «${title}» guruhidan chiqsinmi?`} yes="Ha, chiqsin" action={leaveAction.bind(null, gid)} />
    </>
  ) : (
    <>
      <h2>Ma&apos;lumotlarini o&apos;chirish</h2>
      <p>Bot bu guruhda yo&apos;q. Xotira, xabarlar, ballar va o&apos;yin natijalari hali saqlanib turibdi.</p>
      <Ask label="Hammasini o'chirish" question={`«${title}» guruhining barcha ma'lumotlari o'chadi. Qaytarib bo'lmaydi.`} yes="Ha, o'chirilsin" action={forgetAction.bind(null, gid)} />
    </>
  );
}
