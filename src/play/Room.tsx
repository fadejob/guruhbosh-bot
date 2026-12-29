import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import type { Role } from "@/modules/arcade/rules/mafia";
import { CASES, type CaseId } from "@/modules/arcade/cases/covers";
import { PARTS, type PartId } from "@/modules/arcade/escape/covers";
import { MAP_IDS, GOAL } from "@/modules/arcade/rules/trail";
import type { MapId } from "@/modules/arcade/rules/maps";
import { BOT_NAME, withBots } from "@/modules/arcade/rules/types";
import { api, me, type RoomView } from "./api";
import { Art, BoardArt } from "./Art";
import { CardFace, Fan } from "./Card";
import { CheckersRoom } from "./Checkers";
import { Icon } from "./icons";
import { CaseResult, DetectiveTable, ReadyButton } from "./Detective";
import { DuelRoom } from "./Jump";
import { PongDuelRoom } from "./PongDuel";
import { MafiaTable, ROLE } from "./Mafia";
import { useTable, type Fresh, type TableView } from "./table";
import { haptic, openTg, shareMessage } from "./tg";
import { Back, Button, Finale, NIGHT, Notice, Plate, attempt, toast, useTint } from "./ui";
import { MAP, Maps, Squares, TrailTable } from "./Trail";
import { UnoTable } from "./Uno";
import { FELT, MODE, Modes, XoRoom } from "./Xo";

const EscapeTable = dynamic(() => import("./Escape").then((m) => m.EscapeTable), { ssr: false });
const EscapeResult = dynamic(() => import("./Escape").then((m) => m.EscapeResult), { ssr: false });

export type Act = (action: object) => Promise<void>;
export interface TableProps {
  room: TableView;
  act: Act;
  exit: () => void;
  watching: boolean;
}
const TITLE: Record<string, string> = { uno: "UNO", mafia: "Mafiya", checkers: "Shashka", duel: "Sakrash dueli", trail: "Xodilka", xo: "X-O", detective: "Detektiv", escape: "Escape Room", pongduel: "Ping-pong dueli" };
const RULES: Record<string, string> = {
  uno: "Rangi yoki belgisi mos kartani tashlang. Kartasi birinchi tugagan yutadi.",
  mafia: "Tunda mafiya ishlaydi, kunduzi hamma ovoz berib, uni topadi.",
  checkers: "Urish majburiy, damka uzoqqa yuradi. Har yurishga 1 daqiqa.",
  duel: "Hammaga bir xil yo'l, 60 soniya. Kim ko'p ball yig'sa, o'sha yutadi.",
  trail: "Tosh tashlang va marraga birinchi yeting. ? katagida nima qilishni o'zingiz tanlaysiz.",
  detective: "Har kim mustaqil tergov qiladi: joyni ko'ring, so'roq qiling, dalillarni bog'lang. Eng aniq xulosa yutadi.",
  escape: "Hamma bir jamoa: xonalarni birga tekshiring, buyumlar umumiy. 22 daqiqada chiqishingiz kerak.",
  xo: "Ikki g'alabagacha, ko'pi bilan 5 ta taxta. Har yurishga 20 soniya.",
  pongduel: "11 ochkogacha, 2 ochko farq bilan. Har kim o'z telefonida o'ynaydi, to'p jonli uchadi. Raketkani barmoq bilan yuring, yuqoriga siltasangiz kuchli zarba.",
};
/** Two-player games wait for somebody to sit down (a friend or the bot); at the others the bots fill the seats by themselves. */
const mayStart = (room: RoomView, seats: number) => seats >= room.min || (room.bots && room.max > 2 && room.type !== "duel");
const TINT: Record<string, string> = { uno: "#5a0a16", mafia: "#17181a", checkers: NIGHT, duel: NIGHT, trail: "#101113", xo: FELT, detective: "#0d1512", escape: "#0a100d", pongduel: "#0b0f14" };

/** Everything that waits for the connection tries at once instead of sitting out its pause; the button rests meanwhile. */
function tryAgain() {
  dispatchEvent(new Event("online"));
  return new Promise((r) => setTimeout(r, 1500));
}

