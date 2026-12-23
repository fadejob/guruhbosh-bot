/** Pictures of the games, shared by the menu, the lobbies and the results. */
import type { ReactNode } from "react";
import { CASES } from "@/modules/arcade/cases/covers";
import { Fan } from "./Card";
import { XoBoard } from "./Xo";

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

/** Two tiled pillars in the night; the ornaments are drawn flat and laid down by the transform. */
export function Towers() {
  const star = "M0-10 2.930-7.070 7.070-7.070 7.070-2.930 10 0 7.070 2.930 7.070 7.070 2.930 7.070 0 10-2.930 7.070-7.070 7.070-7.070 2.930-10 0-7.070-2.930-7.070-7.070-2.930-7.070z";
  return (
    <svg className="towers" viewBox="0 0 200 130" preserveAspectRatio="xMidYMax slice" aria-hidden>
      <g transform="translate(152 92)"><path d="M-44 0v54H0V22z" fill="#24408f" /><path d="M44 0v54H0V22z" fill="#152a66" /><g transform="matrix(2.200 1.100 -2.200 1.100 0 0)"><path d="M-10-10h20v20h-20z" fill="#3657b8" /><path d="M-8-8H8V8H-8z" fill="none" stroke="#e2b85c" strokeWidth=".7" /><path d={star} transform="scale(.5)" fill="#e2b85c" /></g></g>
      <g transform="translate(52 112)"><path d="M-44 0v34H0V22z" fill="#1c7468" /><path d="M44 0v34H0V22z" fill="#0f4c46" /><g transform="matrix(2.200 1.100 -2.200 1.100 0 0)"><path d="M-10-10h20v20h-20z" fill="#2fa08d" /><path d="M-8-8H8V8H-8z" fill="none" stroke="#a9e6d5" strokeWidth=".6" /><path d={star} transform="scale(.7)" fill="none" stroke="#a9e6d5" strokeWidth="1" /></g></g>
      <ellipse cx="54" cy="113" rx="13" ry="5.500" fill="#050814" opacity=".4" />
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
  if (id === "checkers") return <BoardArt />;
  if (id === "trail") return <img className="cover-pic" src="/play/trail/hero.webp" alt="" />;
  if (id === "detective") return <img className="cover-pic" src={CASES["blue-compass"].cover} alt="" />;
  if (id === "escape") return <img className="cover-pic" src="/play/escape/qutb-7/cover-s.webp?v=2" alt="" />;
  if (id === "imperiya") return <img className="cover-pic" src="/play/imperiya/cover-f102bb4b1e.webp" alt="" />;
  if (id === "xo") return <XoBoard mode="klassik" moves={[4, 0, 2, 6, 3, 5]} />;
  if (id === "pong") return <Rackets single />;
  return <Towers />;
}

/** The board as a picture, with a few pieces left on it: [square 0..63, side, king]. */
export function BoardArt({ pieces = [[12, "black"], [19, "black", true], [33, "white"], [42, "white"], [44, "white", true]] }: { pieces?: [number, "white" | "black", boolean?][] }) {
  return (
    <span className="stage" aria-hidden>
      <span className="draughts">
        <span className="cells">
          {pieces.map(([i, side, king]) => <span key={i} className="piece" style={{ left: `${(i & 7) * 12.5}%`, top: `${(i >> 3) * 12.5}%` }}><Disc side={side} king={king} /></span>)}
        </span>
      </span>
    </span>
  );
}

/** A face inside a laurel wreath: gold for you, silver for the other side. */
export function Crest({ gold, children }: { gold: boolean; children: ReactNode }) {
  return <span className={`crest ${gold ? "gold" : ""}`}>{children}</span>;
}

export function Hourglass() {
  return (
    <svg className="hourglass" viewBox="0 0 30 46" aria-hidden>
      <defs><linearGradient id="hg-gold"><stop offset="0" stopColor="#8a5a12" /><stop offset=".35" stopColor="#ffe29a" /><stop offset="1" stopColor="#7d5010" /></linearGradient></defs>
      <path d="M6 5h18c0 9-6.500 12-6.500 18S24 32 24 41H6c0-9 6.500-12 6.500-18S6 14 6 5z" fill="#c9d8ff" fillOpacity=".2" stroke="#dfe8ff" strokeOpacity=".5" />
      <path d="M9 14h12c-1.500 4-4.500 5.500-5.200 8.500v9C18 33 21.500 36 22 40H8c.5-4 4-7 6.200-8.500v-9C13.500 19.500 10.500 18 9 14z" fill="#f0c766" />
      <path d="M3 1h24v4H3zM3 41h24v4H3z" fill="url(#hg-gold)" /><path d="M4.500 5h2v36h-2zM23.500 5h2v36h-2z" fill="url(#hg-gold)" />
    </svg>
  );
}
