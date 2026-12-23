/** Close-ups of the control room: ORION's terminal, the receiver, the telegraph key and the way out. */
import { useEffect, useRef, useState } from "react";
import { BAND, HINT_COST, SPOTS } from "@/modules/arcade/escape/covers";
import { me } from "../api";
import { Button, attempt, pixelRatio } from "../ui";
import { haptic } from "../tg";
import { Caption } from "./Archive";
import { Shot, angleAt, at, nearer, pic, useDrag, useStation } from "./kit";
import { RECT } from "./rects";
import { Receiver, sound } from "./sound";

/** Letters appear one by one, only for a line that has just come. */
function Typed({ text, fresh }: { text: string; fresh: boolean }) {
  const [n, setN] = useState(fresh ? 0 : text.length);
  const end = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (fresh) end.current?.closest(".lines")?.scrollTo(0, 1e6); // the line grows, the newest words stay in sight
    if (n >= text.length) return;
    const t = setTimeout(() => setN(n + 2), 24);
    return () => clearTimeout(t);
  }, [n, text, fresh]);
  return <><span className="sr">{text}</span><span aria-hidden ref={end}>{text.slice(0, n)}{n < text.length && <u>▌</u>}</span></>;
}

const QUICK = ["Siz kimsiz?", "Bu yerda nima bo'lgan?", "Bizga yordam bering"];
export function Terminal({ ask }: { ask: (text: string) => Promise<void> }) {
  const { g, watching } = useStation();
  const [text, setText] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const born = useRef(g.chat.at(-1)?.n ?? 0);
  const last = g.chat.at(-1)?.n;
  useEffect(() => {
    list.current?.scrollTo({ top: 1e6, behavior: "smooth" });
  }, [last, sent]);
  const waiting = sent !== null || (g.thinking > 0 && g.chat.at(-1)?.by !== "orion");
  const go = async (t: string) => {
    const q = t.trim();
    if (q.length < 2 || waiting) return;
    setText("");
    setSent(q);
    haptic.tap();
    if (!(await attempt(ask(q)))) setText(q);
    setSent(null);
  };
  const name = (id: string) => (id === me() ? "Siz" : (g.seats.find((s) => s.id === id)?.name ?? "?"));
  const left = g.hints.total - g.hints.used;
  return (
    <div className="terminal">
      <header><i /> <b>ORION</b><span>{waiting ? "yozyapti" : "aloqada"}</span></header>
      <div className="lines" ref={list} aria-live="polite">
        {g.chat.map((l) => (
          <p key={l.n} className={l.by === "orion" ? "orion" : "you"}>
            <small>{l.by === "orion" ? "ORION" : name(l.by)}{l.hint ? `, ishora −${HINT_COST[l.hint - 1]} ball` : ""}</small>
            {l.by === "orion" ? <Typed text={l.text} fresh={l.n > born.current} /> : l.text}
            {l.spot && l.by === "orion" && <em>{SPOTS[l.spot].name}</em>}
          </p>
        ))}
        {sent && g.chat.at(-1)?.text !== sent && <p className="you"><small>Siz</small>{sent}</p>}
        {waiting && <p className="orion dots" aria-label="ORION yozyapti"><b /><b /><b /></p>}
      </div>
      {!watching && (
        <>
          <div className="quick">{QUICK.map((q) => <button key={q} disabled={waiting} onClick={() => void go(q)}>{q}</button>)}</div>
          <form onSubmit={(e) => (e.preventDefault(), void go(text))}>
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={300} placeholder="ORIONga yozing" aria-label="ORIONga xabar" enterKeyHint="send" autoComplete="off" />
            <button disabled={waiting || text.trim().length < 2} aria-label="Yuborish">↵</button>
          </form>
          <small className="fine">{left ? `Yordam so'rasangiz, ishora beradi: −${HINT_COST[g.hints.used]} ball` : "Bu bosqichning ishoralari tugadi, suhbat bepul"}</small>
        </>
      )}
    </div>
  );
}

