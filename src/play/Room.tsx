import { useEffect, useRef, useState } from "react";
import type { Role } from "@/modules/arcade/rules/mafia";
import { withBots } from "@/modules/arcade/rules/types";
import { api, me, useRoom, type RoomView } from "./api";
import { Art, BoardArt } from "./Art";
import { CardFace, Fan } from "./Card";
import { CheckersRoom } from "./Checkers";
import { Icon } from "./icons";
import { DuelRoom } from "./Jump";
import { MafiaTable, ROLE } from "./Mafia";
import { haptic, openTg } from "./tg";
import { Back, Button, Finale, NIGHT, Notice, Plate, attempt, toast, useTint } from "./ui";
import { UnoTable } from "./Uno";

export type Act = (action: object) => Promise<void>;
export interface TableProps {
  room: RoomView;
  act: Act;
  exit: () => void;
  watching: boolean;
}
const TITLE: Record<string, string> = { uno: "UNO", mafia: "Mafiya", checkers: "Shashka", duel: "Sakrash dueli" };
const RULES: Record<string, string> = {
  uno: "Rangi yoki belgisi mos kartani tashlang. Kartasi birinchi tugagan yutadi.",
  mafia: "Tunda mafiya ishlaydi, kunduzi hamma ovoz berib, uni topadi.",
  checkers: "Urish majburiy, damka uzoqqa yuradi. Har yurishga 1 daqiqa.",
  duel: "Hammaga bir xil yo'l, 60 soniya. Kim ko'p ball yig'sa, o'sha yutadi.",
};
const TINT: Record<string, string> = { uno: "#5a0a16", mafia: "#17181a", checkers: NIGHT, duel: NIGHT };

