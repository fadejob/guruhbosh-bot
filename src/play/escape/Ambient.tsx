/** What moves in a room by itself: rain and lightning, dust in the light, sparks, stars. One small canvas over the still picture. */
import { useEffect, useRef } from "react";
import type { RoomId } from "@/modules/arcade/escape/covers";
import { calm } from "./kit";

const WINDOW = [0.75, 0.165, 0.868, 0.585];
export function Ambient({ room, power }: { room: RoomId; power: boolean }) {
  const el = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (calm()) return;
    const c = el.current!.getContext("2d")!;
    const W = 960;
    const H = 540; // light is soft, so a small canvas stretched over the picture is enough
    el.current!.width = W;
    el.current!.height = H;
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    const dust = Array.from({ length: room === "dome" ? 60 : 42 }, () => ({ x: rnd(0, W), y: rnd(0, H), z: rnd(0.3, 1), p: rnd(0, 6) }));
    const rain = Array.from({ length: room === "archive" ? 70 : 0 }, () => ({ x: Math.random(), y: Math.random(), v: rnd(0.9, 1.6) }));
    const stars = Array.from({ length: room === "dome" ? 26 : 0 }, () => ({ x: rnd(0.45, 0.555) * W, y: rnd(0.01, 0.34) * H, p: rnd(0, 6) }));
    let sparks: { x: number; y: number; vx: number; vy: number; life: number }[] = [];
    let next = 1500;
    let flash = 0;
    let bolt = rnd(4000, 9000);
    let last = performance.now();
    let id = requestAnimationFrame(function loop(t) {
      id = requestAnimationFrame(loop);
      const dt = t - last;
      if (dt < 32 || document.hidden) return;
      last = t;
      c.clearRect(0, 0, W, H);
      c.globalCompositeOperation = "lighter";
      if (room === "archive") {
        const [x0, y0, x1, y1] = WINDOW.map((v, i) => v * (i % 2 ? H : W));
        bolt -= dt;
        if (bolt < 0) {
          flash = 1;
          bolt = Math.random() < 0.4 ? 180 : rnd(6000, 15000);
        }
        flash *= 0.86;
        if (flash > 0.02) {
          const g = c.createRadialGradient((x0 + x1) / 2, (y0 + y1) / 2, 10, (x0 + x1) / 2, (y0 + y1) / 2, 620);
          g.addColorStop(0, `rgba(190,215,255,${flash * 0.6})`);
          g.addColorStop(0.2, `rgba(120,160,235,${flash * 0.24})`);
          g.addColorStop(1, "rgba(60,90,160,0)");
          c.fillStyle = g;
          c.fillRect(0, 0, W, H);
        }
        c.save();
        c.beginPath();
        c.rect(x0, y0, x1 - x0, y1 - y0);
        c.clip();
        c.strokeStyle = "rgba(205,225,255,.3)";
        c.lineWidth = 0.8;
        c.beginPath();
        for (const r of rain) {
          r.y += (r.v * dt) / 700;
          if (r.y > 1.1) { r.y = -0.1; r.x = Math.random() * 1.2; }
          const x = x0 + (r.x - r.y * 0.16) * (x1 - x0);
          const y = y0 + r.y * (y1 - y0);
          c.moveTo(x, y);
          c.lineTo(x - 2, y + 15 * r.v);
        }
        c.stroke();
        c.restore();
      }
      for (const s of stars) {
        const a = 0.35 + 0.4 * Math.sin(t / 420 + s.p * 3);
        if (a <= 0) continue;
        c.fillStyle = `rgba(225,235,255,${a})`;
        c.fillRect(s.x, s.y, 1.3, 1.3);
      }
      for (const d of dust) {
        d.x += Math.sin(t / 3000 + d.p) * 0.12 * d.z;
        d.y -= 0.07 * d.z;
        if (d.y < -4) { d.y = H + 4; d.x = rnd(0, W); }
        const a = 0.1 + 0.12 * Math.sin(t / 1300 + d.p * 2);
        c.fillStyle = room === "dome" ? `rgba(170,200,255,${a})` : `rgba(255,214,150,${a})`;
        c.beginPath();
        c.arc(d.x, d.y, 0.5 + d.z * 0.9, 0, 7);
        c.fill();
      }
      if (room === "workshop" && !power) {
        next -= dt;
        if (next < 0) {
          next = rnd(1800, 5200);
          const [x, y] = [0.545 * W, 0.44 * H];
          sparks = Array.from({ length: 16 }, () => ({ x, y, vx: rnd(-2.6, 2.6), vy: rnd(-3.4, 0.6), life: rnd(0.5, 1) }));
        }
        for (const s of sparks) {
          s.vy += 0.2;
          c.strokeStyle = `rgba(255,${190 + s.life * 60},130,${Math.max(0, s.life)})`;
          c.lineWidth = 1.3;
          c.beginPath();
          c.moveTo(s.x, s.y);
          s.x += s.vx;
          s.y += s.vy;
          s.life -= 0.035;
          c.lineTo(s.x, s.y);
          c.stroke();
        }
        sparks = sparks.filter((s) => s.life > 0);
      }
      c.globalCompositeOperation = "source-over";
    });
    return () => cancelAnimationFrame(id);
  }, [room, power]);
  return <canvas ref={el} className="ambient" aria-hidden />;
}