// ---- the signal as time ----
const UNIT = { short: 190, long: 560, gap: 240, rest: 1500 };
/** Is the tone on at this moment of the endless loop? */
function beat(signal: number[], t: number): boolean {
  const total = signal.reduce((s, x) => s + (x ? UNIT.long : UNIT.short) + UNIT.gap, UNIT.rest);
  let at = t % total;
  for (const x of signal) {
    const len = x ? UNIT.long : UNIT.short;
    if (at < len) return true;
    at -= len + UNIT.gap;
    if (at < 0) return false;
  }
  return false;
}

/** Green trace of what the receiver hears. */
function Scope({ level }: { level: (t: number) => { signal: number; noise: number } }) {
  const el = useRef<HTMLCanvasElement>(null);
  const ask = useRef(level);
  ask.current = level;
  useEffect(() => {
    const c = el.current!.getContext("2d")!;
    const trace: { signal: number; noise: number }[] = [];
    let id = requestAnimationFrame(function loop(t) {
      id = requestAnimationFrame(loop);
      const r = pixelRatio();
      const w = Math.round(el.current!.clientWidth * r);
      const h = Math.round(el.current!.clientHeight * r);
      if (!w) return;
      if (el.current!.width !== w) { el.current!.width = w; el.current!.height = h; }
      trace.push(ask.current(t));
      const n = Math.floor(w / (1.6 * r));
      while (trace.length > n) trace.shift();
      c.clearRect(0, 0, w, h);
      c.strokeStyle = "rgba(120,230,170,.13)";
      c.lineWidth = r;
      c.beginPath();
      for (let i = 1; i < 8; i++) { c.moveTo((w * i) / 8, 0); c.lineTo((w * i) / 8, h); }
      c.moveTo(0, h / 2);
      c.lineTo(w, h / 2);
      c.stroke();
      c.strokeStyle = "#8df0b8";
      c.lineWidth = 1.7 * r;
      c.shadowColor = "rgba(110,255,170,.8)";
      c.shadowBlur = 7 * r;
      c.beginPath();
      trace.forEach((q, i) => {
        const wob = Math.sin(i * 1.9) * q.signal * 0.36 + (Math.sin(i * 12.9898 + t * 0.013) * 0.5 + Math.sin(i * 4.1 - t * 0.021) * 0.5) * q.noise * 0.3;
        c.lineTo(i * 1.6 * r, h / 2 + wob * h);
      });
      c.stroke();
      c.shadowBlur = 0;
    });
    return () => cancelAnimationFrame(id);
  }, []);
  return <canvas ref={el} className="scope" aria-hidden />;
}

