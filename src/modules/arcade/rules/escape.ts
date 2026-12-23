/**
 * Escape room, part 1: QUTB-7. One shared station for the whole team; the state here is the only truth.
 * Phones import types from this file and nothing else: the answers live here and in escape/story.ts.
 */
import { DEVICES, GRID, HINT_COST, ITEMS, MAP_SIZE, PART_IDS, PARTS, PIECE_IDS, RINGS, ROOM_NAMES, SKY, SPOTS, TABLE, TEMPLATE, type DeviceId, type ItemId, type PartId, type PieceId, type RoomId, type SpotId, type StageId } from "../escape/covers";
import { DIRECTOR, HIDDEN_RULE, HINTS, ORION } from "../escape/story";
import { RuleError, pickOne, shuffle, type Rules, type Seat } from "./types";

const MIN = 60_000;
export const RECOVERY_MS = 40 * MIN;
const HOLD_MS = 6_000;
const BOT_MS = 30_000;
const LOG = 10;
const CHAT = 40;

/** Things that have happened; each once. */
export type Flag = "folder" | "globe" | "frame" | "map" | "secret" | "orrery" | "cabinet" | "power" | "template" | "freq" | "tuned" | "signal" | "key_in" | "wheel" | "lever" | "bonus";
export interface Piece { id: PieceId; x: number; y: number; r: number; set: boolean }
export interface Cable { id: number; kind: "S" | "T"; x: number; y: number; r: number }
export interface Line { n: number; by: string; text: string; hint?: number; spot?: SpotId }
interface Hold { uid: string; until: number }

export interface EscapeState {
  part: PartId;
  seats: Seat[];
  startAt: number;
  /** when somebody has to look at the game next: a computer teammate's turn or the end */
  deadline: number;
  /** the clock everybody sees; games begun before computer players came have only `deadline` */
  endsAt?: number;
  /** the ranked time is over; the team may still finish */
  recovery: boolean;
  doneAt: number | null;
  over: boolean;
  flags: Flag[];
  items: ItemId[];
  /** every item that was ever taken, so nothing can be taken twice */
  taken: ItemId[];
  pieces: Piece[];
  rings: number[];
  cables: Cable[];
  short: { n: number; bad: number[][]; dead: DeviceId[] } | null;
  sky: { seed: number; x: number; y: number; zoom: number; focus: number; stars: number[][] };
  fails: number;
  hints: Record<StageId, number>;
  at: Record<string, { room: RoomId; spot: SpotId | null }>;
  holds: Record<string, Hold>;
  log: { n: number; by: string; text: string }[];
  chat: Line[];
  /** ORION is thinking of an answer until then at the latest */
  thinking: number;
  count: number;
  votes: string[];
  /** how far the team was when the computer teammates last looked up */
  pace?: number;
}

const has = (s: EscapeState, f: Flag) => s.flags.includes(f);
const real = (s: EscapeState) => s.seats.filter((x) => (x.missed ?? 0) < 99);
export const endOf = (s: EscapeState) => s.endsAt ?? s.deadline;
export const stageOf = (s: EscapeState): StageId => (!has(s, "orrery") || !s.taken.includes("key") ? "archive" : !has(s, "power") ? "workshop" : !has(s, "freq") ? "dome" : !has(s, "signal") ? "control" : "exit");
export const roomsOf = (s: EscapeState): RoomId[] => ["archive", ...(s.taken.includes("key") ? (["workshop"] as const) : []), ...(has(s, "power") ? (["dome"] as const) : []), ...(has(s, "freq") ? (["control"] as const) : [])];

function log(s: EscapeState, by: string, text: string) {
  s.log = [...s.log, { n: ++s.count, by, text }].slice(-LOG);
}
export function say(s: EscapeState, by: string, text: string, more: Partial<Line> = {}) {
  s.chat = [...s.chat, { n: ++s.count, by, text, ...more }].slice(-CHAT);
}
/** False when it had already happened: two people may do the same thing at once. */
function mark(s: EscapeState, f: Flag): boolean {
  if (has(s, f)) return false;
  s.flags.push(f);
  return true;
}
const num = (x: unknown, from: number, to: number) => {
  const n = Number(x);
  if (x === null || typeof x === "boolean" || !Number.isFinite(n)) throw new RuleError("Noto'g'ri harakat");
  return Math.min(to, Math.max(from, n));
};
const turn = (r: number) => ((r % 360) + 360) % 360;
const apart = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

