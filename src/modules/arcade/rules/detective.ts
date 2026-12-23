/**
 * Detective: everybody investigates the same story alone, under one shared clock, and hands in one conclusion.
 * Server only (it reaches the solution through CASES): the phone imports nothing but types from here.
 */
import { blueCompass } from "../cases/blue-compass";
import { lastTrain } from "../cases/last-train";
import { lockedRoom } from "../cases/locked-room";
import { lostManuscript } from "../cases/lost-manuscript";
import { CASE_IDS, type CaseId } from "../cases/covers";
import type { Reply, Said, Turn } from "../cases/interview";
import type { Case, Evidence, Fact, Suspect } from "../cases/types";
import { type Rules, type Seat, RuleError, pickOne, shuffle } from "./types";

export const STORY: Record<CaseId, Case> = { "blue-compass": blueCompass, "lost-manuscript": lostManuscript, "last-train": lastTrain, "locked-room": lockedRoom };
const GONE = 99; // `missed` of a seat whose person has left the table

interface Progress {
  begun: boolean;
  /** evidence opened -> when */
  seen: Record<string, number>;
  /** statements in the notebook */
  heard: string[];
  /** the conversation with every suspect */
  talk: Record<string, Said[]>;
  /** evidence already put in front of a suspect */
  shown: Record<string, string[]>;
  links: string[];
  /** wrong pairs tried */
  misses: number;
  hints: number;
  /** the pair compared last and what it proved */
  tried: { a: string; b: string; link: string | null } | null;
  answers: Record<string, string> | null;
  proof: string | null;
  doneAt: number;
}
export interface DetectiveState {
  seats: Seat[];
  case: CaseId;
  startAt: number;
  /** when somebody has to look at the game next: a computer player's next step or the end */
  deadline: number;
  /** the clock everybody sees; games begun before computer players came have only `deadline` */
  endsAt?: number;
  timeUp: boolean;
  /** options of the conclusion in the order they are shown */
  order: Record<string, string[]>;
  progress: Record<string, Progress>;
  /** how each computer player's investigation will go, settled at the start; never sent to a phone */
  plans?: Record<string, Progress>;
}

const endOf = (s: DetectiveState) => s.endsAt ?? s.deadline;
/** Right answers of a computer player: easy, middling, hard. */
const SKILL = [0.35, 0.55, 0.75];
function planOf(c: Case, level: number, now: number): Progress {
  const total = c.minutes * 60_000;
  const lucky = () => Math.random() < SKILL[level];
  const doneAt = Math.round(now + total * (0.45 + Math.random() * 0.35));
  const step = (doneAt - now) / (c.evidence.length + 1);
  const found = [...c.evidence.filter((e) => e.spot), ...c.evidence.filter((e) => !e.spot)];
  return {
    begun: true, heard: [], talk: {}, shown: {}, hints: 0, tried: null, doneAt,
    seen: Object.fromEntries(found.map((e, i) => [e.id, Math.round(now + step * (i + 0.5 + Math.random() * 0.8))])),
    links: c.links.slice(0, c.linksCounted).filter(lucky).map((l) => l.id),
    misses: Math.floor(Math.random() * (3 - level)),
    answers: Object.fromEntries(c.verdict.map((q) => [q.id, lucky() ? q.right : pickOne(q.options.filter((o) => o.id !== q.right)).id])),
    proof: lucky() ? c.proof.right[0] : pickOne(c.evidence.filter((e) => !c.proof.right.includes(e.id))).id,
  };
}
/** Show as much of the computer players' work as they have done by now, and wake up again at their next step. */
function botsWork(s: DetectiveState, now: number) {
  let next = endOf(s);
  for (const [id, plan] of Object.entries(s.plans ?? {})) {
    if (now >= plan.doneAt) s.progress[id] = plan;
    else {
      s.progress[id].seen = Object.fromEntries(Object.entries(plan.seen).filter(([, at]) => at <= now));
      next = Math.min(next, plan.doneAt, ...Object.values(plan.seen).filter((at) => at > now));
    }
  }
  s.deadline = next;
}

