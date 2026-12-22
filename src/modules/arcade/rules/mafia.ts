/**
 * Mafia with the server as the narrator. House decisions where rule sets differ:
 * first night nobody is killed (mafia meet, detective checks), the doctor may save themselves but never the same person
 * twice in a row, the detective learns only mafia / not mafia, roles are revealed on death,
 * a tie or a majority of abstentions eliminates nobody, mafia win on parity.
 */
import { type Rules, type Seat, RuleError, isAuto, pickOne, shuffle } from "./types";

export type Role = "mafia" | "doctor" | "detective" | "citizen";
export type Phase = "night" | "day" | "vote" | "verdict" | "end";

export const PHASE_MS: Record<Phase, number> = { night: 30_000, day: 75_000, vote: 30_000, verdict: 6_000, end: 0 };
const CHAT_MAX = 60;

export interface MafiaChat {
  n: number;
  who: string; // "" = narrator
  text: string;
  mafia?: boolean;
}

export interface MafiaState {
  seats: Seat[];
  roles: Record<string, Role>;
  dead: string[];
  phase: Phase;
  day: number;
  /** night: target per acting player; vote: accused per voter ("" = nobody) */
  picks: Record<string, string>;
  ready: string[];
  lastSaved: string | null;
  checks: { by: string; id: string; mafia: boolean }[];
  /** what the narrator says about the last night or vote */
  news: { kind: "calm" | "killed" | "hanged" | "tie"; id?: string } | null;
  chat: MafiaChat[];
  seq: number;
  won: "mafia" | "town" | null;
  /** start of the phase */
  since: number;
  phaseEnd: number;
  deadline: number;
}

export const mafiaCount = (players: number) => (players >= 10 ? 3 : players >= 7 ? 2 : 1);

const alive = (s: MafiaState) => s.seats.filter((p) => !s.dead.includes(p.id));
const isMafia = (s: MafiaState, id: string) => s.roles[id] === "mafia";
const nameOf = (s: MafiaState, id: string) => s.seats.find((p) => p.id === id)?.name ?? "?";

function say(s: MafiaState, who: string, text: string, mafia?: boolean) {
  s.chat.push({ n: ++s.seq, who, text, ...(mafia ? { mafia } : {}) });
  if (s.chat.length > CHAT_MAX) s.chat.shift();
}

function enter(s: MafiaState, phase: Phase, now: number) {
  s.phase = phase;
  s.picks = {};
  s.ready = [];
  s.phaseEnd = phase === "end" ? 0 : now + PHASE_MS[phase];
  s.since = now;
  plan(s, now + 2_500);
}

/** Wake up for the next step of the computer players, or at the end of the phase when there are none. */
function plan(s: MafiaState, botAt: number) {
  s.deadline = s.phase === "end" ? 0 : s.phase !== "verdict" && alive(s).some(isAuto) ? Math.min(s.phaseEnd, botAt) : s.phaseEnd;
}

/** Whether this living player has something to do at night. */
function nightJob(s: MafiaState, id: string): boolean {
  const role = s.roles[id];
  return role === "detective" || (s.day > 1 && (role === "mafia" || role === "doctor"));
}

function nightTargets(s: MafiaState, id: string): string[] {
  const role = s.roles[id];
  return alive(s)
    .map((p) => p.id)
    .filter((t) => (role === "mafia" ? !isMafia(s, t) : role === "doctor" ? t !== s.lastSaved : t !== id && !s.checks.some((c) => c.by === id && c.id === t)));
}

/** Most votes wins; null on a tie, or when more people chose nobody. */
function leader(votes: string[]): string | null {
  const count = new Map<string, number>();
  for (const v of votes) count.set(v, (count.get(v) ?? 0) + 1);
  const sorted = [...count].sort((a, b) => b[1] - a[1]);
  if (!sorted.length || sorted[0][0] === "" || (sorted[1] && sorted[1][1] === sorted[0][1])) return null;
  return sorted[0][0];
}

function checkEnd(s: MafiaState, now: number): boolean {
  const living = alive(s);
  const m = living.filter((p) => isMafia(s, p.id)).length;
  if (m && m < living.length - m) return false;
  s.won = m ? "mafia" : "town";
  enter(s, "end", now);
  return true;
}

