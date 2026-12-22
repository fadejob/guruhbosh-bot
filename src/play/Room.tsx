import { useEffect, useRef } from "react";
import type { Role } from "@/modules/arcade/rules/mafia";
import { api, me, useRoom, type RoomView } from "./api";
import { Art, BoardCorner } from "./Art";
import { CardFace, Fan } from "./Card";
import { CheckersRoom } from "./Checkers";
import { Icon } from "./icons";
import { DuelRoom } from "./Jump";
import { MafiaTable, ROLE } from "./Mafia";
import { haptic, openTg } from "./tg";
import { Back, Button, Finale, Notice, Plate, attempt, toast, useTint } from "./ui";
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
  uno: "Rangi yoki belgisi mos kartani tashlang. Bitta karta qolganda UNO deng.",
  mafia: "Tunda mafiya bittasini tanlaydi, kunduzi hamma ovoz beradi. Odam yetmasa, o'rnini kompyuter to'ldiradi.",
  checkers: "Urish majburiy, damka uzoqqa yuradi. Har yurishga 1 daqiqa.",
  duel: "Hammaga bir xil yo'l, 60 soniya. Kim ko'p ball yig'sa, o'sha yutadi.",
};
const TINT: Record<string, string> = { uno: "#5a0a16", mafia: "#17181a", checkers: "#3a2417", duel: "#222d3a" };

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
  const bots = room.seats.filter((s) => s.bot).length;
  const enough = room.bots || room.seats.length >= room.min;
  const free = Math.min(room.max, Math.ceil((room.seats.length + 1) / 4) * 4) - room.seats.length;
  return (
    <main className={`setup lobby ${room.type}`}>
      <Back onBack={exit} />
      <div className="lobby-art">{room.type === "uno" ? <Fan cards={["b4", "gR", "yD", "r7"]} /> : <Art id={room.type === "duel" ? "jump" : room.type} />}</div>
      <h1>{room.seats.length > 1 ? `Stolda ${room.seats.length} kishi` : TITLE[room.type]}</h1>
      <p className="how">{RULES[room.type]}</p>
      <ul className="seats">
        {room.seats.map((s) => <li key={s.id}><Plate id={s.id} name={s.name} size={54} /><span>{s.id === me() ? "Siz" : s.name}</span></li>)}
        {Array.from({ length: Math.max(0, free) }, (_, i) => <li key={`free${i}`}><button className="slot" onClick={() => void invite(room)} aria-label="Do'stni chaqirish"><Icon name="plus" size={20} /></button></li>)}
      </ul>
      <footer>
        {host && room.bots && (
          <div className="stepper">
            <span>Kompyuter o'yinchilar</span>
            <button disabled={!bots} onClick={() => attempt(act({ type: "unbot" }))} aria-label="Kamaytirish"><Icon name="minus" /></button>
            <b>{bots}</b>
            <button disabled={room.seats.length >= room.max} onClick={() => attempt(act({ type: "bot" }))} aria-label="Ko'paytirish"><Icon name="plus" /></button>
          </div>
        )}
        {host ? (
          <Button disabled={!enough} onClick={() => attempt(act({ type: "start" }))}>{enough ? "Boshlash" : "O'yinchi kutilmoqda"}</Button>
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
      <Finale kind="paper" title={g.won === "mafia" ? "Mafiya yutdi" : "Shahar yutdi"} note={g.won === "mafia" ? "Shahar mafiyani topa olmadi" : "Mafiya fosh bo'ldi"} gain={mine} actions={actions}>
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
    return <Finale kind="wood" art={<BoardCorner />} title={title} note={`${g.why === "resign" && played && !won ? "Taslim bo'ldingiz." : why} ${left}`.trim()} gain={mine} actions={actions} />;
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