// ---- archive ----
/** Middle of each piece on the restored map; the pieces lie on a table that is larger by a margin. */
const ORIGIN = { x: (TABLE.w - MAP_SIZE.w) / 2, y: 90 };
const PLACE: Record<PieceId, { x: number; y: number }> = { map_a: { x: 320, y: 600 }, map_b: { x: 885, y: 600 }, map_c: { x: 1475, y: 600 } };
const home = (id: PieceId) => ({ x: ORIGIN.x + PLACE[id].x, y: ORIGIN.y + PLACE[id].y });
/** The faded line on the map, in its own pixels. */
const SMUDGE = { x: 1300, y: 1082, w: 260, h: 90 };
const GLOBE_STAR = 72.5;
const RING_SIGNS = ["crescent", "triangle", "arrow"] as const;
const topSign = (ring: number, steps: number) => RINGS[ring][(8 - (steps % 8)) % 8];
export const ringsRight = (rings: number[]) => rings.every((r, i) => topSign(i, r) === RING_SIGNS[i]);

// ---- workshop: arms as bits N1 E2 S4 W8 ----
const DIRS = [[0, -1, 1, 4], [1, 0, 2, 8], [0, 1, 4, 1], [-1, 0, 8, 2]] as const;
export function arms(kind: "S" | "T", r: number): number {
  let bits = kind === "S" ? 2 | 8 : 8 | 2 | 1;
  for (let k = 0; k < Math.round(turn(r) / 90) % 4; k++) bits = ((bits << 1) & 15) | (bits >> 3);
  return bits;
}
const DEVICE_ARM: Record<DeviceId, number> = { generator: 2, radio: 4, telescope: 8, door: 1 };
const cellKey = (x: number, y: number) => y * GRID + x;
/** Follow the current from the generator (pure). A dangling end is a short. */
export function current(cables: Cable[]): { bad: number[][]; dead: DeviceId[] } {
  const cells = new Map<number, { x: number; y: number; bits: number; device?: DeviceId }>();
  for (const [id, [x, y]] of Object.entries(DEVICES) as [DeviceId, readonly [number, number]][]) cells.set(cellKey(x, y), { x, y, bits: DEVICE_ARM[id], device: id });
  for (const c of cables) if (c.x >= 0) cells.set(cellKey(c.x, c.y), { x: c.x, y: c.y, bits: arms(c.kind, c.r) });
  const start = cellKey(DEVICES.generator[0], DEVICES.generator[1]);
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length) {
    const c = cells.get(queue.shift()!)!;
    for (const [dx, dy, out, back] of DIRS) {
      const x = c.x + dx;
      const y = c.y + dy;
      const next = x < 0 || y < 0 || x >= GRID || y >= GRID ? undefined : cells.get(cellKey(x, y));
      if (!(c.bits & out) || !next || !(next.bits & back) || seen.has(cellKey(x, y))) continue;
      seen.add(cellKey(x, y));
      queue.push(cellKey(x, y));
    }
  }
  const loose = (c: { x: number; y: number; bits: number }) =>
    DIRS.some(([dx, dy, out, back]) => {
      const x = c.x + dx;
      const y = c.y + dy;
      return !!(c.bits & out) && !(x >= 0 && y >= 0 && x < GRID && y < GRID && (cells.get(cellKey(x, y))?.bits ?? 0) & back);
    });
  const all = [...cells.values()];
  return {
    bad: all.filter((c) => !c.device && (!seen.has(cellKey(c.x, c.y)) || loose(c))).map((c) => [c.x, c.y]),
    dead: all.filter((c) => c.device && !seen.has(cellKey(c.x, c.y))).map((c) => c.device!),
  };
}

