/** The interrogation room: the person types, the suspect answers in their own voice, and evidence can be put on the table. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { MyCase } from "@/modules/arcade/rules/detective";
import type { Act } from "./Room";
import { haptic } from "./tg";
import { attempt } from "./ui";

type Person = MyCase["suspects"][number];
const MOOD = { calm: "Xotirjam", nervous: "Bezovta", angry: "Jahli chiqqan", sad: "Ezilgan" };

/** The newest answer appears as it is spoken; a tap or reduced motion shows it whole. */
function Spoken({ text, onGrow }: { text: string; onGrow: () => void }) {
  const [n, setN] = useState(() => (matchMedia("(prefers-reduced-motion: reduce)").matches ? text.length : 0));
  const done = n >= text.length;
  useEffect(() => {
    if (done) return;
    const id = setTimeout(() => (setN((x) => x + 2), onGrow()), 28);
    return () => clearTimeout(id);
  }, [n, done, onGrow]);
  return <p className="line them" onClick={() => setN(text.length)}><span aria-hidden="true">{text.slice(0, n)}</span><span className="only-read">{text}</span></p>;
}

export function Interview({ mine, person, act, leads, onBack }: { mine: MyCase; person: Person; act: Act; leads: ReactNode[]; onBack: () => void }) {
  const [text, setText] = useState("");
  const [show, setShow] = useState<string | null>(null);
  const [table, setTable] = useState(false); // the row of evidence to choose from
  const [waiting, setWaiting] = useState<{ q: string; shown?: string } | null>(null);
  const [before] = useState(person.talk.length); // answers already there when the room was entered are not spoken again
  const [known, setKnown] = useState(() => mine.words.map((w) => w.id)); // statements in the notebook before the last question
  const end = useRef<HTMLDivElement>(null);
  const [down] = useState(() => () => end.current?.scrollIntoView({ block: "end" }));
  const closed = !!mine.answers || !mine.sceneDone || mine.left < 1;
  const evidence = mine.evidence.find((e) => e.id === show);
  const mood = person.talk.at(-1)?.mood ?? "calm";
  const fresh = mine.words.filter((w) => w.who === person.id && !known.includes(w.id));
  useEffect(() => {
    if (person.talk.length || waiting) down();
  }, [person.talk.length, waiting, down]);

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
  const said = (q: string, shown?: string) => <p className="line you">{shown && <small>Ko'rsatdingiz: {shown}</small>}{q}</p>;

  return (
    <div className={`room-talk ${mood}`}>
      <div className="quiz-art" style={{ backgroundImage: `url(${mine.interrogation})` }}>
        <img src={person.image} alt={person.name} />
        <div><b>{person.name}</b><small>{person.role}, {person.age} yosh</small><em>{MOOD[mood]}</em></div>
        <button onClick={onBack}>Hammasi</button>
      </div>
      <div className="talk">
        <p className="dim">{person.traits.join(". ")}.</p>
        <p className="line them"><small>Dastlabki bayonot</small>{person.statement}</p>
        {person.talk.map((x, i) => (
          <div key={i}>
            {said(x.q, x.shown)}
            {i >= before && i === person.talk.length - 1 ? <Spoken text={x.a} onGrow={down} /> : <p className="line them">{x.a}</p>}
          </div>
        ))}
        {waiting && <div>{said(waiting.q, waiting.shown)}<p className="line them wait" role="status" aria-label={`${person.name} o'ylayapti`}><i /><i /><i /></p></div>}
        {!waiting && fresh.map((w) => <p className="noted" key={w.id}><b>Daftarga yozildi</b>{w.text}</p>)}
        {!waiting && leads}
        <div ref={end} />
      </div>
      <form className="asking" onSubmit={(e) => (e.preventDefault(), void send())}>
        {closed ? (
          <p className="dim">{mine.answers ? "Xulosa topshirilgan, so'roq tugadi." : !mine.sceneDone ? "Avval voqea joyidagi izlarni toping." : "Savollaringiz tugadi. Endi topganlaringizga tayaning."}</p>
        ) : (
          <>
            {table && (
              <div className="on-table">
                {mine.evidence.map((e) => <button type="button" key={e.id} className={show === e.id ? "picked" : ""} aria-pressed={show === e.id} onClick={() => (haptic.tap(), setShow(show === e.id ? null : e.id), setTable(false))}><img src={e.image} alt="" /><span>{e.title}</span></button>)}
              </div>
            )}
            <div className="asking-top">
              <button type="button" aria-expanded={table} onClick={() => (haptic.tap(), setTable(!table))}>{evidence ? `Stolda: ${evidence.title}` : "Dalil ko'rsatish"}</button>
              <small>{mine.left} ta savol qoldi</small>
            </div>
            <div className="asking-row">
              <input value={text} maxLength={200} enterKeyHint="send" autoComplete="off" placeholder={`${person.name}ga savol bering`} aria-label={`${person.name}ga savol`} onChange={(e) => setText(e.target.value)} />
              <button type="submit" disabled={!!waiting || (text.trim().length < 2 && !show)}>So'rash</button>
            </div>
          </>
        )}
      </form>
    </div>
  );
}
