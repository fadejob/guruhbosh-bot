import { useEffect, useRef, useState } from "react";
import type { MafiaChat, Phase, Role } from "@/modules/arcade/rules/mafia";
import { me } from "./api";
import type { TableProps } from "./Room";
import { haptic } from "./tg";
import { Avatar, Back, Button, Sheet, Timer, attempt } from "./ui";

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
  chat: MafiaChat[];
  won: "mafia" | "town" | null;
  mafiaLeft: number;
  deadline: number;
  total: number;
}

export const ROLE: Record<Role, { name: string; task: string }> = {
  mafia: { name: "Mafiya", task: "Tunda sheriklaringiz bilan bittasini tanlang, kunduzi o'zingizni bildirmang." },
  doctor: { name: "Doktor", task: "Har tun bir kishini himoya qiling. Bir odamni ketma-ket ikki marta bo'lmaydi." },
  detective: { name: "Detektiv", task: "Har tun bir kishini tekshirib, mafiyami yo'qmi bilib olasiz." },
  citizen: { name: "Fuqaro", task: "Kunduzi gapga quloq soling va mafiyani ovoz bilan chiqaring." },
};

function prompt(g: View, watching: boolean): string {
  if (watching) return "Tomosha qilyapsiz";
  if (g.phase === "end") return "";
  if (g.dead) return "Siz o'yindan chiqdingiz, davomini kuzating";
  if (g.phase === "night") {
    if (!g.targets.length) return g.role === "mafia" ? "Birinchi tun: sheriklaringiz bilan tanishing" : g.role === "detective" && g.picks[me()] ? "Natija tongda" : "Shahar uxlayapti";
    return { mafia: "Kimni olib tashlaymiz?", doctor: "Kimni himoya qilasiz?", detective: "Kimni tekshirasiz?", citizen: "" }[g.role!];
  }
  if (g.phase === "day") return "Kim shubhali? Gaplashib oling";
  if (g.phase === "vote") return "Kimni chiqaramiz?";
  return "Ovozlar sanaldi";
}

export function MafiaTable({ room, act, exit, watching }: TableProps) {
  const g = room.game as View;
  const [text, setText] = useState("");
  const [seen, setSeen] = useState(false);
  const chat = useRef<HTMLDivElement>(null);
  const id = me();
  const night = g.phase === "night";
  const lastLine = g.chat[g.chat.length - 1]?.n;
  const name = (x: string) => g.seats.find((s) => s.id === x)?.name ?? "";

  useEffect(() => {
    chat.current?.scrollTo({ top: chat.current.scrollHeight });
  }, [lastLine]);
  useEffect(() => {
    haptic.hit("medium");
  }, [g.phase]);

  const canTalk = !watching && !g.dead && g.phase !== "end" && (!night || g.role === "mafia");
  const voting = g.phase === "vote" || g.phase === "verdict";
  const votesFor = (x: string) => Object.entries(g.picks).filter(([, t]) => t === x).map(([v]) => v);
  const mine = g.picks[id];
  const send = async () => {
    const t = text.trim();
    if (!t) return;
    setText("");
    if (!(await attempt(act({ type: "chat", text: t })))) setText(t);
  };

  return (
    <main className={`mafia-table ${night ? "night" : ""}`}>
      <Back onBack={exit} dark={night} />
      <header>
        <h1>{night ? `${g.day}-tun` : g.phase === "end" ? (g.won === "mafia" ? "Mafiya yutdi" : "Shahar yutdi") : `${g.day}-kun`}</h1>
        {g.role && <button className={`role ${g.role}`} onClick={() => setSeen(false)}>{ROLE[g.role].name}</button>}
      </header>
      <Timer deadline={g.phase === "end" ? 0 : g.deadline} total={g.total} />
      <p className="ask">{prompt(g, watching)}</p>
      <ul className="people">
        {g.seats.map((s) => {
          const can = !watching && g.targets.includes(s.id);
          const check = g.checks.find((c) => c.id === s.id);
          const votes = voting || night ? votesFor(s.id) : [];
          return (
            <li key={s.id}>
              <button disabled={!can} className={`${s.dead ? "dead" : ""} ${can ? "can" : ""} ${mine === s.id ? "picked" : ""}`} onClick={() => (haptic.tap(), attempt(act({ type: "pick", target: s.id })))}>
                <Avatar id={s.id} name={s.name} size={46} />
                {votes.length > 0 && <em>{votes.length}</em>}
                <span>{s.id === id ? "Siz" : s.name}</span>
                <small className={s.role ?? (check ? (check.mafia ? "mafia" : "citizen") : "")}>{s.role && (s.id !== id || s.dead) ? ROLE[s.role].name : check ? (check.mafia ? "mafiya!" : "toza") : ""}</small>
              </button>
            </li>
          );
        })}
      </ul>
      {!watching && !g.dead && g.phase === "vote" && <Button kind="ghost" onClick={() => attempt(act({ type: "pick", target: "" }))}>{mine === "" ? "Hech kimni tanlamadingiz" : "Hech kimni"}</Button>}
      {!watching && !g.dead && g.phase === "day" && <Button kind="soft" disabled={g.iReady} onClick={() => attempt(act({ type: "ready" }))}>{g.iReady ? `Tayyor: ${g.ready} kishi` : "Ovoz berishga tayyorman"}</Button>}
      <div className="chat" ref={chat}>
        {g.chat.map((c) => (
          <p key={c.n} className={!c.who ? "narrator" : c.who === id ? "own" : ""}>
            {c.who && c.who !== id && <b>{name(c.who)}</b>} {c.text}
          </p>
        ))}
      </div>
      {canTalk && (
        <form className="say-box" onSubmit={(e) => (e.preventDefault(), void send())}>
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={200} placeholder={night ? "Sheriklarga yozing" : "Fikringizni yozing"} enterKeyHint="send" />
          <button aria-label="Yuborish" disabled={!text.trim()}><svg viewBox="0 0 24 24" width="22" height="22"><path d="M4 12l16-8-5 16-3-6z" fill="currentColor" /></svg></button>
        </form>
      )}
      {!seen && g.role && !g.dead && g.phase !== "end" && (
        <Sheet onClose={() => setSeen(true)}>
          <div className={`role-card ${g.role}`}>
            <small>Sizning rolingiz</small>
            <h2>{ROLE[g.role].name}</h2>
            <p>{ROLE[g.role].task}</p>
            {g.role === "mafia" && g.seats.some((s) => s.role === "mafia" && s.id !== id) && <p>Sherik: {g.seats.filter((s) => s.role === "mafia" && s.id !== id).map((s) => s.name).join(", ")}</p>}
          </div>
          <Button onClick={() => setSeen(true)}>Tushundim</Button>
        </Sheet>
      )}
    </main>
  );
}