const allSeen = (p: Progress, ids: string[]) => ids.every((id) => id in p.seen);
const sceneOf = (c: Case) => c.evidence.filter((e) => e.spot).map((e) => e.id);
const spent = (p: Progress) => Object.values(p.talk).reduce((n, t) => n + t.length, 0);
const openable = (p: Progress, e: Evidence) => allSeen(p, e.needs?.seen ?? []) && (e.needs?.heard ?? []).every((id) => p.heard.includes(id));
const tellable = (p: Progress, who: string, f: Fact) => (f.needs?.shown ?? []).every((id) => p.shown[who]?.includes(id)) && (f.needs?.heard ?? []).every((id) => p.heard.includes(id));
/** Everybody may risk a conclusion once the scene is searched and every suspect has been spoken to: whether it is enough is theirs to judge. */
const mayConclude = (c: Case, p: Progress) => allSeen(p, sceneOf(c)) && c.suspects.every((x) => p.talk[x.id]?.length);
/** Nobody waits for a computer player: the result it was heading for counts. */
const isOver = (s: DetectiveState) => s.timeUp || s.seats.every((x) => x.bot || s.progress[x.id].answers || x.missed === GONE);
const progressOf = (s: DetectiveState, uid: string) => (isOver(s) && s.plans?.[uid]) || s.progress[uid];

/** Points of one person, worked out only here. */
export function scoreOf(s: DetectiveState, uid: string) {
  const c = STORY[s.case];
  const p = progressOf(s, uid);
  const right = c.verdict.filter((q) => p.answers?.[q.id] === q.right).map((q) => q.id);
  const answers = c.verdict.reduce((sum, q) => sum + (right.includes(q.id) ? q.points : 0), 0);
  const proof = !!p.proof && c.proof.right.includes(p.proof);
  const links = Math.max(0, Math.min(c.linksCounted, p.links.length) * c.linkPoints - p.misses * c.missCost);
  const cost = c.hints.slice(0, p.hints).reduce((sum, h) => sum + h.cost, 0);
  return { right, proof, links, cost, total: Math.max(0, answers + (proof ? c.proof.points : 0) + links - cost), ms: (p.doneAt || endOf(s)) - s.startAt };
}
function ranking(s: DetectiveState) {
  return s.seats.map((x) => ({ id: x.id, name: x.name, ...scoreOf(s, x.id) })).sort((a, b) => b.total - a.total || a.ms - b.ms);
}

function viewOf(s: DetectiveState, uid: string) {
  const c = STORY[s.case];
  const over = isOver(s);
  const p = s.progress[uid] as Progress | undefined;
  const scene = sceneOf(c);
  const open = p ? c.evidence.filter((e) => !(e.id in p.seen) && openable(p, e)) : [];
  const sceneDone = !!p && allSeen(p, scene);
  const canAnswer = !!p && mayConclude(c, p);
  return {
    seats: s.seats.map((x) => ({ id: x.id, name: x.name })),
    case: s.case,
    startAt: s.startAt,
    deadline: endOf(s),
    over,
    players: s.seats.map((x) => ({ id: x.id, name: x.name, done: !!s.progress[x.id].answers, found: Object.keys(s.progress[x.id].seen).length })),
    totals: { scene: scene.length, suspects: c.suspects.length, links: c.linksCounted, questions: c.questions },
    me: p
      ? {
          begun: p.begun,
          intro: c.intro,
          stage: !sceneDone ? 1 : canAnswer ? 3 : 2,
          left: c.questions - spent(p),
          missCost: c.missCost,
          misses: p.misses,
          scene: c.scene,
          interrogation: c.interrogation,
          spots: c.evidence.flatMap((e) => (e.spot ? [{ id: e.id, ...e.spot, seen: e.id in p.seen }] : [])),
          sceneDone,
          suspects: c.suspects.map((x) => ({ id: x.id, name: x.name, role: x.role, age: x.age, traits: x.traits, statement: x.statement, image: x.image, talk: p.talk[x.id] ?? [] })),
          words: c.suspects.flatMap((x) => x.facts.filter((f) => p.heard.includes(f.id)).map((f) => ({ id: f.id, who: x.id, name: x.name, text: f.text }))),
          evidence: c.evidence.filter((e) => e.id in p.seen).map((e) => ({ id: e.id, title: e.title, text: e.text, image: e.image, note: e.note ?? null, at: p.seen[e.id] - s.startAt })),
          leads: open.flatMap((e) => (e.lead ? [{ id: e.id, text: e.lead, from: (e.needs?.heard ?? []).map((f) => c.suspects.find((x) => x.facts.some((y) => y.id === f))!.id) }] : [])),
          links: c.links.filter((l) => p.links.includes(l.id)).map((l) => ({ id: l.id, text: l.text })),
          tried: p.tried && { ...p.tried, text: c.links.find((l) => l.id === p.tried!.link)?.text ?? null },
          hints: c.hints.slice(0, p.hints).map((h) => h.text),
          nextHint: c.hints[p.hints]?.cost ?? null,
          verdict: canAnswer ? c.verdict.map((q) => ({ id: q.id, text: q.text, options: s.order[q.id].map((id) => q.options.find((o) => o.id === id)!) })) : null,
          proofText: canAnswer ? c.proof.text : null,
          answers: p.answers,
          proof: p.proof,
        }
      : null,
    result: over
      ? {
          ranking: ranking(s).map((r) => ({ ...r, hints: progressOf(s, r.id).hints, proved: progressOf(s, r.id).links.length, misses: progressOf(s, r.id).misses, submitted: !!progressOf(s, r.id).answers })),
          verdict: c.verdict.map((q) => ({ id: q.id, text: q.text, points: q.points, right: q.options.find((o) => o.id === q.right)!.text })),
          proof: { text: c.proof.text, points: c.proof.points, right: c.proof.right.map((id) => c.evidence.find((e) => e.id === id)!.title).join(" yoki ") },
          truth: c.truth,
        }
      : null,
  };
}
export type DetectiveView = ReturnType<typeof viewOf>;
export type MyCase = NonNullable<DetectiveView["me"]>;

