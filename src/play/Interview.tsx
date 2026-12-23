/** The interrogation: a plain conversation over the whole screen. The person types, the suspect answers in their own voice, and evidence can be put on the table. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { MyCase } from "@/modules/arcade/rules/detective";
import { Icon } from "./icons";
import type { Act } from "./Room";
import { haptic } from "./tg";
import { attempt, useBack } from "./ui";

type Person = MyCase["suspects"][number];
const MOOD = { calm: "Xotirjam", nervous: "Bezovta", angry: "Jahli chiqqan", sad: "Ezilgan" };

export function Interview({ mine, person, act, clock, leads, onBack }: { mine: MyCase; person: Person; act: Act; clock: ReactNode; leads: ReactNode[]; onBack: () => void }) {
  useBack(onBack);
  const [text, setText] = useState("");
  const [show, setShow] = useState<string | null>(null);
  const [table, setTable] = useState(false); // the row of evidence to choose from
  const [waiting, setWaiting] = useState<{ q: string; shown?: string } | null>(null);
  const [known, setKnown] = useState(() => mine.words.map((w) => w.id)); // statements in the notebook before the last question
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const closed = !!mine.answers || !mine.sceneDone || mine.left < 1;
  const evidence = mine.evidence.find((e) => e.id === show);
  const mood = person.talk.at(-1)?.mood ?? "calm";
  const fresh = mine.words.filter((w) => w.who === person.id && !known.includes(w.id));

  useEffect(() => {
    const down = () => list.current?.scrollTo(0, list.current.scrollHeight);
    if (person.talk.length || waiting) down();
    addEventListener("resize", down); // the keyboard has opened
    return () => removeEventListener("resize", down);
  }, [person.talk.length, waiting]);
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`; // grows with a long question
  }, [text]);

  const send = async () => {
    const q = text.trim();
    if (waiting || closed || (q.length < 2 && !show)) return;
    haptic.tap();
    setKnown(mine.words.map((w) => w.id));
    setWaiting({ q: q || "Bunga nima deysiz?", shown: evidence?.title });
    setText("");
    setTable(false);
    const ok = await attempt(act({ type: "question", who: person.id, text: q, show: show ?? undefined }));
    setWaiting(null);
    if (ok) setShow(null);
    else setText(q); // nothing typed is lost
  };
  const said = (q: string, shown?: string) => <p className="line you">{shown && <small>Dalil: {shown}</small>}{q}</p>;
  const keepKeyboard = (e: { preventDefault: () => void }) => e.preventDefault(); // a tap on a button must not close it

  return (
    <div className="room-talk">
      <header>
        <button onClick={onBack} aria-label="Gumondorlar ro'yxati"><Icon name="back" /></button>
        <img src={person.image} alt="" />
        <p><b>{person.name}</b><small className={mood}>{MOOD[mood]}</small></p>
        <p className="left">{clock}<small>{mine.left} ta savol</small></p>
      </header>
      <div className="talk" ref={list}>
        <p className="about">{person.role}, {person.age} yosh. {person.traits.join(". ")}.</p>
        <p className="line them">{person.statement}</p>
        {person.talk.map((x, i) => <div key={i}>{said(x.q, x.shown)}<p className="line them">{x.a}</p></div>)}
        {waiting && <div>{said(waiting.q, waiting.shown)}<p className="about" role="status">{person.name} javob beryapti…</p></div>}
        {!waiting && fresh.map((w) => <p className="noted" key={w.id}><b>Daftarga yozildi:</b> {w.text}</p>)}
        {!waiting && leads}
      </div>
      {closed ? (
        <p className="asking about">{mine.answers ? "Xulosa topshirilgan, so'roq tugadi." : !mine.sceneDone ? "Savol berish uchun avval voqea joyidagi izlarni toping." : "Savollaringiz tugadi. Endi topganlaringizga tayaning."}</p>
      ) : (
        <form className="asking" onSubmit={(e) => (e.preventDefault(), void send())}>
          {table && (
            <div className="on-table">
              {mine.evidence.map((e) => <button type="button" key={e.id} onPointerDown={keepKeyboard} onClick={() => (haptic.tap(), setShow(e.id), setTable(false))}><img src={e.image} alt="" /><span>{e.title}</span></button>)}
            </div>
          )}
          <div className="ask-box" onClick={() => field.current?.focus()}>
            {evidence && <button type="button" className="shown" onPointerDown={keepKeyboard} onClick={() => setShow(null)} aria-label={`${evidence.title}: dalilni olib qo'yish`}><img src={evidence.image} alt="" /><span>{evidence.title}</span><Icon name="close" size={18} /></button>}
            <button type="button" aria-expanded={table} aria-label="Dalil ko'rsatish" onPointerDown={keepKeyboard} onClick={() => (haptic.tap(), setTable(!table))}><Icon name={table ? "close" : "clip"} /></button>
            <textarea
              ref={field}
              rows={1}
              value={text}
              maxLength={200}
              enterKeyHint="send"
              autoComplete="off"
              placeholder={evidence ? "Bu haqda so'rang" : "Savol yozing"}
              aria-label={`${person.name}ga savol`}
              onChange={(e) => setText(e.target.value.replace(/\n/g, " "))}
              onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && (e.preventDefault(), void send())}
            />
            <button type="submit" className="ask-send" aria-label="So'rash" onPointerDown={keepKeyboard} disabled={!!waiting || (text.trim().length < 2 && !show)}><Icon name="send" /></button>
          </div>
        </form>
      )}
    </div>
  );
}