export function Radio() {
  const { g, act, open } = useStation();
  const tuned = g.signal !== null;
  const target = g.freq ?? 0;
  const [f, setF] = useState(tuned ? target : 97.4);
  const cur = useRef(f);
  const signal = useRef(g.signal);
  signal.current = g.signal;
  const strength = (x: number) => Math.exp(-(((x - target) / 0.62) ** 2));
  useEffect(() => {
    if (tuned) { setF(target); cur.current = target; }
  }, [tuned, target]);
  const rx = useRef<Receiver | null>(null);
  // the carrier can be heard near the frequency already; its rhythm belongs to the server until the dial is right
  useEffect(() => {
    const r = (rx.current = new Receiver());
    const t = setInterval(() => r.set(strength(cur.current), signal.current ? beat(signal.current, performance.now()) : strength(cur.current) > 0.25), 30);
    return () => {
      clearInterval(t);
      r.stop();
    };
  }, [target]);
  useEffect(() => {
    if (tuned || Math.abs(f - target) > 0.13) return;
    const t = setTimeout(() => void act({ type: "tune", f: cur.current }).then(() => (sound.found(), haptic.end("success")), () => undefined), 450);
    return () => clearTimeout(t);
  }, [f, tuned, target, act]);
  const k = RECT["c-radio"].knob;
  const [cx, cy] = [(k[0] + k[2]) / 2, (k[1] + k[3]) / 2];
  const from = useRef({ a: 0, tooth: 0 });
  const turnTo = (x: number) => {
    const next = Math.min(BAND.to, Math.max(BAND.from, x));
    cur.current = next;
    setF(next);
    const tooth = Math.round(next * 5);
    if (tooth !== from.current.tooth) { from.current.tooth = tooth; sound.tick(); }
  };
  const drag = useDrag({
    start: (p) => !tuned && ((from.current.a = angleAt(p, cx, cy)), true),
    move: (p) => {
      const a = angleAt(p, cx, cy);
      turnTo(cur.current + (nearer(a - from.current.a) / 360) * 4);
      from.current.a = a;
    },
  });
  const s = strength(f);
  const x = (v: number) => 6 + ((v - BAND.from) / (BAND.to - BAND.from)) * 88;
  return (
    <>
      <Shot src="c-radio">
        <svg className="dial-scale" style={at(RECT["c-radio"].scale)} viewBox="0 0 100 20.3" preserveAspectRatio="none" aria-hidden>
          {Array.from({ length: (BAND.to - BAND.from) * 2 + 1 }, (_, i) => BAND.from + i / 2).map((v) => <path key={v} d={`M${x(v)} 14.5v${v % 1 ? -2.4 : v % 4 ? -4 : -5.4}`} />)}
          {[88, 92, 96, 100, 104].map((v) => <text key={v} x={x(v)} y="7">{v}</text>)}
          <text x="96.5" y="18.600" className="unit">MHz</text>
          <path className="needle" d={`M${x(f)} 1.500V19`} />
        </svg>
        <svg className="dial-meter" style={at(RECT["c-radio"].meter)} viewBox="0 0 100 67" aria-hidden>
          <path d="M14 48A44 44 0 0 1 86 48" /><path className="hot-end" d="M69 27A44 44 0 0 1 86 48" />
          <text x="20" y="62">SIGNAL</text>
          <path className="needle" d="M50 62V18" style={{ rotate: `${-46 + 92 * s}deg`, transformOrigin: "50px 62px" }} />
        </svg>
        <div className="dial-knob" role="slider" tabIndex={0} aria-label="Radio chastotasi" aria-valuemin={BAND.from} aria-valuemax={BAND.to} aria-valuenow={Math.round(f * 10) / 10} style={{ left: `${cx * 100}%`, top: `${cy * 100}%`, width: `${(k[2] - k[0]) * 103}%`, rotate: `${((f - 88) / 4) * 360}deg` }} onKeyDown={(e) => !tuned && (e.key === "ArrowRight" ? turnTo(f + 0.05) : e.key === "ArrowLeft" ? turnTo(f - 0.05) : undefined)} {...drag}>
          <img src={pic("s-knob")} alt="" draggable={false} />
        </div>
      </Shot>
      <Scope level={(t) => ({ signal: signal.current ? (beat(signal.current, t) ? 1 : 0) : strength(cur.current), noise: 1 - 0.85 * strength(cur.current) })} />
      <Caption text={tuned ? "Signal toza: besh impuls takrorlanyapti" : s > 0.5 ? "Yaqin. Sekinroq burang" : `${f.toFixed(1)} MHz, faqat shovqin`}>{tuned && <Button onClick={() => open("telegraph")}>Telegraf kaliti</Button>}</Caption>
    </>
  );
}

