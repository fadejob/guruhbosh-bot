/** Close-ups of the workshop: the iron cabinet and the distribution board. */
import { useEffect, useRef, useState } from "react";
import { DEVICES, DEVICE_NAMES, GRID, type DeviceId } from "@/modules/arcade/escape/covers";
import { Button } from "../ui";
import { haptic } from "../tg";
import { Caption } from "./Archive";
import { Shot, at, pic, useBusy, useDrag, useStation } from "./kit";
import { RECT } from "./rects";
import { sound } from "./sound";

export function Cabinet() {
  const { g, tryAct, held, hold } = useStation();
  const open = g.flags.includes("cabinet");
  const taken = g.taken.includes("cables");
  const [x0, y0, x1, y1] = RECT["c-cabinet"].lock;
  const unlock = () => {
    if (!held) return void (sound.wrong(), haptic.end("warning"));
    void tryAct({ type: "use", item: held, on: "cabinet" }).then((ok) => ok && (sound.lock(), sound.drawer(), hold(null)));
  };
  return (
    <>
      <Shot src={open ? "c-cabinet-open" : "c-cabinet"} under={open ? undefined : "c-cabinet-open"}>
        {!open && <button className="hot lockhole" data-drop="cabinet" style={at([x0 - 0.06, y0 - 0.06, x1 + 0.06, y1 + 0.06])} onClick={unlock} aria-label="Shkaf qulfi" />}
        {open && !taken && (
          <button className="find shelf" aria-label="Kabellarni olish" style={{ left: "18%", top: "20%", width: "64%", height: "50%" }} onClick={() => (haptic.tap(), void tryAct({ type: "take", id: "cables" }).then((ok) => ok && sound.take()))}>
            {[[5, 0, "s"], [38, 0, "s"], [71, 0, "s"], [18, 70, "t"], [58, 70, "t"]].map(([x, y, k], i) => <img key={i} src={pic(`s-cable-${k}`)} alt="" style={{ left: `${x}%`, top: `${y}%` }} draggable={false} />)}
          </button>
        )}
      </Shot>
      <Caption text={!open ? (held === "key" ? "Kalitni qulfga soling" : "Og'ir temir shkaf. Qulfi jezdan") : taken ? "Shkafda endi faqat eski asboblar qoldi" : "Beshta kabel bo'lagi: uchtasi to'g'ri, ikkitasi uch tomonli"} />
    </>
  );
}

const [GX0, GY0, GX1, GY1] = RECT["c-panel"].grid;
const CW = (GX1 - GX0) / GRID;
const CH = (GY1 - GY0) / GRID;
const middle = (x: number, y: number) => ({ x: GX0 + (x + 0.5) * CW, y: GY0 + (y + 0.5) * CH });
const tray = (i: number) => ({ x: 0.1 + i * 0.145, y: 0.885 });
const FROM = DEVICES.generator;
const steps = (x: number, y: number) => Math.abs(x - FROM[0]) + Math.abs(y - FROM[1]);

