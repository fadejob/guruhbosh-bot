/** Detektiv: the story list, the investigation and its end. The solution lives on the server; only types come from the rules. */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { CASES, CASE_IDS, type CaseId } from "@/modules/arcade/cases/covers";
import type { DetectiveView, MyCase } from "@/modules/arcade/rules/detective";
import { Alive } from "./Alive";
import { api, clockSkew, me, type RoomView } from "./api";
import { CaseFilm } from "./CaseFilm";
import { Interview } from "./Interview";
import type { Act, TableProps } from "./Room";
import { haptic } from "./tg";
import { Back, Button, Plate, attempt, useTint } from "./ui";
import { Zoom } from "./Zoom";

const GREEN = "#0d1512";
const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

// ---- before a game ----
export function DetectiveMenu({ onExit, onOpen, onRoom }: { onExit: () => void; onOpen: (id: CaseId) => Promise<void>; onRoom: (id: string) => void }) {
  useTint(GREEN);
  const [code, setCode] = useState("");
  const join = () => attempt(api<{ room: string }>("code", { code }).then((r) => onRoom(r.room)));
  return (
    <main className="setup case">
      <Back onBack={onExit} />
      <h1>Detektiv</h1>
      <p className="how">Bir xil ish, har kimning o'z tergovi. Eng aniq xulosa yutadi.</p>
      {CASE_IDS.map((id) => {
        const c = CASES[id];
        return (
          <article className="case-card" key={id}>
            <img src={c.cover} alt="" />
            <div>
              <h2>{c.name}</h2>
              <p>{c.blurb}</p>
              <p className="facts"><span>{c.level}</span><span>2–5 kishi</span><span>{c.minutes} daqiqa</span></p>
              <Button onClick={() => onOpen(id)}>O'yinni boshlash</Button>
            </div>
          </article>
        );
      })}
      <form className="code-form" onSubmit={(e) => (e.preventDefault(), code.length === 6 && void join())}>
        <input inputMode="numeric" autoComplete="off" maxLength={6} placeholder="Xona kodi" aria-label="Xona kodi" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
        <Button kind="line" disabled={code.length !== 6} onClick={join}>Kirish</Button>
      </form>
    </main>
  );
}

export function ReadyButton({ room, act }: { room: RoomView; act: Act }) {
  const on = !!room.ready?.includes(me());
  return <Button kind={on ? "line" : "main"} onClick={() => attempt(act({ type: "ready", on: !on }))}>{on ? "Tayyorman, bekor qilish" : "Tayyorman"}</Button>;
}

// ---- the investigation ----
function Clock({ deadline }: { deadline: number }) {
  const left = () => Math.max(0, deadline - (Date.now() + clockSkew));
  const [ms, setMs] = useState(left);
  useEffect(() => {
    const id = setInterval(() => setMs(Math.max(0, deadline - (Date.now() + clockSkew))), 250);
    return () => clearInterval(id);
  }, [deadline]);
  return <strong className={ms < 60_000 ? "low" : ""} role="timer">{clock(Math.ceil(ms / 1000) * 1000)}</strong>;
}

function Sheet({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const f = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", f);
    return () => removeEventListener("keydown", f);
  }, [onClose]);
  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div>{children}</div>
    </div>
  );
}

type Tab = "scene" | "people" | "clues" | "verdict";
const TABS: [Tab, string][] = [["scene", "Voqea"], ["people", "Gumondorlar"], ["clues", "Dalillar"], ["verdict", "Xulosa"]];
const STAGE = ["voqea joyini tekshiring", "gumondorlarni so'roq qiling", "dalillarni solishtirib, xulosa topshiring"];
/** Each stage, what to do in it in plain words, and where it is done. */
const STEPS: { tab: Tab; text: string; go: string }[] = [
  { tab: "scene", text: "Voqea joyi rasmida yiltiragan izlarni toping: barmoq bilan yoriting, suring, yaqinlashtiring va bosing.", go: "Voqea joyiga" },
  { tab: "people", text: "Gumondorlarni birma-bir so'roq qiling: savolni o'zingiz yozasiz, topgan dalilni ko'rsatib so'rash ham mumkin.", go: "So'roqqa" },
  { tab: "verdict", text: "Yetarli dalil to'plandi. Xulosa bo'limidagi savollarga javob tanlang va isbotini yozib topshiring.", go: "Xulosaga" },
];