export function Telegraph() {
  const { g, act } = useStation();
  const done = g.flags.includes("signal");
  const signal = g.signal;
  const [down, setDown] = useState(false);
  const [press, setPress] = useState<number[]>([]);
  const [bad, setBad] = useState(false);
  const [playing, setPlaying] = useState(false);
  const log = useRef({ press: [] as number[], gaps: [] as number[], at: 0, up: 0 });
  const rx = useRef<Receiver | null>(null);
  const downRef = useRef(false);
  const play = useRef(0);
  const reset = useRef(0);
  useEffect(() => {
    const r = (rx.current = new Receiver());
    const t = setInterval(() => {
      const p = play.current ? performance.now() - play.current : 0;
      if (downRef.current || play.current) r.set(1, downRef.current || (!!signal && p < 3600 && beat(signal, p)));
      if (play.current && p > 3600) { play.current = 0; setPlaying(false); r.stop(); }
    }, 16);
    return () => {
      clearInterval(t);
      clearTimeout(reset.current);
      r.stop();
    };
  }, [signal]);
  const clear = () => {
    log.current = { press: [], gaps: [], at: 0, up: 0 };
    setPress([]);
  };
  const start = () => {
    if (done || downRef.current) return;
    clearTimeout(reset.current);
    play.current = 0;
    setPlaying(false);
    setBad(false);
    const now = performance.now();
    const l = log.current;
    if (l.press.length) l.gaps.push(now - l.up);
    else setPress([]);
    l.at = now;
    downRef.current = true;
    setDown(true);
    rx.current?.set(1, true);
    haptic.tap();
  };
  const stop = () => {
    if (!downRef.current) return;
    downRef.current = false;
    setDown(false);
    rx.current?.set(1, false);
    const now = performance.now();
    const l = log.current;
    l.press.push(now - l.at);
    l.up = now;
    setPress([...l.press]);
    if (l.press.length < 5) return void (reset.current = window.setTimeout(clear, 1900));
    const { press: p, gaps } = l;
    log.current = { press: [], gaps: [], at: 0, up: 0 };
    void act({ type: "morse", press: p, gaps }).then(
      () => (sound.found(), haptic.end("success")),
      () => (sound.wrong(), haptic.end("error"), setBad(true), (reset.current = window.setTimeout(() => (setPress([]), setBad(false)), 1500))),
    );
  };
  const up = useRef(stop);
  up.current = stop;
  useEffect(() => {
    const f = () => up.current();
    addEventListener("pointerup", f);
    addEventListener("pointercancel", f);
    addEventListener("blur", f);
    return () => {
      removeEventListener("pointerup", f);
      removeEventListener("pointercancel", f);
      removeEventListener("blur", f);
    };
  }, []);
  const bars = done ? [1, 5, 1, 1, 5].map((x) => x * 110) : press;
  return (
    <>
      <div className={`morse-tape ${bad ? "wrong" : ""} ${done ? "good" : ""}`} aria-hidden>
        {Array.from({ length: 5 }, (_, i) => <i key={i} className={bars[i] ? "on" : ""} style={{ flexGrow: bars[i] ? Math.min(6, 1 + bars[i] / 130) : 1 }} />)}
      </div>
      <button className="morse" aria-label="Telegraf kaliti, bosib turing" onPointerDown={(e) => (e.preventDefault(), start())} onKeyDown={(e) => (e.key === " " || e.key === "Enter") && (e.preventDefault(), !e.repeat && start())} onKeyUp={(e) => (e.key === " " || e.key === "Enter") && stop()} onContextMenu={(e) => e.preventDefault()}>
        <Shot src="c-morse"><img className="shot-next" style={{ opacity: down ? 1 : 0 }} src={pic("c-morse-down")} alt="" draggable={false} /></Shot>
      </button>
      <Caption text={done ? "Texnik signal qabul qilindi" : !signal ? "Kalit ishlaydi, lekin nima yuborishni hali bilmaysiz" : bad ? "Mos kelmadi. Yana tinglab ko'ring" : "Qisqa bosish yoki uzoqroq ushlab turish. Besh impuls"}>
        {signal && !done && <Button kind="line" disabled={playing} onClick={() => ((play.current = performance.now()), setPlaying(true))}>{playing ? "Eshittirilyapti" : "Signalni tinglash"}</Button>}
      </Caption>
    </>
  );
}