export function Room({ id, onExit }: { id: string; onExit: () => void }) {
  const { room, act, offline } = useRoom(id, (m) => (toast(m), onExit()));
  const status = room?.status;
  const won = !!room?.winners?.includes(me());
  const before = useRef<string>(undefined);
  useEffect(() => {
    if (before.current === "playing" && status === "finished") haptic.end(won ? "success" : "warning");
    before.current = status;
  }, [status, won]);

  if (!room)
    return (
      <main className="wait-screen">
        <Back onBack={onExit} />
        {offline ? (
          <Notice art={<Icon name="offline" size={210} />} title="Internet uzildi" note="O'yin saqlangan. Ulanish tiklansa, shu joydan davom etasiz." />
        ) : (
          <Notice art={<span className="shuffle"><i className="card back-side" /><i className="card back-side" /><i className="card back-side" /></span>} title="Stol ochilyapti" note="Bir necha soniya" />
        )}
      </main>
    );
  const seated = room.seats.some((s) => s.id === me());
  const exit = () => {
    // a running game stays open: you can come back to it from the menu
    if (room.status !== "playing" && seated) void api("leave", { room: id }).catch(() => undefined);
    onExit();
  };
  if (!room.game) return <Lobby room={room} act={act} exit={exit} />;
  const props = { room, act, exit, watching: !(room.game as { seats: { id: string }[] }).seats.some((s) => s.id === me()) };
  return (
    <>
      {room.type === "uno" && <UnoTable {...props} />}
      {room.type === "mafia" && <MafiaTable {...props} />}
      {room.type === "checkers" && <CheckersRoom {...props} />}
      {room.type === "duel" && <DuelRoom key={(room.game as { startAt: number }).startAt} {...props} />}
      {offline && room.status === "playing" && <p className="cut" role="status"><Icon name="offline" size={18} /> Internet uzildi, o'yin saqlangan</p>}
      {room.status === "finished" && <Result room={room} act={act} exit={exit} />}
    </>
  );
}

function invite(room: RoomView) {
  return api<{ url: string }>("link", { room: room.id }).then(
    (r) => openTg(`https://t.me/share/url?url=${encodeURIComponent(r.url)}&text=${encodeURIComponent(`${TITLE[room.type]} o'ynaymizmi?`)}`),
    (e) => toast((e as Error).message),
  );
}

function Lobby({ room, act, exit }: { room: RoomView; act: Act; exit: () => void }) {
  useTint(TINT[room.type]);
  const host = room.host === me();
  /** the number of computer players just tapped: shown at once, the server gets only the latest number */
  const [want, setWant] = useState<number | null>(null);
  const next = useRef<number | null>(null);
  const sending = useRef(false);
  const seats = want === null ? room.seats : withBots(room.seats, want, room.max);
  const bots = seats.filter((s) => s.bot).length;
  const addBots = async (d: 1 | -1) => {
    haptic.tap();
    const n = (next.current ?? bots) + d; // fast taps all count, also before the screen is drawn again
    if (n < 0 || room.seats.filter((s) => !s.bot).length + n > room.max) return;
    next.current = n;
    setWant(n);
    if (sending.current) return;
    sending.current = true;
    while (next.current !== null) {
      const now: number = next.current;
      if (!(await attempt(act({ type: "bots", bots: now }))) || next.current === now) next.current = null;
    }
    sending.current = false;
    setWant(null);
  };
  const begin = () => {
    next.current = null; // the start carries the number itself
    return attempt(act({ type: "start", bots }));
  };
  const enough = room.bots || seats.length >= room.min;
  const free = Math.min(room.max, Math.ceil((seats.length + 1) / 4) * 4) - seats.length;
  return (
    <main className={`setup lobby ${room.type}`}>
      <Back onBack={exit} />
      <div className="lobby-art">{room.type === "uno" ? <Fan cards={["b4", "gR", "yD", "r7"]} /> : <Art id={room.type === "duel" ? "jump" : room.type} />}</div>
      <h1>{seats.length > 1 ? `Stolda ${seats.length} kishi` : TITLE[room.type]}</h1>
      <p className="how">{RULES[room.type]}</p>
      <ul className="seats">
        {seats.map((s) => <li key={s.id}><Plate id={s.id} name={s.name} size={54} /><span>{s.id === me() ? "Siz" : s.name}</span></li>)}
        {Array.from({ length: Math.max(0, free) }, (_, i) => <li key={`free${i}`}><button className="slot" onClick={() => void invite(room)} aria-label="Do'stni chaqirish"><Icon name="plus" size={20} /></button></li>)}
      </ul>
      <footer>
        {host && room.bots && (
          <div className="stepper">
            <span>Kompyuter o'yinchilar</span>
            <button disabled={!bots} onClick={() => void addBots(-1)} aria-label="Kamaytirish"><Icon name="minus" /></button>
            <b>{bots}</b>
            <button disabled={seats.length >= room.max} onClick={() => void addBots(1)} aria-label="Ko'paytirish"><Icon name="plus" /></button>
          </div>
        )}
        {host ? (
          <Button disabled={!enough} onClick={begin}>{enough ? "Boshlash" : "O'yinchi kutilmoqda"}</Button>
        ) : (
          <p className="wait">{room.seats.find((s) => s.id === room.host)?.name} boshlashini kutyapmiz</p>
        )}
        <Button kind="line" icon="invite" disabled={room.seats.length >= room.max} onClick={() => invite(room)}>Do'stni chaqirish</Button>
      </footer>
    </main>
  );
}

interface EndSeat {
  id: string;
  name: string;
  cards?: number;
  role?: Role;
}
interface EndGame {
  seats: EndSeat[];
  won?: "mafia" | "town" | null;
  why?: string;
  scores?: Record<string, number>;
  board?: number[];
  top?: string;
}

function Result({ room, act, exit }: { room: RoomView; act: Act; exit: () => void }) {
  const g = room.game as EndGame;
  const mine = room.award?.[me()];
  const won = !!room.winners?.includes(me());
  const played = g.seats.some((s) => s.id === me());
  const first = g.seats.find((s) => room.winners?.includes(s.id));
  const kind = room.type;
  const again = kind === "checkers" && !won && first ? "Qasos olaman" : "Yana bir marta";
  const actions = (
    <>
      <Button kind="line" onClick={exit}>Chiqish</Button>
      {room.host === me() ? (
        <Button disabled={!room.bots && room.seats.length < room.min} onClick={() => attempt(act({ type: "start" }))}>{again}</Button>
      ) : (
        <Button disabled onClick={() => undefined}>Yangi o'yin kutilyapti</Button>
      )}
    </>
  );
  if (kind === "mafia")
    return (
      <Finale kind="paper" title={g.won === "mafia" ? "Mafiya yutdi" : "Shahar yutdi"} gain={mine} actions={actions}>
        <ol className="rank">
          {g.seats.map((s) => <li key={s.id}><Plate id={s.id} name={s.name} size={32} /><b>{s.id === me() ? "Siz" : s.name}</b>{s.role && <small className={s.role === "mafia" ? "bad" : ""}>{ROLE[s.role].name}</small>}</li>)}
        </ol>
      </Finale>
    );

  const title = !first ? "Durang" : won ? "Yutdingiz" : `${first.name} yutdi`;
  if (kind === "checkers") {
    const count = (side: 1 | -1) => (g.board ?? []).filter((p) => Math.sign(p) === side).length;
    const why = g.why === "time" ? "Vaqt tugadi." : g.why === "resign" ? "Raqib taslim bo'ldi." : g.why === "draw" ? "Hech kim ustun kela olmadi." : "";
    const left = `Taxtada ${count(1)} ta oq, ${count(-1)} ta qora dona qoldi.`;
    return <Finale kind="wood" art={<BoardArt />} title={title} note={`${g.why === "resign" && played && !won ? "Taslim bo'ldingiz." : why} ${left}`.trim()} gain={mine} actions={actions} />;
  }
  const scores = g.scores;
  const list = [...g.seats].sort((a, b) => (scores ? scores[b.id] - scores[a.id] : (a.cards ?? 0) - (b.cards ?? 0)));
  return (
    <Finale kind={kind} art={kind === "uno" ? <span className="fan two"><CardFace card="W" /><CardFace card={g.top ?? "r7"} /></span> : undefined} title={title} gain={mine} actions={actions}>
      <ol className="rank">
        {list.map((s, i) => <li key={s.id}><i>{i + 1}</i><Plate id={s.id} name={s.name} size={32} /><b>{s.id === me() ? "Siz" : s.name}</b><small>{scores ? `${scores[s.id]} ball` : s.cards ? `${s.cards} karta qoldi` : "hammasini tashladi"}</small></li>)}
      </ol>
    </Finale>
  );
}