export function DetectiveTable({ room, act, exit }: TableProps) {
  const g = room.game as DetectiveView;
  useTint(GREEN);
  if (!g.me)
    return (
      <main className="setup case">
        <Back onBack={exit} />
        <h1>Tergov ketyapti</h1>
        <p className="how">Tugashiga <Clock deadline={g.deadline} /></p>
        <Others g={g} />
        <footer><Button kind="line" onClick={exit}>Chiqish</Button></footer>
      </main>
    );
  if (!g.me.begun) return <Intro g={g} mine={g.me} act={act} exit={exit} />;
  return <Desk g={g} mine={g.me} act={act} exit={exit} />;
}

const Others = ({ g }: { g: DetectiveView }) => (
  <ul className="todo">
    {g.players.map((p) => <li key={p.id}><span>{p.id === me() ? "Siz" : p.name}</span><b className={p.done ? "full" : ""}>{p.done ? "Xulosa topshirdi" : `${p.found} ta dalil`}</b></li>)}
  </ul>
);

function Intro({ g, mine, act, exit }: { g: DetectiveView; mine: MyCase; act: Act; exit: () => void }) {
  return (
    <main className="intro case">
      <Back onBack={exit} />
      <div className="intro-art"><img src={mine.intro.image} alt="" /><img src={mine.intro.object} alt="" /></div>
      <h1>{CASES[g.case].name}</h1>
      {mine.intro.text.map((t) => <p key={t}>{t}</p>)}
      <ul>{mine.intro.facts.map((t) => <li key={t}>{t}</li>)}</ul>
      <p className="task">{mine.intro.task} Vaqt hammaga bitta va allaqachon ketyapti: <Clock deadline={g.deadline} /></p>
      <ol className="case-how">
        <li><b>Voqea joyi.</b> Rasmda yiltiragan izlarni toping va bosing, har biri dalil bo'ladi.</li>
        <li><b>So'roq.</b> Izlar topilgach, gumondorlarga savol yozasiz. Savollar soni cheklangan, o'ylab so'rang.</li>
        <li><b>Xulosa.</b> Dalil yetarli bo'lgach, xulosa ochiladi: savollarga javob tanlab, isbot bilan topshirasiz.</li>
        <li>Har bosqich tugashi bilan o'zingiz keyingisiga o'tasiz. Har kim o'z tergovini alohida olib boradi, eng aniq xulosa yutadi.</li>
      </ol>
      <footer><Button onClick={() => attempt(act({ type: "begin" }))}>Tergovni boshlash</Button></footer>
    </main>
  );
}

