"use client";
/** Last resort: a broken screen offers a way back instead of a blank page. */
export default function PlayError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="app" style={{ display: "grid", placeContent: "center", gap: 14, padding: 24, textAlign: "center" }}>
      <p>Nimadir buzildi. O'yin saqlangan, davom ettirsangiz bo'ladi.</p>
      <button className="btn" onClick={reset}>Davom etish</button>
    </div>
  );
}