// ---- dome ----
const ZOOM = 2.4;
function newSky() {
  const rnd = (a: number, b: number) => a + Math.random() * (b - a);
  const r = SKY.view / ZOOM;
  const spots: { x: number; y: number }[] = [];
  for (let i = 0; spots.length < 3 && i < 400; i++) {
    const p = { x: rnd(0.24, SKY.w - 0.24), y: rnd(0.22, SKY.h - 0.22) };
    if (spots.every((q) => Math.hypot(p.x - q.x, p.y - q.y) > 0.36) && Math.hypot(p.x - SKY.w / 2, p.y - SKY.h / 2) > 0.2) spots.push(p);
  }
  while (spots.length < 3) spots.push({ x: 0.3 + spots.length * 0.42, y: spots.length % 2 ? 0.75 : 0.25 });
  const [target, mirror, bent] = spots;
  const put = (c: { x: number; y: number }, t: [number, number][]) => t.map(([x, y]) => [c.x + x * r, c.y + y * r]);
  // two groups that look alike at a glance, and the real one; which is which is never told
  const stars = [...put(target, TEMPLATE), ...put(mirror, TEMPLATE.map(([x, y]) => [-x, y])), ...put(bent, [[-0.6, -0.4], [-0.1, 0.42], [0.2, -0.12], [0.66, 0.3]])];
  return { seed: Math.floor(Math.random() * 1e9), x: target.x, y: target.y, zoom: ZOOM, focus: rnd(0.35, 0.8), stars: shuffle(stars).map(([x, y]) => [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4]) };
}

// ---- control room ----
export const FREQ = 91.7;
export const SIGNAL = [0, 1, 0, 0, 1]; // short, long
const SHORT = [40, 330];
const LONG = [350, 900];
const GAP = [50, 1100];
export const signalRight = (press: number[], gaps: number[]) =>
  press.length === SIGNAL.length && gaps.length === SIGNAL.length - 1 && press.every((ms, i) => { const [a, b] = SIGNAL[i] ? LONG : SHORT; return ms >= a && ms <= b; }) && gaps.every((ms) => ms >= GAP[0] && ms <= GAP[1]);

// ---- score ----
export interface Score { base: number; time: number; bonus: number; clean: number; exact: number; hints: number; total: number; left: number; used: number }
const usedHints = (s: EscapeState) => Object.values(s.hints).reduce((a, b) => a + b, 0);
export function scoreOf(s: EscapeState): Score | null {
  if (!s.doneAt) return null;
  const minutes = PARTS[s.part].minutes;
  const left = s.recovery ? 0 : Math.max(0, Math.floor((s.startAt + minutes * MIN - s.doneAt) / 1000));
  const used = usedHints(s);
  const hints = Object.values(s.hints).reduce((sum, n) => sum + HINT_COST.slice(0, n).reduce((a, b) => a + b, 0), 0);
  const p = { base: 600, time: Math.min(200, Math.round(left / 3)), bonus: has(s, "bonus") ? 50 : 0, clean: used ? 0 : 50, exact: Math.max(0, 100 - 10 * s.fails), hints: -hints };
  return { ...p, total: Math.max(0, p.base + p.time + p.bonus + p.clean + p.exact + p.hints), left, used };
}
/** Points first, then the time left, then fewer hints, all in one number that sorts. */
export const packScore = (x: Score) => x.total * 1_000_000 + Math.min(9999, x.left) * 100 + (99 - Math.min(99, x.used));
export const unpackScore = (n: number) => ({ total: Math.floor(n / 1_000_000), left: Math.floor((n % 1_000_000) / 100), hints: 99 - (n % 100) });