function Desk({ g, mine, act, exit }: { g: DetectiveView; mine: MyCase; act: Act; exit: () => void }) {
  const [tab, setTab] = useState<Tab>(mine.answers ? "verdict" : "scene");
  const [who, setWho] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null); // evidence on the sheet
  const [help, setHelp] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>(mine.answers ? { ...mine.answers, proof: mine.proof ?? "" } : {});
  const go = (t: Tab) => (haptic.tap(), setWho(null), setTab(t));
  // a stage is done: say so and take the detective to the next one, unless they are in the middle of a conversation
  const [moved, setMoved] = useState<number | null>(null);
  const stageWas = useRef(mine.stage);
  const busy = useRef(false);
  busy.current = !!who;
  useEffect(() => {
    if (mine.stage <= stageWas.current || mine.answers) return void (stageWas.current = mine.stage);
    stageWas.current = mine.stage;
    const next = mine.stage;
    setMoved(next);
    haptic.end("success");
    const t = setTimeout(() => {
      setMoved(null);
      if (!busy.current) {
        setWho(null);
        setTab(STEPS[next - 1].tab);
      }
    }, 2400);
    return () => clearTimeout(t);
  }, [mine.stage, mine.answers]);
  const step = STEPS[mine.stage - 1];
  const inspect = async (id: string) => {
    haptic.tap();
    if (mine.evidence.some((e) => e.id === id) || (await attempt(act({ type: "inspect", id })))) setOpen(id);
  };
  const shown = mine.evidence.find((e) => e.id === open);
  const suspect = mine.suspects.find((s) => s.id === who);
  const talking = tab === "people" && !!suspect; // the conversation has the whole screen
  const leads = (of?: string) =>
    mine.leads.filter((l) => !of || l.from.includes(of)).map((l) => <Lead key={l.id} text={l.text} onOpen={() => inspect(l.id)} />);
  return (
    <main className="case play">
      {!talking && <Back onBack={exit} />}
      {!talking && <header className="case-top">
        <Clock deadline={g.deadline} />
        <p>Dalil {mine.evidence.length}, bayonot {mine.words.length}<br />Savol {mine.left} ta qoldi</p>
        {!mine.answers && <button onClick={() => (haptic.tap(), setHelp(true))}>Yordam</button>}
      </header>}
      {!talking && (mine.answers ? <p className="case-stage">Xulosa topshirildi. Natijani boshqalar tugatgach ko'rasiz.</p> : (
        <div className="case-step">
          <p><b>{mine.stage}/3-bosqich: {STAGE[mine.stage - 1]}</b>{step.text}</p>
          {tab !== step.tab && <button onClick={() => go(step.tab)}>{step.go}</button>}
        </div>
      ))}
      {moved && <div className="case-moved" role="status"><b>{moved - 1}-bosqich tugadi</b><span>Endi: {STAGE[moved - 1]}</span></div>}
      <div className={`case-body ${talking ? "talking" : ""}`} key={`${tab}${who ?? ""}`}>
        {tab === "scene" && (
          <>
            <Zoom className="scene" src={mine.scene} alt="Voqea joyi" under={(box, ready) => <Alive id={g.case} box={box} dir={mine.scene.slice(0, mine.scene.lastIndexOf("/"))} lit={mine.sceneDone} onReady={ready} />}>
              {mine.spots.map((s, i) => <button key={s.id} className={`trace ${s.seen ? "seen" : ""}`} style={{ left: `${s.x}%`, top: `${s.y}%` }} aria-label={mine.evidence.find((e) => e.id === s.id)?.title ?? `${i + 1}-iz`} onClick={() => void inspect(s.id)} />)}
            </Zoom>
            <h2>{mine.sceneDone ? "Joy tekshirildi" : "Izlarni qidiring"}</h2>
            <p className="dim">{mine.sceneDone ? "Endi to'rt gumondor bilan gaplashing. Savolni o'zingiz yozasiz, topgan dalilingizni yuziga solishingiz ham mumkin." : `Fonar barmog'ingizga ergashadi. Atrofni yoriting, rasmni suring, yaqinlashtiring va yiltiragan joylarni bosing: ${mine.spots.filter((s) => s.seen).length}/${mine.spots.length} iz topildi.`}</p>
            {mine.sceneDone && !mine.answers && <Button onClick={() => go("people")}>Gumondorlarni so'roq qilish</Button>}
            <h3>Ish tarixi</h3>
            {mine.intro.text.map((t) => <p key={t} className="dim">{t}</p>)}
            <p>{mine.intro.facts.join(". ")}.</p>
          </>
        )}
        {tab === "people" && !suspect && (
          <>
            {!mine.sceneDone && <p className="dim">Savol berish uchun avval voqea joyidagi uchta izni toping.</p>}
            <div className="faces-list">
              {mine.suspects.map((s) => (
                <button key={s.id} onClick={() => (haptic.tap(), setWho(s.id))}>
                  <img src={s.image} alt="" />
                  <span><b>{s.name}</b><small>{s.role}</small><small className={s.talk.length ? "part" : ""}>{s.talk.length ? `${s.talk.length} ta savol berdingiz` : "Hali so'ralmagan"}</small></span>
                </button>
              ))}
            </div>
          </>
        )}
        {tab === "people" && suspect && <Interview mine={mine} person={suspect} act={act} clock={<Clock deadline={g.deadline} />} leads={leads(suspect.id)} onBack={() => (haptic.tap(), setWho(null))} />}
        {tab === "clues" && <Clues mine={mine} act={act} leads={leads()} onOpen={(id) => void inspect(id)} />}
        {tab === "verdict" && <Verdict g={g} mine={mine} act={act} draft={draft} setDraft={setDraft} leads={leads()} />}
      </div>
      {!talking && <nav className="case-tabs">
        {TABS.map(([id, name]) => <button key={id} className={tab === id ? "on" : ""} aria-current={tab === id ? "page" : undefined} onClick={() => go(id)}>{name}{id === "clues" && mine.leads.length > 0 && <i>{mine.leads.length}</i>}</button>)}
      </nav>}
      {shown && (
        <Sheet label={shown.title} onClose={() => setOpen(null)}>
          <Zoom className="exhibit" src={shown.image} alt={shown.title} />
          <section>
            <h2>{shown.title}</h2>
            <p>{shown.text}</p>
            {shown.note && <><p className="dim">Yonida yozuv bor:</p><p className="paper-note">{shown.note}</p></>}
            <Button onClick={() => setOpen(null)}>Yopish</Button>
          </section>
        </Sheet>
      )}
      {help && (
        <Sheet label="Yordam" onClose={() => setHelp(false)}>
          <section>
            <h2>Yordam</h2>
            {mine.hints.map((h, i) => <p className="says" key={h}>{i + 1}. {h}</p>)}
            {mine.nextHint ? <p className="dim">{mine.hints.length + 1}-maslahat natijangizdan {mine.nextHint} ball oladi.</p> : <p className="dim">Boshqa maslahat yo'q.</p>}
            {mine.nextHint && <Button onClick={() => attempt(act({ type: "hint", n: mine.hints.length }))}>Maslahat olish (−{mine.nextHint} ball)</Button>}
            <Button kind="line" onClick={() => setHelp(false)}>Yopish</Button>
          </section>
        </Sheet>
      )}
    </main>
  );
}