function endNight(s: MafiaState, now: number) {
  const living = alive(s);
  for (const p of living) {
    if (s.roles[p.id] === "detective" && s.picks[p.id]) s.checks.push({ by: p.id, id: s.picks[p.id], mafia: isMafia(s, s.picks[p.id]) });
  }
  const doctor = living.find((p) => s.roles[p.id] === "doctor");
  const saved = doctor ? s.picks[doctor.id] ?? null : null;
  const votes = living.filter((p) => isMafia(s, p.id) && s.picks[p.id]).map((p) => s.picks[p.id]);
  const target = votes.length ? leader(votes) ?? pickOne(votes) : null;
  s.lastSaved = saved;
  if (target && target !== saved) {
    s.dead.push(target);
    s.news = { kind: "killed", id: target };
    say(s, "", `Tunda ${nameOf(s, target)} o'ldirildi`);
  } else {
    s.news = { kind: "calm" };
    say(s, "", s.day === 1 ? "Birinchi tun tinch o'tdi" : "Bu tunda hech kim o'lmadi");
  }
  if (!checkEnd(s, now)) enter(s, "day", now);
}

function endVote(s: MafiaState, now: number) {
  const out = leader(Object.values(s.picks));
  if (out) {
    s.dead.push(out);
    s.news = { kind: "hanged", id: out };
    say(s, "", `Shahar ${nameOf(s, out)}ni chiqarib yubordi`);
  } else {
    s.news = { kind: "tie" };
    say(s, "", "Ovozlar bo'lindi, hech kim chiqmadi");
  }
  enter(s, "verdict", now);
}

/** End the phase early when nobody is left to wait for. */
function maybeFinish(s: MafiaState, now: number) {
  const living = alive(s);
  if (s.phase === "night" && living.every((p) => s.picks[p.id] || !nightJob(s, p.id) || !nightTargets(s, p.id).length)) {
    // short uniform pause, so the length of the night tells nothing
    s.phaseEnd = Math.min(s.phaseEnd, Math.max(now + 1_500, s.since + (s.day === 1 ? 14_000 : 8_000)));
    s.deadline = s.phaseEnd;
  }
  if (s.phase === "vote" && living.every((p) => p.id in s.picks)) endVote(s, now);
  if (s.phase === "day") {
    const people = living.filter((p) => !isAuto(p));
    if (s.ready.length && s.ready.length >= Math.floor(people.length / 2) + 1) enter(s, "vote", now);
  }
}

const REMARKS = [
  (n: string) => `${n} negadir jim`,
  (n: string) => `menimcha ${n} shubhali`,
  (n: string) => `${n}ga ishonmayapman`,
  (n: string) => `${n}, sen kimsan o'zi`,
  (n: string) => `${n} juda tinch o'tiribdi`,
];

/** One step of the computer players: a night pick, a remark or a vote. */
function botStep(s: MafiaState, now: number) {
  const bots = alive(s).filter(isAuto);
  if (s.phase === "night") {
    const b = bots.find((p) => !s.picks[p.id] && nightJob(s, p.id) && nightTargets(s, p.id).length);
    if (b) {
      const friend = isMafia(s, b.id) ? alive(s).find((p) => isMafia(s, p.id) && s.picks[p.id]) : undefined;
      s.picks[b.id] = friend ? s.picks[friend.id] : pickOne(nightTargets(s, b.id));
    }
  } else if (s.phase === "day") {
    const quiet = bots.filter((p) => p.bot && !s.chat.some((c) => c.who === p.id && c.n > s.seq - 8));
    if (quiet.length && Math.random() < 0.5) {
      const b = pickOne(quiet);
      const found = s.checks.find((c) => c.by === b.id && c.mafia && !s.dead.includes(c.id));
      const others = alive(s).filter((p) => p.id !== b.id && !(isMafia(s, b.id) && isMafia(s, p.id)));
      if (found) say(s, b.id, `men detektivman, ${nameOf(s, found.id)} mafiya`);
      else if (others.length) say(s, b.id, pickOne(REMARKS)(pickOne(others).name));
    }
  } else if (s.phase === "vote") {
    const b = bots.find((p) => !(p.id in s.picks));
    if (b) {
      const targets = alive(s).map((p) => p.id).filter((t) => t !== b.id && !(isMafia(s, b.id) && isMafia(s, t)));
      const known = s.checks.find((c) => c.by === b.id && c.mafia && targets.includes(c.id));
      const claimed = targets.find((t) => s.chat.some((c) => c.who && c.n > s.seq - 25 && c.text === `men detektivman, ${nameOf(s, t)} mafiya`));
      const crowd = Object.values(s.picks).filter((t) => targets.includes(t));
      s.picks[b.id] = known?.id ?? (claimed && Math.random() < 0.8 ? claimed : crowd.length && Math.random() < 0.25 ? pickOne(crowd) : (pickOne(targets) ?? ""));
    }
  }
  plan(s, now + (s.phase === "day" ? 6_000 : 1_200) + Math.random() * 1_500);
  maybeFinish(s, now);
}

