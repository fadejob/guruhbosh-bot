import { useEffect, useRef, useState } from "react";
import type { MafiaChat, Phase, Role } from "@/modules/arcade/rules/mafia";
import { me } from "./api";
import { Blinds } from "./Art";
import { Icon } from "./icons";
import type { TableProps } from "./Room";
import { haptic } from "./tg";
import { Back, Button, Plate, Seconds, Timer, attempt, useTint } from "./ui";

interface View {
  seats: { id: string; name: string; bot: boolean; away: boolean; dead: boolean; role?: Role }[];
  role?: Role;
  dead: boolean;
  phase: Phase;
  day: number;
  picks: Record<string, string>;
  targets: string[];
  ready: number;
  iReady: boolean;
  checks: { id: string; mafia: boolean }[];
  news: { kind: "calm" | "killed" | "hanged" | "tie"; id?: string } | null;
  chat: MafiaChat[];
  won: "mafia" | "town" | null;
  mafiaLeft: number;
  deadline: number;
  total: number;
}

export const ROLE: Record<Role, { name: string; task: string }> = {
  mafia: { name: "Mafiya", task: "Tunda bir kishini tanlang. Kunduzi o'zingizni bildirmang." },
  doctor: { name: "Doktor", task: "Har tun bir kishini mafiyadan saqlang." },
  detective: { name: "Detektiv", task: "Har tun bir kishini tekshiring: mafiyami yoki yo'qmi." },
  citizen: { name: "Fuqaro", task: "Mafiyani toping va unga ovoz bering." },
};
const PICKED: Record<Role, string> = { mafia: "nishon", doctor: "himoyada", detective: "tekshiriladi", citizen: "" };

function nightLine(g: View, watching: boolean): string {
  if (watching) return "Tomosha qilyapsiz";
  if (g.dead) return "Siz o'yindan chiqdingiz";
  if (!g.targets.length) return g.role === "mafia" ? "Bu tun hech kimga tegilmaydi" : "Hamma uxlayapti";
  return { mafia: "Kimni o'ldiramiz?", doctor: "Kimni saqlaysiz?", detective: g.picks[me()] ? "Natija ertalab" : "Kimni tekshirasiz?", citizen: "" }[g.role!];
}

export function MafiaTable({ room, act, exit, watching }: TableProps) {
  const g = room.game as View;
  const [seen, setSeen] = useState(false);
  /** tapped, not confirmed by the server yet */
  const [choice, setChoice] = useState<string | null>(null);
  const id = me();
  const night = g.phase === "night";
  const step = `${g.phase}${g.day}`;
  const role = g.role && !g.dead && g.phase !== "end" ? g.role : null;
  useTint(!seen && role ? "#17181a" : night ? "#0d1420" : "#ede6d6");

  useEffect(() => {
    haptic.hit("medium");
    setChoice(null);
  }, [step]);

  if (!seen && role) return <RoleScreen role={role} mates={g.seats.filter((s) => s.role === "mafia" && s.id !== id).map((s) => s.name)} exit={exit} onClose={() => setSeen(true)} />;

  const name = (x: string) => g.seats.find((s) => s.id === x)?.name ?? "";
  const canTalk = !watching && !g.dead && (g.phase === "day" || g.phase === "vote" || (night && g.role === "mafia"));
  const mine = choice ?? g.picks[id];
  const locked = night && g.role === "detective" && !!g.picks[id]; // one check a night
  const picks: Record<string, string> = choice !== null && !(night && g.role === "detective") ? { ...g.picks, [id]: choice } : g.picks;
  const confirm = async (target: string) => {
    setChoice(target);
    if (!(await attempt(act({ type: "pick", target })))) setChoice(null);
  };
  const tap = (target: string) => {
    haptic.tap();
    if (night && g.role === "detective") setChoice(target); // final, so it needs the button
    else void confirm(target);
  };
  const roleLink = role && <button className="role-link" onClick={() => setSeen(false)}>Rolim: {ROLE[role].name}</button>;

  const splash = (night || g.phase === "day" || g.phase === "vote") && <div key={step} className={`splash ${g.phase}`} aria-hidden><i /><b>{night ? `${g.day}-tun` : g.phase === "day" ? `${g.day}-kun` : "Ovoz berish"}</b></div>;

  if (g.phase === "day" || g.phase === "end")
    return (
      <main className="mafia-table paper">
        <Back onBack={exit} />
        {splash}
        {g.phase === "day" && <div className="masthead"><span>{g.day}-kun: muhokama</span><span><Seconds deadline={g.deadline} words /></span></div>}
        <Headline g={g} name={name} />
        {roleLink}
        <Chat lines={g.chat.filter((c) => c.who)} seats={g.seats} />
        {canTalk && <SayBox placeholder="Kim shubhali?" onSend={(text) => attempt(act({ type: "chat", text }))} />}
        {!watching && !g.dead && g.phase === "day" && <Button disabled={g.iReady} onClick={() => attempt(act({ type: "ready" }))}>{g.iReady ? `Boshqalar kutilmoqda: ${g.ready}/${g.seats.filter((s) => !s.dead).length}` : "Ovoz berishga o'tish"}</Button>}
      </main>
    );

  const verdict = g.phase === "verdict";
  const gone = verdict && g.news?.kind === "hanged" ? g.seats.find((s) => s.id === g.news!.id) : undefined;
  const voted = Object.keys(picks).length;
  const living = g.seats.filter((s) => !s.dead).length;
  const title = night ? `${g.day}-tun` : !verdict ? "Kimni chiqaramiz?" : g.news?.kind === "hanged" ? `${name(g.news.id!)} chiqarildi` : "Hech kim chiqmadi";
  const line = night ? nightLine(g, watching) : verdict ? (gone?.role ? `U ${ROLE[gone.role].name.toLowerCase()} edi` : "") : `Ovoz berdi: ${voted}/${living}`;
  return (
    <main className={`mafia-table ${night ? "night" : "paper"}`}>
      <Back onBack={exit} />
      {splash}
      <header className="count-head">
        <h1>{title}</h1>
        {night && <i className="moon" />}
        <p>{line}</p>
        <strong><Seconds deadline={g.deadline} /></strong>
        <Timer deadline={g.deadline} total={g.total} />
      </header>
      {roleLink}
      <ul className="people">
        {g.seats.map((s) => {
          const can = !watching && !locked && g.targets.includes(s.id);
          const check = g.checks.find((c) => c.id === s.id);
          const voters = Object.entries(picks).filter(([, t]) => t === s.id).map(([v]) => v);
          const on = mine === s.id;
          const note = s.dead ? (s.role ? ROLE[s.role].name : "chiqdi") : on && night && g.role ? PICKED[g.role] : check ? (check.mafia ? "mafiya" : "toza") : s.role && s.id !== id ? ROLE[s.role].name : "";
          return (
            <li key={s.id}>
              <button disabled={!can} aria-pressed={on} className={`${s.dead ? "dead" : ""} ${on ? "picked" : ""} ${gone?.id === s.id ? "out" : ""}`} onClick={() => tap(s.id)}>
                <Plate id={s.id} name={s.name} size={32} />
                <b>{s.id === id ? "Siz" : s.name}</b>
                {note && <small className={check?.mafia ? "bad" : ""}>{note}</small>}
                {voters.length > 0 && (!night || g.role === "mafia") && <span className="voters">{voters.slice(0, 5).map((v) => <Plate key={v} id={v} name={name(v)} size={19} />)}<strong>{voters.length}</strong></span>}
              </button>
            </li>
          );
        })}
      </ul>
      {night && g.role === "mafia" && !g.dead && <Chat lines={g.chat.filter((c) => c.mafia)} seats={g.seats} small />}
      {canTalk && night && <SayBox placeholder="Sheriklarga yozing" onSend={(text) => attempt(act({ type: "chat", text }))} />}
      {night && g.role === "detective" && !g.dead && g.targets.length > 0 && !locked && <Button kind="red" disabled={!choice} onClick={() => (choice ? confirm(choice) : undefined)}>Tekshirish</Button>}
      {!watching && !g.dead && g.phase === "vote" && <Button kind="line" onClick={() => confirm("")}>{mine === "" ? "Tanlandi: hech kim" : "Hech kim"}</Button>}
    </main>
  );
}