export function Room({ id, fresh, onExit }: { id: string | null; fresh: Fresh | null; onExit: () => void }) {
  const { room, act, offline, guest, toGuest, leave } = useTable(id, fresh, (m) => (toast(m), onExit()));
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
          <Notice art={<Icon name="offline" size={210} />} title={offline === "server" ? "Server javob bermayapti" : "Internet uzildi"} note={offline === "server" ? "Internetingiz joyida, ayb bizda. O'yin saqlangan, o'zimiz qayta urinyapmiz." : "O'yin saqlangan. Ulanish tiklansa, shu joydan davom etasiz."}>
            <Button onClick={tryAgain}>Qayta urinish</Button>
          </Notice>
        ) : (
          <Notice art={<span className="shuffle"><i className="card back-side" /><i className="card back-side" /><i className="card back-side" /></span>} title="Stol ochilyapti" note="Bir necha soniya" />
        )}
      </main>
    );
  const exit = () => {
    leave(); // a running game stays open: you can come back to it from the menu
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
      {room.type === "pongduel" && <PongDuelRoom key={(room.game as { startAt: number }).startAt} {...props} />}
      {room.type === "trail" && <TrailTable {...props} />}
      {room.type === "xo" && <XoRoom {...props} />}
      {room.type === "detective" && room.status === "playing" && <DetectiveTable {...props} />}
      {room.type === "escape" && room.status === "playing" && <EscapeTable key={(room.game as { startAt: number }).startAt} {...props} />}
      {guest && (
        <div className="cut guest" role="status">
          <p><b>{guest.name}</b> stolingizga keldi</p>
          <button className="go" onClick={() => (haptic.tap(), toGuest())}>O'tish</button>
        </div>
      )}
      {offline && room.status === "playing" && <p className="cut" role="status"><Icon name="offline" size={18} /> {offline === "server" ? "Server javob bermayapti" : "Internet uzildi"}, o'yin saqlangan</p>}
      {room.status === "finished" && room.type === "detective" && <CaseResult {...props} />}
      {room.status === "finished" && room.type === "escape" && <EscapeResult {...props} />}
      {room.status === "finished" && room.type !== "detective" && room.type !== "escape" && <Result room={room} act={act} exit={exit} />}
    </>
  );
}