export const mafia: Rules<MafiaState> = {
  min: 5,
  max: 12,
  bots: true,
  start(seats, now) {
    const n = mafiaCount(seats.length);
    const deck: Role[] = shuffle(seats.map((_, i) => (i < n ? "mafia" : i === n ? "doctor" : i === n + 1 ? "detective" : "citizen")));
    const s: MafiaState = {
      seats, roles: Object.fromEntries(seats.map((p, i) => [p.id, deck[i]])), dead: [], phase: "night", day: 1, picks: {}, ready: [], lastSaved: null, checks: [], news: null, chat: [], seq: 0, won: null, since: 0, phaseEnd: 0, deadline: 0,
    };
    enter(s, "night", now);
    return s;
  },
  act(s, uid, a, now) {
    const seat = s.seats.find((p) => p.id === uid);
    if (!seat) throw new RuleError("Siz bu o'yinda emassiz");
    if (s.phase === "end") throw new RuleError("O'yin tugagan");
    if (s.dead.includes(uid)) throw new RuleError("Siz o'yindan chiqqansiz");
    seat.missed = 0;
    if (a.type === "chat") {
      const text = String(a.text ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
      const night = s.phase === "night";
      if (!text) return;
      if (night && !isMafia(s, uid)) throw new RuleError("Tunda jim turamiz");
      return say(s, uid, text, night);
    }
    if (a.type === "ready") {
      if (s.phase !== "day") return;
      if (!s.ready.includes(uid)) s.ready.push(uid);
      return maybeFinish(s, now);
    }
    if (a.type !== "pick") throw new RuleError("Noma'lum yurish");
    const target = String(a.target ?? "");
    if (s.phase === "night") {
      if (!nightJob(s, uid)) throw new RuleError("Tunda uxlaysiz");
      if (s.roles[uid] === "detective" && s.picks[uid]) throw new RuleError("Bugun tekshirib bo'ldingiz");
      if (!nightTargets(s, uid).includes(target)) throw new RuleError("Uni tanlab bo'lmaydi");
    } else if (s.phase === "vote") {
      if (target === uid || (target && !alive(s).some((p) => p.id === target))) throw new RuleError("Uni tanlab bo'lmaydi");
    } else throw new RuleError("Hozir tanlash vaqti emas");
    s.picks[uid] = target;
    maybeFinish(s, now);
  },
  tick(s, now) {
    if (s.phase === "end") return;
    if (now < s.phaseEnd) return botStep(s, now);
    // people who owed a pick and gave none
    for (const p of alive(s)) {
      const owed = s.phase === "vote" ? !(p.id in s.picks) : s.phase === "night" && nightJob(s, p.id) && !s.picks[p.id];
      if (owed && !p.bot) p.missed = (p.missed ?? 0) + 1;
    }
    if (s.phase === "night") return endNight(s, now);
    if (s.phase === "day") return enter(s, "vote", now);
    if (s.phase === "vote") return endVote(s, now);
    if (!checkEnd(s, now)) {
      s.day++;
      enter(s, "night", now);
    }
  },
  view(s, uid) {
    const role = s.roles[uid];
    const dead = s.dead.includes(uid);
    const over = s.phase === "end";
    const mate = role === "mafia";
    const shown = (id: string): Role | undefined => (over || id === uid || s.dead.includes(id) || (mate && isMafia(s, id)) ? s.roles[id] : undefined);
    const picks = s.phase === "vote" || s.phase === "verdict" ? s.picks : Object.fromEntries(Object.entries(s.picks).filter(([id]) => id === uid || (mate && isMafia(s, id))));
    return {
      seats: s.seats.map((p) => ({ id: p.id, name: p.name, bot: !!p.bot, away: !p.bot && isAuto(p), dead: s.dead.includes(p.id), role: shown(p.id) })),
      role,
      dead,
      phase: s.phase,
      day: s.day,
      picks,
      targets: dead || over ? [] : s.phase === "night" ? (nightJob(s, uid) ? nightTargets(s, uid) : []) : s.phase === "vote" ? alive(s).map((p) => p.id).filter((t) => t !== uid) : [],
      ready: s.ready.length,
      iReady: s.ready.includes(uid),
      checks: s.checks.filter((c) => c.by === uid).map(({ id, mafia: m }) => ({ id, mafia: m })),
      news: s.news,
      chat: s.chat.filter((c) => !c.mafia || mate || over),
      won: s.won,
      mafiaLeft: alive(s).filter((p) => isMafia(s, p.id)).length,
      deadline: s.phaseEnd,
      total: PHASE_MS[s.phase],
    };
  },
  winners: (s) => (s.won ? s.seats.filter((p) => isMafia(s, p.id) === (s.won === "mafia")).map((p) => p.id) : null),
};