/** What an item does on a thing it does not fit, in words of the place. */
function wrongUse(item: ItemId, on: string): string {
  if (item === "key") return on === "exit" ? "Kalit mos, lekin qulf bloklangan. Avval uchta chiroq yonishi kerak" : "Bu yerda qulf yo'q";
  if (item === "lens") return "Lupa ostida g'ayrioddiy narsa ko'rinmadi";
  if (item.startsWith("map_")) return "Yirtiq bo'lak bu yerga to'g'ri kelmaydi";
  if (item === "map") return "Xarita bu yerda yordam bermaydi";
  if (item === "blueprint") return "Chizma boshqa joy uchun chizilgan";
  return "Kabellarni bu yerga ulab bo'lmaydi";
}

function hold(s: EscapeState, uid: string, id: string, now: number) {
  const h = s.holds[id];
  if (h && h.uid !== uid && h.until > now) throw new RuleError(`${s.seats.find((x) => x.id === h.uid)?.name ?? "Sherigingiz"} hozir shu bilan band`);
  s.holds[id] = { uid, until: now + HOLD_MS };
}
const release = (s: EscapeState, id: string) => void delete s.holds[id];

export function giveHint(s: EscapeState, uid: string): { level: number; text: string; spot: SpotId } {
  const stage = stageOf(s);
  const n = s.hints[stage];
  if (n >= HINTS[stage].length) throw new RuleError("Bu bosqich uchun ishoralar tugadi");
  s.hints[stage] = n + 1;
  log(s, uid, "ishora so'radi");
  return { level: n + 1, ...HINTS[stage][n] };
}

// ---- computer teammates ----
/** The first two cables of a working net; the rest is for the people. */
const START_NET = [{ id: 0, x: 1, y: 2, r: 0 }, { id: 1, x: 2, y: 2, r: 0 }];
type Step = [SpotId, Record<string, unknown>];
/**
 * What a computer teammate could do now. It searches, carries things and makes a start on a puzzle, but the
 * thinking stays with the people: it never finishes the map, the rings, the net, the sky, the signal or the door.
 */
export function chores(s: EscapeState): Step[] {
  const out: Step[] = [];
  const got = (i: ItemId) => s.taken.includes(i);
  const take = (id: ItemId, spot: SpotId) => !got(id) && out.push([spot, { type: "take", id }]);
  take("lens", "desk");
  if (!has(s, "folder")) out.push(["desk", { type: "move", id: "folder" }]);
  else take("map_a", "desk");
  if (!has(s, "globe")) out.push(["globe", { type: "globe", lon: GLOBE_STAR }]);
  else take("map_b", "globe");
  if (!has(s, "frame")) out.push(["wall", { type: "move", id: "frame" }]);
  else take("map_c", "wall");
  if (PIECE_IDS.every(got) && s.pieces.every((p) => !p.set)) out.push(["desk", { type: "piece", id: "map_a", ...home("map_a"), r: 0, end: true }]);
  if (has(s, "map") && !has(s, "orrery") && s.rings.every((n, i) => topSign(i, n) !== RING_SIGNS[i])) out.push(["orrery", { type: "ring", i: 0, n: [0, 1, 2, 3, 4, 5, 6, 7].find((n) => topSign(0, n) === RING_SIGNS[0]), end: true }]);
  if (has(s, "orrery")) {
    take("key", "orrery");
    take("blueprint", "orrery");
  }
  if (got("key") && !has(s, "cabinet")) out.push(["cabinet", { type: "use", item: "key", on: "cabinet" }]);
  if (has(s, "cabinet")) take("cables", "cabinet");
  const laid = s.cables.filter((c) => c.x >= 0).length;
  if (got("cables") && !has(s, "power") && laid < START_NET.length && s.cables[laid].x < 0) out.push(["panel", { type: "cable", ...START_NET[laid] }]);
  if (has(s, "power") && !has(s, "freq") && !has(s, "template")) out.push(["telescope", { type: "use", item: "map", on: "telescope" }]);
  if (has(s, "signal") && !has(s, "key_in")) out.push(["exit", { type: "use", item: "key", on: "exit" }]);
  return out;
}
/** One of them does something, but only when the team has been still since the last look; otherwise it just walks about. */
function botsHelp(s: EscapeState, now: number) {
  const bots = s.seats.filter((x) => x.bot);
  if (!bots.length) return void (s.deadline = endOf(s));
  const { id } = pickOne(bots);
  const still = s.pace === s.count;
  const step = still ? chores(s)[0] : undefined;
  const rooms = roomsOf(s);
  const spot = step?.[0] ?? pickOne((Object.keys(SPOTS) as SpotId[]).filter((x) => SPOTS[x].room === rooms.at(-1)));
  try {
    escape.act(s, id, { type: "look", spot }, now);
    if (step) escape.act(s, id, step[1], now);
  } catch (e) {
    if (!(e instanceof RuleError)) throw e; // a person is holding that very thing
  }
  s.pace = s.count;
  s.deadline = Math.min(endOf(s), now + BOT_MS / (1 + (bots.length - 1) * 0.4) + Math.random() * 15_000);
}