/** A message with a button to the table; only an old Telegram gets the plain link. */
function invite(room: RoomView) {
  if (!room.id) return Promise.resolve(toast("Stol hali serverda ochilmadi, internetni kutyapmiz"));
  return api<{ url: string; prepared?: string }>("invite", { room: room.id }).then(
    (r) => {
      if (r.prepared && shareMessage(r.prepared)) return;
      openTg(`https://t.me/share/url?url=${encodeURIComponent(r.url)}&text=${encodeURIComponent(`${TITLE[room.type]} o'ynaymizmi?`)}`);
    },
    (e) => toast((e as Error).message),
  );
}

function Lobby({ room, act, exit }: { room: RoomView; act: Act; exit: () => void }) {
  const seated = room.seats.some((s) => s.id === me());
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
  /** the board or mode just tapped, also shown at once */
  const [choice, setChoice] = useState<string | null>(null);
  const [help, setHelp] = useState(false);
  const option = choice ?? room.option ?? "";
  const pick = host
    ? (id: string) => {
        setChoice(id);
        void attempt(act({ type: "setup", option: id }));
      }
    : undefined;
  const trail = room.type === "trail";
  const story = room.type === "detective" ? CASES[option as CaseId] : room.type === "escape" ? PARTS[option as PartId] : null;
  const isReady = (id: string) => id === room.host || id.startsWith("bot") || !!room.ready?.includes(id);
  const allReady = !room.ready || room.seats.every((s) => isReady(s.id));
  useEffect(() => {
    if (trail && option) new Image().src = `/play/trail/${option}.webp`; // the big picture is here before the game starts
  }, [trail, option]);
  const begin = () => {
    next.current = null; // the start carries the number itself
    return attempt(act({ type: "start", bots, option }));
  };
  const enough = mayStart(room, seats.length);
  const free = Math.min(room.max, Math.ceil((seats.length + 1) / 4) * 4) - seats.length;
  return (
    <main className={`setup lobby ${room.type}`}>
      <Back onBack={exit} />
      <div className="lobby-art">{story ? <img className="cover-pic" src={story.cover} alt="" /> : trail ? <img className="cover-pic" src={`/play/trail/${option}-s.webp`} alt="" /> : room.type === "uno" ? <Fan cards={["b4", "gR", "yD", "r7"]} /> : <Art id={room.type === "duel" ? "jump" : room.type === "pongduel" ? "pong" : room.type} />}</div>
      <h1>{seats.length > 1 ? `Stolda ${seats.length} kishi` : TITLE[room.type]}</h1>
      {trail && <h2>{MAP[option as MapId].name}</h2>}
      {story && <h2>{story.name}</h2>}
      <p className="how">{RULES[room.type]}</p>
      {story && <p className="code">Xona kodi <b>{room.code}</b></p>}
      {trail && <Maps value={option} onPick={pick} />}
      {trail && <button className="role-link" onClick={() => setHelp(true)}>Kataklar nima qiladi?</button>}
      {room.type === "xo" && <Modes value={option} onPick={pick} />}
      <ul className="seats">
        {seats.map((s) => <li key={s.id}><Plate id={s.id} name={s.name} size={54} /><span>{s.id === me() ? "Siz" : s.name}</span>{room.ready && <small className={isReady(s.id) ? "ready" : ""}>{isReady(s.id) ? "Tayyor" : "Tayyor emas"}</small>}</li>)}
        {Array.from({ length: Math.max(0, free) }, (_, i) => <li key={`free${i}`}><button className="slot" onClick={() => void invite(room)} aria-label="Do'stni chaqirish"><Icon name="plus" size={20} /></button></li>)}
      </ul>
      <footer>
        {host && room.bots && (
          <div className="stepper">
            <span>{room.type === "escape" ? "Bot sheriklar" : room.max > 2 ? `${BOT_NAME} va sheriklari` : `${BOT_NAME} raqib bo'lsin`}</span>
            <button disabled={!bots} onClick={() => void addBots(-1)} aria-label="Kamaytirish"><Icon name="minus" /></button>
            <b>{bots}</b>
            <button disabled={seats.length >= room.max} onClick={() => void addBots(1)} aria-label="Ko'paytirish"><Icon name="plus" /></button>
          </div>
        )}
        {host ? (
          <Button disabled={!enough || !allReady} onClick={begin}>{!enough ? "O'yinchi kutilmoqda" : allReady ? "Boshlash" : "Hamma tayyor bo'lishi kerak"}</Button>
        ) : room.ready && seated ? (
          <ReadyButton room={room} act={act} />
        ) : (
          <p className="wait">{room.seats.find((s) => s.id === room.host)?.name} boshlashini kutyapmiz</p>
        )}
        <Button kind="line" icon="invite" disabled={room.seats.length >= room.max} onClick={() => invite(room)}>Do'stni chaqirish</Button>
      </footer>
      {help && <Squares map={option as MapId} onClose={() => setHelp(false)} />}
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
  at?: number[];
  wins?: [number, number];
  mode?: keyof typeof MODE;
  gone?: number;
}

function Result({ room, act, exit }: { room: RoomView; act: Act; exit: () => void }) {
  const g = room.game as EndGame;
  const mine = room.award?.[me()];
  const won = !!room.winners?.includes(me());
  const played = g.seats.some((s) => s.id === me());
  const first = g.seats.find((s) => room.winners?.includes(s.id));
  const kind = room.type;
  const nextMap = kind === "trail" ? MAP_IDS[(MAP_IDS.indexOf(room.option as MapId) + 1) % MAP_IDS.length] : undefined;
  const again = nextMap ? "Keyingi taxta" : kind === "checkers" && !won && first ? "Qasos olaman" : "Yana bir marta";
  const actions = (
    <>
      <Button kind="line" onClick={exit}>Chiqish</Button>
      {room.host === me() ? (
        <Button disabled={!mayStart(room, room.seats.length)} onClick={() => attempt(act({ type: "start", ...(nextMap ? { option: nextMap } : {}) }))}>{again}</Button>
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
  if (kind === "xo") {
    const [a, b] = g.wins!;
    const why = g.gone! < 0 ? "" : g.seats[g.gone!].id === me() ? "O'yinni topshirdingiz. " : `${g.seats[g.gone!].name} o'yinni topshirdi. `;
    return <Finale kind="xo" title={title} note={`${why}Hisob ${Math.max(a, b)} ga ${Math.min(a, b)}.`} gain={mine} actions={actions} />;
  }
  if (kind === "trail") {
    const at = g.at!;
    const order = g.seats.map((_, i) => i).sort((x, y) => at[y] - at[x]);
    return (
      <Finale kind="trail" art={<img src={`/play/trail/p${order[0]}.webp`} alt="" />} title={title} gain={mine} actions={actions}>
        <ol className="rank">
          {order.map((i, k) => <li key={g.seats[i].id}><i>{k + 1}</i><img className="mini" src={`/play/trail/p${i}.webp`} alt="" /><b>{g.seats[i].id === me() ? "Siz" : g.seats[i].name}</b><small>{at[i] === GOAL ? "marrada" : `${at[i]}-katak`}</small></li>)}
        </ol>
      </Finale>
    );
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
