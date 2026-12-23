/** What really happened, told by itself: every picture stays as long as its words need, then gives way to the next. A tap goes on or back, holding a finger stops it. */
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import type { DetectiveView } from "@/modules/arcade/rules/detective";
import { useBack } from "./ui";

type Truth = NonNullable<DetectiveView["result"]>["truth"];
/** About fifteen letters a second, plus a moment to look at the picture. */
export const holdOf = (text: string) => Math.min(15_000, Math.max(4_200, 2_200 + text.length * 65));

export function CaseFilm({ truth, onDone }: { truth: Truth; onDone: () => void }) {
  useBack(onDone);
  const [slides] = useState(() => [...truth.steps.map((s) => ({ image: s.image, head: s.time, text: s.text })), ...truth.text.map((text) => ({ image: truth.steps.at(-1)!.image, head: truth.title, text }))]);
  const [at, setAt] = useState(0);
  const [held, setHeld] = useState(false);
  const left = useRef(holdOf(slides[0].text)); // what remains of this picture's time
  const down = useRef(0);
  const go = useCallback((to: number) => {
    if (to >= slides.length) return onDone();
    const next = Math.max(0, to);
    left.current = holdOf(slides[next].text);
    setAt(next);
  }, [slides, onDone]);

  useEffect(() => {
    if (held) return;
    const from = Date.now();
    const id = setTimeout(() => go(at + 1), left.current);
    return () => {
      clearTimeout(id);
      left.current = Math.max(0, left.current - (Date.now() - from));
    };
  }, [at, held, go]);
  useEffect(() => {
    const hide = () => setHeld(document.hidden);
    const key = (e: KeyboardEvent) => (e.key === "ArrowRight" ? go(at + 1) : e.key === "ArrowLeft" ? go(at - 1) : e.key === "Escape" && onDone());
    document.addEventListener("visibilitychange", hide);
    addEventListener("keydown", key);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      removeEventListener("keydown", key);
    };
  }, [at, go, onDone]);

  const s = slides[at];
  return (
    <section
      className={`film ${held ? "held" : ""}`}
      aria-label="Aslida nima bo'lgan"
      onPointerDown={() => ((down.current = Date.now()), setHeld(true))}
      onPointerCancel={() => setHeld(false)}
      onPointerLeave={() => setHeld(false)}
      onPointerUp={(e) => {
        setHeld(false);
        if (!held || Date.now() - down.current > 300) return; // it was held to read, not tapped
        const box = e.currentTarget.getBoundingClientRect();
        go(e.clientX - box.left < box.width * 0.3 ? at - 1 : at + 1);
      }}
    >
      <div className="film-pics">
        {slides.map((x, i) => (
          <div key={i} className={i === at ? "on" : i < at ? "gone" : ""}>{Math.abs(i - at) < 2 && <img src={x.image} alt="" draggable={false} style={{ "--hold": `${holdOf(x.text)}ms` } as CSSProperties} />}</div>
        ))}
      </div>
      <header>
        <div aria-hidden="true">{slides.map((x, i) => <i key={i} className={i < at ? "past" : i === at ? "now" : ""} style={{ "--hold": `${holdOf(x.text)}ms` } as CSSProperties} />)}</div>
        <button onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()} onClick={onDone}>O'tkazib yuborish</button>
      </header>
      <div className="film-text" key={at} aria-live="polite"><h2>{s.head}</h2><p>{s.text}</p></div>
    </section>
  );
}