function finish(s: EscapeState, now: number) {
  s.doneAt = now;
  s.over = true;
}

function viewOf(s: EscapeState, uid: string) {
  const stage = stageOf(s);
  return {
    part: s.part,
    seats: s.seats.map((x) => ({ id: x.id, name: x.name, bot: !!x.bot, gone: (x.missed ?? 0) >= 99, ...(s.at[x.id] ?? { room: "archive" as const, spot: null }) })),
    startAt: s.startAt,
    deadline: s.over ? 0 : endOf(s),
    recovery: s.recovery,
    doneAt: s.doneAt,
    over: s.over,
    stage,
    rooms: roomsOf(s),
    flags: s.flags,
    items: s.items,
    taken: s.taken,
    pieces: s.pieces,
    rings: s.rings,
    cables: s.cables,
    short: s.short,
    secret: has(s, "secret") ? HIDDEN_RULE : null,
    note: has(s, "bonus") ? DIRECTOR : null,
    sky: has(s, "power") ? { seed: s.sky.seed, stars: s.sky.stars, focus: s.sky.focus } : null,
    freq: has(s, "freq") ? FREQ : null,
    signal: has(s, "tuned") ? SIGNAL : null,
    hints: { used: s.hints[stage], total: HINTS[stage].length, all: usedHints(s), told: HINTS[stage].slice(0, s.hints[stage]).map((h) => h.text) },
    /** who is holding what, until when; the phone lets go of it by itself */
    holds: s.holds,
    log: s.log,
    chat: s.chat,
    thinking: s.thinking,
    votes: s.votes,
    score: scoreOf(s),
    on: s.seats.some((x) => x.id === uid),
  };
}
export type EscapeView = ReturnType<typeof viewOf>;