// ---- the interrogation: the question is checked, somebody answers outside, and the answer is written down ----
/** Who may be asked what now; throws when the question is not allowed. */
export function openTurn(s: DetectiveState, uid: string, b: { who: string; text: string; show?: string }, now: number): Turn {
  const c = STORY[s.case];
  const p = s.progress[uid] as Progress | undefined;
  if (!p) throw new RuleError("Siz bu tergovda emassiz");
  if (isOver(s) || now >= endOf(s)) throw new RuleError("Vaqt tugadi");
  if (p.answers) throw new RuleError("Xulosangiz topshirilgan");
  const suspect = c.suspects.find((x) => x.id === b.who) as Suspect | undefined;
  if (!suspect) throw new RuleError("Bunday odam yo'q");
  if (!allSeen(p, sceneOf(c))) throw new RuleError("Avval voqea joyini tekshiring");
  if (spent(p) >= c.questions) throw new RuleError("Savollaringiz tugadi");
  const evidence = b.show ? c.evidence.find((e) => e.id === b.show && Object.hasOwn(p.seen, e.id)) : undefined;
  if (b.show && !evidence) throw new RuleError("Bu dalil sizda yo'q");
  const text = b.text.replace(/\s+/g, " ").trim().slice(0, 200) || (evidence ? "Bunga nima deysiz?" : "");
  if (text.length < 2) throw new RuleError("Savolingizni yozing");
  const after: Progress = evidence ? { ...p, shown: { ...p.shown, [suspect.id]: [...(p.shown[suspect.id] ?? []), evidence.id] } } : p;
  const open = suspect.facts.filter((f) => tellable(after, suspect.id, f));
  return { story: c, suspect, open, hiding: open.length < suspect.facts.length, heard: p.heard, talk: p.talk[suspect.id] ?? [], text, evidence };
}
/** Write the answer down. The phone never reaches this: it is not one of the actions of `act`. */
export function closeTurn(s: DetectiveState, uid: string, t: Turn, r: Reply, now: number) {
  openTurn(s, uid, { who: t.suspect.id, text: t.text, show: t.evidence?.id }, now); // still allowed after the wait
  const p = s.progress[uid];
  const who = t.suspect.id;
  (p.talk[who] ??= []).push({ q: t.text, a: r.text, mood: r.mood, ...(t.evidence ? { shown: t.evidence.title } : {}) });
  if (t.evidence && !p.shown[who]?.includes(t.evidence.id)) (p.shown[who] ??= []).push(t.evidence.id);
  for (const id of r.facts) if (!p.heard.includes(id)) p.heard.push(id);
}

