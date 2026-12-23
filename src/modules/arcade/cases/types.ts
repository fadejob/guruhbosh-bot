/** What a detective story is made of. The mechanics (rules/detective.ts) know nothing about a particular story. */
export type Mood = "calm" | "nervous" | "angry" | "sad";

/** One thing a suspect can tell. The AI finds the words, but what goes into the notebook is always this text. */
export interface Fact {
  id: string;
  text: string;
  /** beginnings of words that ask about it, folded (see lib/uzbek): used when no AI answers */
  topics: string[];
  /** kept secret until this evidence is put in front of the suspect, or until these statements were heard */
  needs?: { shown?: string[]; heard?: string[] };
}
export interface Suspect {
  id: string;
  name: string;
  role: string;
  age: number;
  traits: string[];
  statement: string;
  image: string;
  /** who they are and how they talk; server only, and never says who did it: the AI may repeat anything written here */
  persona: string;
  /** what they say while something is still kept secret; a lie is allowed */
  cover: string;
  /** their own words when no AI answers and nothing fits the question */
  dodge: string[];
  facts: Fact[];
}
export interface Evidence {
  id: string;
  title: string;
  text: string;
  image: string;
  /** a document lying next to it, shown as text and never drawn into the picture */
  note?: string;
  /** where to tap in the picture of the scene, in percent; only the evidence of the first stage has it */
  spot?: { x: number; y: number };
  /** the button that leads to it once it may be opened */
  lead?: string;
  /** what must be done first: statements heard, evidence already opened */
  needs?: { heard?: string[]; seen?: string[] };
}
export interface Link {
  id: string;
  /** any of these pairs proves it; ids of evidence or of statements heard */
  pairs: [string, string][];
  text: string;
}
export interface Verdict {
  id: string;
  text: string;
  points: number;
  options: { id: string; text: string }[];
  right: string;
}
export interface Case {
  minutes: number;
  /** questions one person may ask in the whole investigation */
  questions: number;
  intro: { image: string; object: string; text: string[]; facts: string[]; task: string };
  scene: string;
  interrogation: string;
  suspects: Suspect[];
  evidence: Evidence[];
  links: Link[];
  /** points of one proven link, how many of them count, and what a wrong pair takes away */
  linkPoints: number;
  linksCounted: number;
  missCost: number;
  hints: { text: string; cost: number }[];
  verdict: Verdict[];
  /** the piece of evidence that carries the conclusion, picked from what the person has found */
  proof: { text: string; points: number; right: string[] };
  truth: { title: string; text: string[]; steps: { time: string; text: string; image: string }[] };
}