export const escape: Rules<EscapeState> = {
  min: 2,
  max: 5,
  bots: true,
  ready: true,
  options: [...PART_IDS],
  start(seats, now, option) {
    const rings = [0, 1, 2].map((i) => {
      const right = RINGS[i].indexOf(RING_SIGNS[i]);
      return (8 - right + 1 + Math.floor(Math.random() * 7)) % 8; // never right from the start
    });
    const scatter = shuffle([{ x: 520, y: 1720 }, { x: 1120, y: 1800 }, { x: 1690, y: 1720 }]);
    const part = PART_IDS.find((p) => p === option) ?? PART_IDS[0];
    const endsAt = now + PARTS[part].minutes * MIN;
    return {
      part,
      seats,
      startAt: now,
      deadline: seats.some((x) => x.bot) ? now + BOT_MS * 1.5 : endsAt, // the people look round first
      endsAt,
      recovery: false,
      doneAt: null,
      over: false,
      flags: [],
      items: [],
      taken: [],
      pieces: PIECE_IDS.map((id, i) => ({ id, ...scatter[i], r: shuffle([70, 110, 160, 205, 250, 300])[0], set: false })),
      rings,
      cables: (["S", "T", "S", "T", "S"] as const).map((kind, id) => ({ id, kind, x: -1, y: -1, r: 0 })),
      short: null,
      sky: newSky(),
      fails: 0,
      hints: { archive: 0, workshop: 0, dome: 0, control: 0, exit: 0 },
      at: Object.fromEntries(seats.map((x) => [x.id, { room: "archive" as const, spot: null }])),
      holds: {},
      log: [],
      chat: [],
      thinking: 0,
      count: 0,
      votes: [],
      pace: 0,
    };
  },

  act(s, uid, a, now) {
    const seat = s.seats.find((x) => x.id === uid);
    if (!seat) throw new RuleError("Siz bu jamoada emassiz");
    if (s.over) throw new RuleError("O'yin tugagan");
    if (now > endOf(s)) escape.tick(s, now);
    if (s.over) throw new RuleError("O'yin tugagan");
    seat.missed = 0; // whoever comes back is on the team again
    const me = (s.at[uid] ??= { room: "archive", spot: null });
    const inRoom = (r: RoomId) => {
      if (!roomsOf(s).includes(r)) throw new RuleError(`${ROOM_NAMES[r]} hali yopiq`);
    };
    const need = (item: ItemId) => {
      if (!s.items.includes(item)) throw new RuleError(`${ITEMS[item].name} hali topilmagan`);
    };
    switch (a.type) {
      case "go": {
        const room = a.room as RoomId;
        if (!(room in ROOM_NAMES)) throw new RuleError("Bunday xona yo'q");
        inRoom(room);
        me.room = room;
        me.spot = null;
        return;
      }
      case "look": {
        const spot = a.spot === null ? null : (a.spot as SpotId);
        if (spot !== null) {
          if (!SPOTS[spot]) throw new RuleError("Bunday joy yo'q");
          inRoom(SPOTS[spot].room);
          me.room = SPOTS[spot].room;
        } else for (const [id, h] of Object.entries(s.holds)) if (h.uid === uid) release(s, id);
        me.spot = spot;
        return;
      }
      case "hold":
        if (typeof a.id !== "string" || a.id.length > 12) throw new RuleError("Noto'g'ri harakat");
        return hold(s, uid, a.id, now);
      case "move":
        if (a.id === "folder" && mark(s, "folder")) log(s, uid, "charm jildni surdi");
        else if (a.id === "frame" && mark(s, "frame")) log(s, uid, "devordagi xaritani surdi");
        return;
      case "globe":
        if (has(s, "globe")) return;
        if (apart(num(a.lon, -720, 720), GLOBE_STAR) > 10) throw new RuleError("Hech narsa bo'lmadi");
        mark(s, "globe");
        return log(s, uid, "globus tagidagi tortmani ochdi");
      case "take": {
        const id = a.id as ItemId;
        const where: Partial<Record<ItemId, boolean>> = { lens: true, map_a: has(s, "folder"), map_b: has(s, "globe"), map_c: has(s, "frame"), key: has(s, "orrery"), blueprint: has(s, "orrery"), cables: has(s, "cabinet") };
        if (s.taken.includes(id)) return; // a teammate was faster, the bag is shared
        if (!where[id]) throw new RuleError("Bu yerda hozircha hech narsa yo'q");
        s.taken.push(id);
        s.items.push(id);
        log(s, uid, `oldi: ${ITEMS[id].name}`);
        return;
      }
      case "piece": {
        const p = s.pieces.find((x) => x.id === a.id);
        if (!p || p.set) return;
        if (PIECE_IDS.some((id) => !s.taken.includes(id))) throw new RuleError("Xaritaning yana bo'lagi yetishmayapti");
        hold(s, uid, p.id, now);
        p.x = num(a.x, 0, TABLE.w);
        p.y = num(a.y, 0, TABLE.h);
        p.r = turn(num(a.r, -3600, 3600));
        if (a.end === true) release(s, p.id);
        const h = home(p.id);
        if (Math.hypot(p.x - h.x, p.y - h.y) > 70 || apart(p.r, 0) > 16) return;
        Object.assign(p, h, { r: 0, set: true });
        if (!s.pieces.every((x) => x.set)) return;
        mark(s, "map");
        s.items = [...s.items.filter((i) => !i.startsWith("map_")), "map"];
        s.taken.push("map");
        return log(s, uid, "xaritani tikladi");
      }
      case "lens": {
        need("lens");
        need("map");
        const [x, y] = [num(a.x, 0, MAP_SIZE.w), num(a.y, 0, MAP_SIZE.h)];
        if (Math.abs(x - SMUDGE.x) > SMUDGE.w || Math.abs(y - SMUDGE.y) > SMUDGE.h) throw new RuleError("Bu yerda yozuv yo'q");
        if (mark(s, "secret")) log(s, uid, "xaritadagi yashirin yozuvni o'qidi");
        return;
      }
      case "ring": {
        if (has(s, "orrery")) return;
        const i = num(a.i, 0, 2) | 0;
        hold(s, uid, `ring${i}`, now);
        s.rings[i] = Math.round(num(a.n, 0, 7));
        if (a.end === true) release(s, `ring${i}`);
        if (!ringsRight(s.rings)) return;
        mark(s, "orrery");
        return log(s, uid, "uch halqani to'g'riladi, tortma ochildi");
      }
      case "use": {
        const item = a.item as ItemId;
        const on = String(a.on);
        if (!ITEMS[item]) throw new RuleError("Bunday buyum yo'q");
        need(item);
        if (on in ITEMS) {
          const pair = [item, on].sort().join("+");
          if (!s.items.includes(on as ItemId)) throw new RuleError("Bunday buyum yo'q");
          if (item.startsWith("map_") && on.startsWith("map_")) {
            if (PIECE_IDS.some((id) => !s.taken.includes(id))) throw new RuleError("Chetlari mos keldi, lekin yana bitta bo'lak yetishmaydi");
            return;
          }
          if (pair === "lens+map" || pair === "cables+blueprint" || pair === "blueprint+cables") return; // the phone opens them together
          throw new RuleError(`${ITEMS[item].name} bilan ${ITEMS[on as ItemId].name.toLowerCase()} birikmaydi`);
        }
        const spot = SPOTS[on as SpotId];
        if (!spot) throw new RuleError("Bunday joy yo'q");
        inRoom(spot.room);
        if (item === "key" && on === "cabinet") {
          if (mark(s, "cabinet")) log(s, uid, "temir shkafni ochdi");
          return;
        }
        if (item === "key" && on === "exit" && has(s, "signal")) {
          if (mark(s, "key_in")) {
            s.items = s.items.filter((i) => i !== "key");
            log(s, uid, "kalitni chiqish qulfiga soldi");
          }
          return;
        }
        if (item === "map" && on === "telescope") {
          if (mark(s, "template")) log(s, uid, "xaritadagi yulduzlarni okulyarga ko'chirdi");
          return;
        }
        if (item === "lens" && on === "atlas") {
          if (mark(s, "bonus")) log(s, uid, "direktorning yashirin qaydini topdi");
          return;
        }
        if ((item === "blueprint" || item === "cables") && on === "panel") return;
        if (item.startsWith("map_") && on === "desk") return;
        throw new RuleError(wrongUse(item, on));
      }
      case "cable": {
        need("cables");
        if (has(s, "power")) return;
        const c = s.cables[num(a.id, 0, 4) | 0];
        hold(s, uid, `cable${c.id}`, now);
        const [x, y] = [Math.round(num(a.x, -1, GRID - 1)), Math.round(num(a.y, -1, GRID - 1))];
        const onBoard = x >= 0 && y >= 0;
        if (onBoard && (Object.values(DEVICES).some(([dx, dy]) => dx === x && dy === y) || s.cables.some((o) => o !== c && o.x === x && o.y === y))) throw new RuleError("Bu katak band");
        Object.assign(c, { x: onBoard ? x : -1, y: onBoard ? y : -1, r: turn(Math.round(num(a.r, -3600, 3600) / 90) * 90) });
        release(s, `cable${c.id}`);
        s.short = null;
        return;
      }
      case "power": {
        need("cables");
        if (has(s, "power")) return;
        const r = current(s.cables);
        if (!r.dead.length && !r.bad.length) {
          s.short = null;
          mark(s, "power");
          log(s, uid, "tokni ishga tushirdi");
          say(s, "orion", ORION.boot);
          say(s, "orion", ORION.hello);
          return;
        }
        if (s.short) return; // the same wrong net costs once
        s.fails++;
        s.short = { n: ++s.count, ...r };
        return log(s, uid, "rubilnikni ko'tardi: qisqa tutashuv");
      }
      case "sky": {
        inRoom("dome");
        if (has(s, "freq")) return;
        const { x, y, zoom, focus } = s.sky;
        const near = Math.hypot(num(a.x, 0, SKY.w) - x, num(a.y, 0, SKY.h) - y) < 0.022 && Math.abs(num(a.z, 1, 4) / zoom - 1) < 0.13;
        if (!near || Math.abs(num(a.f, 0, 1) - focus) > 0.07) throw new RuleError("Bu yulduzlar xaritadagiga mos emas");
        mark(s, "freq");
        log(s, uid, "teleskopdan radio chastotasini topdi");
        return say(s, "orion", ORION.freq);
      }
      case "tune":
        inRoom("control");
        if (has(s, "tuned")) return;
        if (Math.abs(num(a.f, 80, 110) - FREQ) > 0.16) throw new RuleError("Faqat shovqin");
        mark(s, "tuned");
        log(s, uid, "radioni signalga sozladi");
        return say(s, "orion", ORION.tuned);
      case "morse": {
        inRoom("control");
        if (has(s, "signal")) return;
        if (!has(s, "tuned")) throw new RuleError("Avval radioda signalni toping");
        const list = (x: unknown) => (Array.isArray(x) ? x.slice(0, 12).map((v) => num(v, 0, 10_000)) : []);
        if (!signalRight(list(a.press), list(a.gaps))) {
          s.fails++;
          throw new RuleError("Signal mos kelmadi, yana tinglab ko'ring");
        }
        mark(s, "signal");
        log(s, uid, "texnik signalni qaytardi");
        return say(s, "orion", ORION.signal);
      }
      case "wheel":
        if (!has(s, "key_in")) throw new RuleError("G'ildirak qimirlamayapti, qulf yopiq");
        if (num(a.deg, 0, 720) < 170) throw new RuleError("G'ildirakni oxirigacha aylantiring");
        if (mark(s, "wheel")) log(s, uid, "g'ildirakni aylantirdi");
        return;
      case "lever":
        if (!has(s, "wheel")) throw new RuleError("Richag bloklangan, avval g'ildirakni aylantiring");
        if (num(a.v, 0, 1) < 0.85) throw new RuleError("Richagni oxirigacha torting");
        if (mark(s, "lever")) {
          log(s, uid, "eshikni ochdi");
          say(s, "orion", ORION.bye);
          finish(s, now);
        }
        return;
      case "hint": {
        const h = giveHint(s, uid);
        if (has(s, "power")) say(s, "orion", h.text, { hint: h.level, spot: h.spot });
        return;
      }
      case "vote": {
        if (!s.recovery) throw new RuleError("Hali vaqt bor");
        s.votes = [...s.votes.filter((x) => x !== uid), ...(a.on === true ? [uid] : [])];
        const team = real(s).filter((x) => !x.bot);
        if (team.filter((x) => s.votes.includes(x.id)).length * 2 > team.length) s.over = true; // somebody may have closed the app
        return;
      }
      default:
        throw new RuleError("Noto'g'ri harakat");
    }
  },

  tick(s, now) {
    if (s.over) return;
    if (now < endOf(s)) return botsHelp(s, now);
    if (s.recovery) return void (s.over = true);
    s.recovery = true;
    s.endsAt = now + RECOVERY_MS;
    s.deadline = s.seats.some((x) => x.bot) ? now + BOT_MS : s.endsAt;
    if (has(s, "power")) say(s, "orion", ORION.late);
  },

  view: viewOf,

  winners: (s) => (!s.over ? null : s.doneAt && !s.recovery ? real(s).map((x) => x.id) : []),
  score: (s) => {
    const x = s.recovery ? null : scoreOf(s);
    return x ? packScore(x) : 0;
  },
};