/** A button that waits for the server and cannot be pressed twice meanwhile. */
function Lead({ text, onOpen }: { text: string; onOpen: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  return <button className="lead" disabled={busy} onClick={() => (setBusy(true), void onOpen().finally(() => setBusy(false)))}><span>{text}</span><small>Yangi dalil</small></button>;
}

function Clues({ mine, act, leads, onOpen }: { mine: MyCase; act: Act; leads: ReactNode[]; onOpen: (id: string) => void }) {
  const [binding, setBinding] = useState(false);
  const [pair, setPair] = useState<string[]>([]);
  const [answered, setAnswered] = useState(false); // the server's word on this very pair
  const pick = (id: string) => {
    haptic.tap();
    setAnswered(false);
    setPair((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id].slice(-2)));
  };
  const check = async () => void ((await attempt(act({ type: "link", a: pair[0], b: pair[1] }))) && setAnswered(true));
  const same = answered && !!mine.tried && pair.includes(mine.tried.a) && pair.includes(mine.tried.b);
  if (!mine.evidence.length && !leads.length) return <><h2>Dalil yo'q</h2><p className="dim">Voqea joyidagi izlarni bosing, topganlaringiz shu yerda saqlanadi.</p></>;
  return (
    <>
      {leads}
      <h2>{binding ? "Ikkitasini tanlang" : "Topilgan dalillar"}</h2>
      <div className="clues">
        {mine.evidence.map((e) => (
          <button key={e.id} className={binding && pair.includes(e.id) ? "picked" : ""} aria-pressed={binding ? pair.includes(e.id) : undefined} onClick={() => (binding ? pick(e.id) : onOpen(e.id))}>
            <img src={e.image} alt="" />
            <span>{e.title}<small>Topildi: {clock(e.at)}, tekshirilgan</small></span>
          </button>
        ))}
      </div>
      {mine.words.length > 0 && (
        <>
          <h3>Bayonotlar</h3>
          <div className="words">{mine.words.map((w) => <button key={w.id} disabled={!binding} className={binding && pair.includes(w.id) ? "picked" : ""} aria-pressed={binding ? pair.includes(w.id) : undefined} onClick={() => pick(w.id)}><b>{w.name}</b>{w.text}</button>)}</div>
        </>
      )}
      {mine.links.length > 0 && <><h3>Isbotlangan bog'lanishlar</h3><ul className="proved">{mine.links.map((l) => <li key={l.id}>{l.text}</li>)}</ul></>}
      {!mine.answers && !binding && <Button kind="line" disabled={mine.evidence.length + mine.words.length < 2} onClick={() => setBinding(true)}>Dalillarni bog'lash</Button>}
      {!mine.answers && binding && (
        <div className="bind">
          {!same && <p className="dim">Bir-birini isbotlaydigan yoki inkor qiladigan ikkitasini tanlang. Xato juftlik {mine.missCost} ball oladi.</p>}
          {same && <p role="status">{mine.tried!.text ?? "Bu ikkisi hech narsani isbotlamaydi."}</p>}
          <div className="pair">
            <Button kind="line" onClick={() => (setBinding(false), setPair([]))}>Tugatish</Button>
            <Button disabled={pair.length !== 2 || same} onClick={check}>Bog'lanishni tekshirish</Button>
          </div>
        </div>
      )}
    </>
  );
}

function Verdict({ g, mine, act, draft, setDraft, leads }: { g: DetectiveView; mine: MyCase; act: Act; draft: Record<string, string>; setDraft: (d: Record<string, string>) => void; leads: ReactNode[] }) {
  const [sure, setSure] = useState(false);
  if (!mine.verdict) {
    const rows: [string, number, number][] = [
      ["Voqea joyidagi izlar", mine.spots.filter((s) => s.seen).length, g.totals.scene],
      ["So'roq qilingan gumondorlar", mine.suspects.filter((s) => s.talk.length).length, g.totals.suspects],
    ];
    return (
      <>
        <h2>Xulosaga hali erta</h2>
        <p className="dim">Joyni tekshirib, to'rttala gumondor bilan gaplashsangiz, xulosa ochiladi.</p>
        <ul className="todo">{rows.map(([t, n, all]) => <li key={t}><span>{t}</span><b className={n === all ? "full" : ""}>{n}/{all}</b></li>)}</ul>
        {leads}
      </>
    );
  }
  const ready = mine.verdict.every((q) => draft[q.id]) && !!draft.proof;
  return (
    <>
      <h2>{mine.answers ? "Boshqalar kutilmoqda" : "Yakuniy xulosa"}</h2>
      <p className="dim">{mine.answers ? "Javoblaringiz qulflandi. Hamma topshirganda yoki vaqt tugaganda natija chiqadi." : "Faqat bir marta topshirasiz. Ishonchingiz komil bo'lmasa, tergovni davom ettiring."}</p>
      {mine.answers && <Others g={g} />}
      {mine.verdict.map((q) => (
        <fieldset className="verdict" key={q.id} role="radiogroup">
          <legend>{q.text}</legend>
          {q.options.map((o) => <button key={o.id} role="radio" aria-checked={draft[q.id] === o.id} disabled={!!mine.answers} className={draft[q.id] === o.id ? "on" : ""} onClick={() => (haptic.tap(), setSure(false), setDraft({ ...draft, [q.id]: o.id }))}>{o.text}</button>)}
        </fieldset>
      ))}
      <fieldset className="verdict proof" role="radiogroup">
        <legend>{mine.proofText}</legend>
        <div className="clues">
          {mine.evidence.map((e) => <button key={e.id} role="radio" aria-checked={draft.proof === e.id} disabled={!!mine.answers} className={draft.proof === e.id ? "picked" : ""} onClick={() => (haptic.tap(), setSure(false), setDraft({ ...draft, proof: e.id }))}><img src={e.image} alt="" /><span>{e.title}</span></button>)}
        </div>
      </fieldset>
      {!mine.answers && !sure && <Button disabled={!ready} onClick={() => setSure(true)}>{ready ? "Xulosani topshirish" : "Hamma savolga javob bering"}</Button>}
      {!mine.answers && sure && (
        <>
          <p>Topshirsangiz, javoblarni o'zgartirib bo'lmaydi.</p>
          <div className="pair"><Button kind="line" onClick={() => setSure(false)}>Yana o'ylayman</Button><Button onClick={() => attempt(act({ type: "answer", answers: draft, proof: draft.proof }))}>Topshiraman</Button></div>
        </>
      )}
    </>
  );
}

// ---- the end ----
const SEEN = "zarda-film";
const seenFilm = () => {
  try {
    return localStorage.getItem(SEEN);
  } catch {
    return null; // storage may be closed to us
  }
};
export function CaseResult({ room, act, exit }: TableProps) {
  const g = room.game as DetectiveView;
  const r = g.result!;
  useTint(GREEN);
  const round = `${room.id}:${g.deadline}`;
  const [film, setFilm] = useState(() => seenFilm() !== round); // the true story comes first, the places after it
  const places = useCallback(() => {
    try {
      localStorage.setItem(SEEN, round);
    } catch {
      // then it is only shown again next time
    }
    setFilm(false);
  }, [round]);
  const mine = r.ranking.find((x) => x.id === me());
  const first = r.ranking.filter((x) => room.winners?.includes(x.id));
  const won = first.some((x) => x.id === me());
  const others = room.seats.filter((s) => s.id !== room.host);
  const allReady = others.every((s) => room.ready?.includes(s.id));
  const seated = room.seats.some((s) => s.id === me());
  const again = room.host === me() ? (
    <Button disabled={room.seats.length < room.min || !allReady} onClick={() => attempt(act({ type: "start" }))}>{room.seats.length < room.min ? "O'yinchi kutilmoqda" : allReady ? "Yana o'ynash" : "Hamma tayyor bo'lsin"}</Button>
  ) : seated ? <ReadyButton room={room} act={act} /> : null;

  if (film) return <CaseFilm truth={r.truth} onDone={places} />;
  return (
    <section className="finale case-end" key="places">
      <div className="finale-body">
        <h2>{!first.length ? "Ish ochilmadi" : won ? "Ishni siz ochdingiz" : `${first.map((x) => x.name).join(", ")} yutdi`}</h2>
        {!!room.award?.[me()] && <b className="gain">Reytingga +{room.award[me()]} ball</b>}
      </div>
      <ol className="places">
        {r.ranking.map((x, i) => (
          <li key={x.id}>
            <span className="who"><Plate id={x.id} name={x.name} size={36} /><b>{i + 1}. {x.id === me() ? "Siz" : x.name}</b><strong>{x.total}/100</strong></span>
            <small>{x.submitted ? `${x.right.length}/${r.verdict.length} to'g'ri javob` : "Xulosa topshirmadi"}, vaqt {clock(x.ms)}. Bog'lanish {x.proved} ta, xato juftlik {x.misses} ta (+{x.links}), yordam {x.hints} ta{x.cost ? ` (−${x.cost})` : ""}</small>
          </li>
        ))}
      </ol>
      <button className="replay" onClick={() => (haptic.tap(), setFilm(true))}>Voqeani qayta ko'rish</button>
      <ul className="keys">
        {r.verdict.map((q) => {
          const ok = !!mine?.right.includes(q.id);
          return <li key={q.id}><small>{q.text}</small>{q.right} {mine && <b className={ok ? "yes" : "no"}>{ok ? `+${q.points}` : "0"}</b>}</li>;
        })}
        <li><small>{r.proof.text}</small>{r.proof.right} {mine && <b className={mine.proof ? "yes" : "no"}>{mine.proof ? `+${r.proof.points}` : "0"}</b>}</li>
      </ul>
      <footer className="pair"><Button kind="line" onClick={exit}>Chiqish</Button>{again}</footer>
    </section>
  );
}