export function Panel() {
  const { g, act, tryAct, open } = useStation();
  const on = g.flags.includes("power");
  const have = g.items.includes("cables");
  const [thrown, setThrown] = useState(false);
  const wasOn = useRef(on);
  const [live, setLive] = useState(false); // the current is running right now, not when one comes back later
  useEffect(() => {
    if (on && !wasOn.current) {
      setLive(true);
      sound.power();
      haptic.end("success");
    }
    wasOn.current = on;
  }, [on]);
  const n = g.short?.n;
  const seen = useRef(n);
  useEffect(() => {
    if (n && n !== seen.current) { sound.spark(); haptic.end("error"); }
    seen.current = n;
  }, [n]);
  const pull = () => {
    if (on) return;
    sound.notch();
    if (!have) return void tryAct({ type: "power" });
    setThrown(true);
    void act({ type: "power" }).catch(() => undefined).then(() => setTimeout(() => setThrown(false), 700));
  };
  return (
    <>
      <Shot src="c-panel" className={g.short ? "shorted" : ""}>
        {g.cables.map((c, i) => have && <CableView key={c.id} i={i} on={on} live={live} />)}
        {(Object.entries(DEVICES) as [DeviceId, readonly [number, number]][]).map(([id, [x, y]]) => {
          const m = middle(x, y);
          const state = on || id === "generator" ? "ok" : g.short?.dead.includes(id) ? "dead" : "";
          return <span key={id} className={`device ${state}`} style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%`, width: `${CW * 100}%`, transitionDelay: live ? `${steps(x, y) * 260}ms` : "0s" }}><i /><b className={y === GRID - 1 ? "under" : ""}>{DEVICE_NAMES[id]}</b></span>;
        })}
        {!on && g.short?.bad.map(([x, y]) => {
          const m = middle(x, y);
          return <span key={`${x}${y}`} className="fault" style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%`, width: `${CW * 100}%` }}><i /><i /><i /><i /></span>;
        })}
        <button className="hot switch" style={{ left: "80%", top: "76.5%", width: "18.5%" }} onClick={pull} aria-label="Rubilnikni ko'tarish"><img src={pic(on || thrown ? "s-switch-up" : "s-switch-down")} alt="" draggable={false} /></button>
      </Shot>
      <Caption text={on ? "Tok radio, teleskop va eshikka yetib bordi" : !have ? "Taqsimot qutisi bo'sh, simlari sug'urib olingan" : g.short ? (g.short.bad.length ? "Qisqa tutashuv: qizil katakni tuzating" : `Tok yetmadi: ${g.short.dead.map((d) => DEVICE_NAMES[d].toLowerCase()).join(", ")}`) : "Kabelni katakka suring, burish uchun bosing, keyin rubilnikni ko'taring"}>
        {g.items.includes("blueprint") && !on && <Button kind="line" onClick={() => open("blueprint")}>Chizma</Button>}
      </Caption>
    </>
  );
}

function CableView({ i, on, live }: { i: number; on: boolean; live: boolean }) {
  const { g, act, tryAct } = useStation();
  const c = g.cables[i];
  const [mine, setMine] = useState<{ x: number; y: number; r: number } | null>(null);
  const [lift, setLift] = useState<{ x: number; y: number } | null>(null);
  const busy = useBusy(`cable${i}`);
  const now = mine ?? c;
  const rest = now.x < 0 ? tray(i) : middle(now.x, now.y);
  const from = useRef(rest);
  const spot = lift ?? rest;
  const put = async (x: number, y: number, r: number) => {
    setMine({ x, y, r });
    await tryAct({ type: "cable", id: i, x, y, r });
    setMine(null);
  };
  const drag = useDrag({
    start: () => {
      if (on || busy) return false;
      from.current = rest;
      void act({ type: "hold", id: `cable${i}` }).catch(() => undefined);
    },
    move: (p) => setLift({ x: from.current.x + p.dx, y: from.current.y + p.dy }),
    end: (p, moved) => {
      setLift(null);
      haptic.tap();
      if (!moved) return void (sound.tick(), put(now.x, now.y, now.r + 90));
      const x = Math.floor((from.current.x + p.dx - GX0) / CW);
      const y = Math.floor((from.current.y + p.dy - GY0) / CH);
      sound.notch();
      const inside = x >= 0 && y >= 0 && x < GRID && y < GRID;
      void put(inside ? x : -1, inside ? y : -1, now.r);
    },
  });
  const wait = live && now.x >= 0 ? steps(now.x, now.y) * 260 : 0;
  return (
    <div role="button" tabIndex={on ? -1 : 0} aria-label={`${c.kind === "S" ? "To'g'ri" : "Uch tomonli"} kabel, burish`} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), void put(now.x, now.y, now.r + 90))} className={`cable ${lift ? "lift" : ""} ${on ? "live" : ""} ${busy ? "busy" : ""}`} style={{ left: `${spot.x * 100}%`, top: `${spot.y * 100}%`, width: `${CW * (now.x < 0 && !lift ? 82 : 100)}%`, ["--wait" as string]: `${wait}ms` }} {...drag}>
      <span style={{ rotate: `${now.r}deg` }}>
        <img src={pic(`s-cable-${c.kind.toLowerCase()}`)} alt="" draggable={false} />
        <svg viewBox="0 0 100 100" aria-hidden><path d={c.kind === "S" ? "M0 50H100" : "M0 50H100M50 50V0"} /></svg>
      </span>
    </div>
  );
}