export function Exit() {
  const { g, tryAct, act, held, hold } = useStation();
  const r = RECT["c-exit"];
  const lamp = (i: number) => r.lamps[0] + ((r.lamps[2] - r.lamps[0]) * i) / 2;
  const keyIn = g.flags.includes("key_in");
  const spun = g.flags.includes("wheel");
  const opened = g.flags.includes("lever");
  const [deg, setDeg] = useState(0);
  const [pull, setPull] = useState(0);
  const [stuck, setStuck] = useState(false);
  const from = useRef({ a: 0, deg: 0 });
  const [cx, cy] = [(r.wheel[0] + r.wheel[2]) / 2, (r.wheel[1] + r.wheel[3]) / 2];
  const jam = () => {
    setStuck(true);
    sound.wrong();
    haptic.end("warning");
    setTimeout(() => setStuck(false), 350);
  };
  const wheel = useDrag({
    start: (p) => {
      if (spun) return false;
      if (!keyIn) return void jam(), void tryAct({ type: "wheel", deg: 180 }), false;
      from.current = { a: angleAt(p, cx, cy), deg: 0 };
    },
    move: (p) => {
      const a = angleAt(p, cx, cy);
      const f = from.current;
      const before = Math.round(f.deg / 12);
      f.deg = Math.min(184, Math.max(0, f.deg + nearer(a - f.a)));
      f.a = a;
      if (Math.round(f.deg / 12) !== before) sound.tick();
      setDeg(f.deg);
    },
    end: () => {
      if (from.current.deg < 170) return setDeg(0);
      sound.lock();
      void act({ type: "wheel", deg: from.current.deg }).catch(() => setDeg(0));
    },
  });
  const [, sy0, , sy1] = r.slot;
  const lever = useDrag({
    start: () => {
      if (opened) return false;
      if (!spun) return void jam(), void tryAct({ type: "lever", v: 1 }), false;
    },
    move: (p) => setPull(Math.min(1, Math.max(0, p.dy / (sy1 - sy0)))),
    end: (p) => {
      const v = p.dy / (sy1 - sy0);
      if (v < 0.85) return setPull(0);
      sound.door();
      haptic.end("success");
      void act({ type: "lever", v: 1 }).catch(() => setPull(0));
    },
  });
  const insert = () => {
    if (keyIn) return;
    if (!held) return void (jam(), g.items.includes("key") && hold("key"));
    void tryAct({ type: "use", item: held, on: "exit" }).then((ok) => (ok ? (sound.lock(), hold(null)) : jam()));
  };
  const lamps: [string, boolean][] = [["TOK", g.flags.includes("power")], ["GUMBAZ", g.flags.includes("freq")], ["SIGNAL", g.flags.includes("signal")]];
  const lampW = r.lampr[2] - r.lampr[0];
  return (
    <>
      <Shot src="c-exit" className={stuck ? "stuck" : ""}>
        {lamps.map(([name, on], i) => <span key={name} className={`exit-lamp ${on ? "on" : ""}`} style={{ left: `${lamp(i) * 100}%`, top: `${r.lamps[1] * 100}%`, width: `${lampW * 100}%` }}><i /><b>{name}</b></span>)}
        <button className="hot lockhole" data-drop="exit" style={{ left: `${(r.key[0] - 0.075) * 100}%`, top: `${(r.key[1] - 0.07) * 100}%`, width: "15%", height: "14%" }} onClick={insert} aria-label="Chiqish qulfi" />
        {keyIn && <span className="key-in" style={{ left: `${r.key[0] * 100}%`, top: `${r.key[1] * 100}%` }}><img src={pic("s-key")} alt="" /></span>}
        <div className="exit-wheel" style={{ left: `${cx * 100}%`, top: `${cy * 100}%`, width: `${(r.wheel[2] - r.wheel[0]) * 105.6}%`, rotate: `${spun ? 180 : deg}deg` }} {...wheel}><img src={pic("s-wheel")} alt="G'ildirak" draggable={false} /></div>
        <div className={`exit-lever ${pull ? "" : "glide"}`} style={{ left: `${r.slot[0] * 100}%`, top: `${(sy0 + (sy1 - sy0) * (0.08 + 0.84 * (opened ? 1 : pull))) * 100}%`, width: `${(r.wheel[2] - r.wheel[0]) * 48}%` }} {...lever}><img src={pic("s-lever")} alt="Richag" draggable={false} /></div>
      </Shot>
      <Caption text={!g.flags.includes("signal") ? "Uchinchi chiroq o'chiq, qulf bloklangan" : !keyIn ? "Uchala chiroq yashil. Qulf kalit kutyapti" : !spun ? "Kalit joyida. G'ildirakni soat yo'nalishida yarim aylantiring" : "Richagni pastga torting"} />
    </>
  );
}
