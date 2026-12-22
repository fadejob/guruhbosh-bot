/** Pictures of the games, shared by the menu, the lobbies and the results. */
import { Fan } from "./Card";

export function Disc({ side, king }: { side: "white" | "black"; king?: boolean }) {
  return <span className={`disc ${side} ${king ? "king" : ""}`} />;
}

/** Light through window blinds with a dark figure in front. */
export function Blinds({ who }: { who: "mafia" | "detective" | "doctor" | "citizen" }) {
  const file = { mafia: "spy", detective: "sherlock-holmes", citizen: "backup" };
  return (
    <span className={`blinds ${who}`} aria-hidden>
      {who === "doctor" ? (
        <svg viewBox="0 0 512 512"><path fill="#17181a" d="M256 24c-64 0-104 48-104 112 0 58 30 108 66 126v14c-96 14-158 62-158 148v88h392v-88c0-86-62-134-158-148v-14c36-18 66-68 66-126 0-64-40-112-104-112z" /><path fill="#86b5ba" d="M236 324h40v34h34v40h-34v34h-40v-34h-34v-40h34z" /></svg>
      ) : (
        <img src={`/play/${file[who]}.svg`} alt="" />
      )}
    </span>
  );
}

/** Two pillars above the evening haze. */
export function Towers() {
  return (
    <svg className="towers" viewBox="0 0 200 130" preserveAspectRatio="xMidYMax slice" aria-hidden>
      <path d="M8 112l44-22 44 22-44 22z" fill="#e3c08a" /><path d="M8 112v34h44v-12z" fill="#b98a50" /><path d="M96 112v34H52v-12z" fill="#8f6535" />
      <path d="M20 112l32-16 32 16-32 16z" fill="none" stroke="#a47c46" strokeWidth="1.500" />
      <path d="M108 92l44-22 44 22-44 22z" fill="#cfd3d8" /><path d="M108 92v54h44v-32z" fill="#98a0a9" /><path d="M196 92v54h-44v-32z" fill="#747d88" />
      <path d="M120 92l32-16 32 16-32 16z" fill="none" stroke="#a3abb4" strokeWidth="1.500" />
      <ellipse cx="152" cy="92" rx="13" ry="6.500" fill="none" stroke="#c8102e" strokeWidth="5" />
      <ellipse cx="54" cy="113" rx="13" ry="5.500" fill="#17181a" opacity=".3" />
      <image href="/play/pawn.svg" x="39" y="72" width="26" height="43" />
    </svg>
  );
}

export function Rackets({ single }: { single?: boolean }) {
  return (
    <span className={`rackets ${single ? "single" : ""}`} aria-hidden>
      {!single && <img className="black" src="/play/racket-black.svg" alt="" />}
      <img className="red" src="/play/racket-red.svg" alt="" />
      <i className="ball" />
    </span>
  );
}

export function Art({ id }: { id: string }) {
  if (id === "uno") return <Fan cards={["b4", "gR", "yD", "r7"]} />;
  if (id === "mafia") return <Blinds who="mafia" />;
  if (id === "checkers") return <span className="discs" aria-hidden><Disc side="white" /><Disc side="black" king /></span>;
  if (id === "pong") return <Rackets single />;
  return <Towers />;
}

/** A corner of the board with what is left on it. */
export function BoardCorner() {
  return <span className="corner" aria-hidden><i /><i><Disc side="black" king /></i><i /><i><Disc side="black" /></i><i /><i /><i><Disc side="black" /></i><i /><i /><i /><i /><i /></span>;
}
