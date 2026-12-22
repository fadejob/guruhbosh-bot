import { useEffect, useRef } from "react";
import { api, me, useRoom, type RoomView } from "./api";
import { CheckersRoom } from "./Checkers";
import { DuelRoom } from "./Jump";
import { MafiaTable } from "./Mafia";
import { haptic, openTg } from "./tg";
import { Avatar, Back, Button, attempt, toast } from "./ui";
import { UnoTable } from "./Uno";

export type Act = (action: object) => Promise<void>;
const TITLE: Record<string, string> = { uno: "UNO", mafia: "Mafiya", checkers: "Shashka", duel: "Sakrash dueli" };
const RULES: Record<string, string> = {
  uno: "Rangi yoki belgisi mos kartani tashlang. Bitta karta qolsa, UNO deb bosing, aks holda tutib olishadi.",
  mafia: "Tunda mafiya bittasini tanlaydi, kunduzi hamma gaplashib, ovoz beradi. Odam yetmasa, o'rnini kompyuter to'ldiradi.",
  checkers: "Urish majburiy, damka uzoqqa yuradi. Har yurishga 1 daqiqa.",
  duel: "Hammaga bir xil yo'l, 60 soniya. Kim ko'p ball yig'sa, o'sha yutadi.",
};

export function Room({ id, onExit }: { id: string; onExit: () => void }) {
  const { room, act } = useRoom(id, (m) => (toast(m), onExit()));
  const status = room?.status;
  const won = !!room?.winners?.includes(me());
  const before = useRef<string>(undefined);
  useEffect(() => {
    if (before.current === "playing" && status === "finished") haptic.end(won ? "success" : "warning");
    before.current = status;
  }, [status, won]);

  if (!room) return <main className="lobby"><Back onBack={onExit} /></main>;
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
      {room.status === "finished" && <Result room={room} act={act} exit={exit} />}
    </>
  );
}
export interface TableProps {
  room: RoomView;
  act: Act;
  exit: () => void;
  watching: boolean;
}

function invite(room: RoomView) {
  api<{ url: string }>("link", { room: room.id }).then(
    (r) => openTg(`https://t.me/share/url?url=${encodeURIComponent(r.url)}&text=${encodeURIComponent(`${TITLE[room.type]} o'ynaymizmi?`)}`),
    (e) => toast((e as Error).message),
  );
}

function Lobby({ room, act, exit }: { room: RoomView; act: Act; exit: () => void }) {
  const host = room.host === me();
  const bots = room.seats.filter((s) => s.bot).length;
  const enough = room.bots || room.seats.length >= room.min;
  return (
    <main className={`lobby ${room.type}`}>
      <Back onBack={exit} dark />
      <h1>{TITLE[room.type]}</h1>
      <p className="how">{RULES[room.type]}</p>
      <ul className="seats">
        {room.seats.map((s) => (
          <li key={s.id}><Avatar id={s.id} name={s.name} /><b>{s.name}</b>{s.id === room.host && <small>ochdi</small>}{s.bot && <small>kompyuter</small>}</li>
        ))}
        {room.seats.length < room.max && <li className="free"><button onClick={() => invite(room)}>Do'stni chaqirish</button></li>}
      </ul>
      <footer>
        {host && room.bots && (
          <div className="stepper">
            <span>Kompyuter o'yinchilar</span>
            <button disabled={!bots} onClick={() => attempt(act({ type: "unbot" }))} aria-label="Kamaytirish">−</button>
            <b>{bots}</b>
            <button disabled={room.seats.length >= room.max} onClick={() => attempt(act({ type: "bot" }))} aria-label="Ko'paytirish">+</button>
          </div>
        )}
        {host ? (
          <Button disabled={!enough} onClick={() => attempt(act({ type: "start" }))}>{enough ? "Boshlash" : "O'yinchi kutilmoqda"}</Button>
        ) : (
          <p className="wait">{room.seats.find((s) => s.id === room.host)?.name} boshlashini kutyapmiz</p>
        )}
      </footer>
    </main>
  );
}

function Result({ room, act, exit }: { room: RoomView; act: Act; exit: () => void }) {
  const seats = (room.game as { seats: { id: string; name: string }[] }).seats;
  const winners = seats.filter((s) => room.winners?.includes(s.id));
  const mine = room.award?.[me()];
  const won = room.winners?.includes(me());
  const waiting = room.seats.length;
  return (
    <div className="result">
      <h2>{!winners.length ? "Durang" : won ? "Yutdingiz!" : `${winners.map((w) => w.name).join(", ")} yutdi`}</h2>
      {mine !== undefined && <p className="gain">+{mine} ball</p>}
      <div className="row">
        <Button kind="soft" onClick={exit}>Chiqish</Button>
        {room.host === me() ? (
          <Button disabled={!room.bots && waiting < room.min} onClick={() => attempt(act({ type: "start" }))}>Yana bir marta</Button>
        ) : (
          <Button disabled onClick={() => undefined}>Yangi o'yin kutilmoqda</Button>
        )}
      </div>
    </div>
  );
}
