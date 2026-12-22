/** UNO cards drawn with text and a few shapes, so they stay sharp at any size and need no images. Size comes from --w. */
import type { Card, Color } from "@/modules/arcade/rules/uno";

export const COLOR: Record<Color, string> = { r: "#c8102e", y: "#efa90c", g: "#12824a", b: "#1a5db8" };
export const COLOR_NAME: Record<Color, string> = { r: "Qizil", y: "Sariq", g: "Yashil", b: "Ko'k" };

function Sign({ v }: { v: string }) {
  if (v === "S") return <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M5.700 5.700l12.600 12.600" /></svg>;
  if (v === "R") return <svg viewBox="0 0 24 24"><path d="M7.500 21V5M2.500 10l5-5 5 5M16.500 3v16M11.500 14l5 5 5-5" /></svg>;
  return <>{v === "D" ? "+2" : v}</>;
}

export function CardFace({ card, color }: { card: Card; color?: Color }) {
  if (card === "W" || card === "F")
    return (
      <span className="card wild" style={color ? { outline: `3px solid ${COLOR[color]}` } : undefined}>
        <span className="ring"><i>{card === "F" ? "+4" : ""}</i></span>
      </span>
    );
  const v = card[1];
  return (
    <span className={`card ${card[0]}`}>
      <small><Sign v={v} /></small>
      <b><Sign v={v} /></b>
      <small className="low"><Sign v={v} /></small>
    </span>
  );
}
export const CardBack = () => <span className="card back-side" />;

/** A row of tiny card backs: how many somebody holds. */
export function Tiny({ count, max = 8 }: { count: number; max?: number }) {
  return <span className="tiny" aria-hidden>{Array.from({ length: Math.min(count, max) }, (_, i) => <i key={i} />)}</span>;
}

export function Fan({ cards }: { cards: Card[] }) {
  return <span className="fan" aria-hidden>{cards.map((c) => <CardFace key={c} card={c} />)}</span>;
}