export const detective: Rules<DetectiveState> = {
  min: 2,
  max: 5,
  bots: true,
  ready: true,
  options: CASE_IDS,
  start(seats, now, option) {
    const id = CASE_IDS.find((x) => x === option) ?? CASE_IDS[0];
    const c = STORY[id];
    const s: DetectiveState = {
      seats,
      case: id,
      startAt: now,
      deadline: 0,
      endsAt: now + c.minutes * 60_000,
      plans: Object.fromEntries(seats.filter((x) => x.bot).map((x) => [x.id, planOf(c, x.level ?? 1, now)])),
      timeUp: false,
      order: Object.fromEntries(c.verdict.map((q) => [q.id, shuffle(q.options.map((o) => o.id))])),
      progress: Object.fromEntries(seats.map((x): [string, Progress] => [x.id, { begun: false, seen: {}, heard: [], talk: {}, shown: {}, links: [], misses: 0, hints: 0, tried: null, answers: null, proof: null, doneAt: 0 }])),
    };
    botsWork(s, now);
    return s;
  },
  act(s, uid, action, now) {
    const seat = s.seats.find((x) => x.id === uid);
    if (!seat) throw new RuleError("Siz bu tergovda emassiz");
    if (isOver(s) || now >= endOf(s)) throw new RuleError("Vaqt tugadi");
    const c = STORY[s.case];
    const p = s.progress[uid];
    if (p.answers) throw new RuleError("Xulosangiz topshirilgan");
    seat.missed = 0;
    const id = String(action.id);
    switch (action.type) {
      case "begin":
        p.begun = true;
        return;
      case "inspect": {
        const e = c.evidence.find((x) => x.id === id);
        if (!e || !openable(p, e)) throw new RuleError("Bu dalil hali ochilmagan");
        p.seen[id] ??= now;
        return;
      }
      case "link": {
        const [a, b] = [String(action.a), String(action.b)];
        const known = (x: string) => Object.hasOwn(p.seen, x) || p.heard.includes(x);
        if (a === b || !known(a) || !known(b)) throw new RuleError("Ikkita topilmani tanlang");
        const link = c.links.find((l) => l.pairs.some(([x, y]) => (x === a && y === b) || (x === b && y === a)));
        if (link && !p.links.includes(link.id)) p.links.push(link.id);
        // the same wrong pair in a row is a double tap
        if (!link && !(p.tried && [p.tried.a, p.tried.b].sort().join() === [a, b].sort().join())) p.misses++;
        p.tried = { a, b, link: link?.id ?? null };
        return;
      }
      case "hint":
        // `n` is the hint the person saw the price of: a double tap must not buy the next one
        if (action.n !== p.hints) return;
        if (p.hints >= c.hints.length) throw new RuleError("Yordam qolmadi");
        p.hints++;
        return;
      case "answer": {
        if (!mayConclude(c, p)) throw new RuleError("Avval joyni tekshirib, hamma bilan gaplashing");
        if (!Object.hasOwn(p.seen, String(action.proof))) throw new RuleError("Isbotlovchi dalilni tanlang");
        const given = (action.answers ?? {}) as Record<string, unknown>;
        const answers: Record<string, string> = {};
        for (const q of c.verdict) {
          const o = q.options.find((x) => x.id === given[q.id]);
          if (!o) throw new RuleError("Hamma savolga javob bering");
          answers[q.id] = o.id;
        }
        p.answers = answers;
        p.proof = String(action.proof);
        p.doneAt = now;
        return;
      }
      default:
        throw new RuleError("Bunday harakat yo'q");
    }
  },
  tick(s, now) {
    if (now >= endOf(s)) s.timeUp = true;
    else botsWork(s, now);
  },
  view: viewOf,
  winners(s) {
    if (!isOver(s)) return null;
    const list = ranking(s);
    const top = list[0];
    return top.total ? list.filter((r) => r.total === top.total && r.ms === top.ms).map((r) => r.id) : [];
  },
  score: (s, uid) => scoreOf(s, uid).total,
};