function RoleScreen({ role, mates, exit, onClose }: { role: Role; mates: string[]; exit: () => void; onClose: () => void }) {
  return (
    <main className="role-screen">
      <Back onBack={exit} />
      <Blinds who={role} />
      <p className="over">Sizning rolingiz</p>
      <h1>{ROLE[role].name}</h1>
      <p>{ROLE[role].task}</p>
      {role === "mafia" && mates.length > 0 && <p>Sherik: <b>{mates.join(", ")}</b></p>}
      <footer><Button onClick={onClose}>Tushundim</Button></footer>
    </main>
  );
}

function Headline({ g, name }: { g: View; name: (id: string) => string }) {
  const lost = g.news?.kind === "killed" ? g.news.id! : null;
  const role = lost ? g.seats.find((s) => s.id === lost)?.role : undefined;
  const found = g.checks.at(-1);
  return (
    <div className="headline">
      <h1>{lost ? `${name(lost)} o'ldirildi` : "Hech kim o'lmadi"}</h1>
      {lost && <img className="ink" src="/play/tombstone.svg" alt="" />}
      <p>
        {role ? `U ${ROLE[role].name.toLowerCase()} edi. ` : ""}
        {found && !g.dead ? `${name(found.id)}: ${found.mafia ? "mafiya!" : "mafiya emas"}` : `Mafiya qoldi: ${g.mafiaLeft}`}
      </p>
    </div>
  );
}

function Chat({ lines, seats, small }: { lines: MafiaChat[]; seats: View["seats"]; small?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const last = lines[lines.length - 1]?.n;
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [last]);
  return (
    <div className={`chat ${small ? "small" : ""}`} ref={box}>
      {lines.map((c) => {
        if (!c.who) return <p key={c.n} className="narrator">{c.text}</p>;
        const who = seats.find((s) => s.id === c.who)?.name ?? "?";
        return (
          <div key={c.n}>
            <Plate id={c.who} name={who} size={32} />
            <p><b>{c.who === me() ? "Siz" : who}</b>{c.text}</p>
          </div>
        );
      })}
    </div>
  );
}

function SayBox({ placeholder, onSend }: { placeholder: string; onSend: (text: string) => Promise<boolean> }) {
  const [text, setText] = useState("");
  const send = async () => {
    const t = text.trim();
    if (!t) return;
    setText("");
    if (!(await onSend(t))) setText((now) => now || t);
  };
  return (
    <form className="say-box" onSubmit={(e) => (e.preventDefault(), void send())}>
      <input value={text} onChange={(e) => setText(e.target.value)} maxLength={200} placeholder={placeholder} aria-label={placeholder} enterKeyHint="send" />
      <button aria-label="Yuborish" disabled={!text.trim()}><Icon name="send" size={22} /></button>
    </form>
  );
}
