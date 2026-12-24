/** "Reyting", "Azizning natijasi", "mening UNO hisobim": what is asked for in the chat is shown in the chat, counted like in the app. */
import { prisma } from "../../lib/infra";
import { fold } from "../../lib/uzbek";
import { board, type BoardRow } from "../arcade/scores";
import { GAME_NAMES } from "./record";
import { namedMembers } from "../comedian/intents";
import { escapeHtml, type MemberRef } from "../mentions/mentions";
import { getMembers } from "../context/memory";
import { sendHtml } from "../telegram/api";

const GAME_WORDS: [RegExp, string][] = [
  [/\bx\s*(?:va|-|bilan)?\s*[o0](?:ga|da|ni|dan|dagi|ning)?\b|\bkrestik\w*/, "xo"],
  [/\bsha[sx]?shka\w*|\bshaska\w*/, "checkers"],
  [/\bsakrash\w*\s+duel\w*/, "duel"],
  [/\bsakrash\w*/, "jump"],
  [/\bping\W*pong\w*|\bpong\w*|\btennis\w*/, "pong"],
  [/\buno\w*/, "uno"],
  [/\bxodilka\w*|\bxodilla\w*/, "trail"],
  [/\bmafi(?:ya|a)\w*/, "mafia"],
  [/\bdete[kc]tiv\w*/, "detective"],
  [/\bes[kc](?:eyp|ape)\w*(?:\s+rum\w*|\s+room\w*)?|\bkvest\w*|\bqutb\w*/, "escape"],
  [/\bzakovat\w*/, "zakovat"],
];
/** The game a text names, and the words that name it (pure). */
export function gameWordIn(text: string): { game: string; word: string } | null {
  const f = fold(text);
  for (const [re, game] of GAME_WORDS) {
    const m = re.exec(f);
    if (m) return { game, word: m[0] };
  }
  return null;
}

export interface ResultsWish {
  game?: string;
  period: "all" | "day";
  /** the asker's own results */
  self: boolean;
  /** the whole group, whoever is named */
  group: boolean;
  /** said so clearly that it needs no name of the bot */
  plain: boolean;
}

const KEY = /^(?:reyting|natija|xisob|statistika|rekord|ball|ochko|yutuq|jadval)(?:lar)?(?:im|m|ing|ng|i|si|imiz|miz|imni|mni|ingni|ngni|ini|sini|imizni|mizni|ni|da)?$|^top\d*$|^umumiy(?:ni|da)?$/;
const MINE = /^(?:(?:reyting|natija|xisob|statistika|rekord|ball|ochko|yutuq)(?:lar)?(?:im|m|imiz|imni|mni|imizni)|men|meni|mani|mening|mening|manga|menga|ozim|ozimni|ozimning|nechanchiman|nechinchiman)$/;
const GROUP = /^(?:reyting(?:ni|i)?|guru[xh]\w*|gruppa\w*|xamma\w*|barcha\w*|jadval\w*|top\d*|birinchi\w*|lider\w*|kuchli\w*)$/;
const ASK = /^(?:korsat\w*|chiqar\w*|ber|bering|bervor|tashla\w*|yubor\w*|ayt|aytchi|aytib|och|kerak|[qk]ani|[qk]ancha|[qk]anaqa|[qk]anday|necha|nechta|nechi|nechchi|kim|kimda|kimning|bormi|korsam|koray|koraylik|koraychi|korsak|boladi|bolar|xozir)$/;
const FILL = /^(?:zarda|bot|botjon|va|bilan|ham|xam|bir|shu|bu|endi|umumiy|umumiyni|oyin|oyinlar|oyinda|oyinlarda|oyini|oyinidagi|oyinidan|boyicha|bugun|bugungi|kunlik|kecha|xozirgi|iltimos|nechanchi|nechinchi|orinda|orindaman|orin|eng|kop|yutgan|yutdim|yutganman|yutdi|marta|oldinda|birinchi|qilib|menga|manga|bizga|bizning|ozi|duel|duelda|duellar|xop|mayli|ey|ku|chi|dagi|ga|ni|da|ning|lar|reytingda|xisobda|xammasi|guruxga|gruppaga|guruxda|osha|ana|deb|a|e)$/;
const WHO_LEADS = /\bkim(?:lar)?\s+(?:oldinda|birinchi(?:\s+orinda)?|eng\s+kop\s+yut\w*|kop\s+yut\w*|lider)\b/;
const HOW_MANY = /\b(?:nech(?:a|ta|i|chi|ta marta|a marta)\s*(?:marta\s+)?(?:yut\w*|ball\w*|ochko\w*)|nech[ai]nchi\s+orin\w*|nech[ai]nchiman)\b/;
const ELSE = /\b(?:futbol|pubg|dota|fifa|imtixon\w*|karta\w*|raqam\w*|analiz\w*|bank\w*|telefon\w*|shaxmat|oqish\w*|maktab\w*|kvartira\w*|gaz|svet|suv|pul\w*|dars\w*|valyuta|dollar)\b/;

/** Talk about who beats whom: only then the score is worth a word (pure). */
export const aboutScore = (text: string): boolean => /\b(?:xisob(?!la)|reyting|natija|umumiy|yut(?!uq)|golib|oldinda|durang|qasos|revansh|galaba|ochko|gir+om)\w*/.test(fold(text));
const PROVE = /\b(?:korsat|isbot|[qk]ani|korsa|koray|chiqar|tashla)\w*/;

/** What results a message asks for (pure). `names` = folded words that name members of the group, `under` = the bot's line it replies to. */
export function resultsRequest(text: string, names: ReadonlySet<string> = new Set(), under = ""): ResultsWish | null {
  const w0 = fold(text).match(/[a-z0-9]+/g) ?? [];
  // "ko'rsat menga", "isbotla shuni" under the bot's own word about the score
  if (/\b(?:xisob|umumiy|reyting)/.test(fold(under)) && w0.length <= 6 && PROVE.test(fold(text)) && w0.every((w) => PROVE.test(w) || KEY.test(w) || MINE.test(w) || ASK.test(w) || FILL.test(w) || /^(?:shuni|buni|uni|sen|qaniydi)$/.test(w)))
    return { game: gameWordIn(text)?.game, period: "all", self: !w0.some((w) => GROUP.test(w)), group: w0.some((w) => GROUP.test(w)), plain: false };
  const f = fold(text).replace(/@\w+/g, " ");
  if (ELSE.test(f)) return null;
  const game = gameWordIn(text);
  const words = (game ? f.replace(game.word, " ") : f).match(/[a-z0-9]+/g) ?? [];
  const keys = words.filter((w) => KEY.test(w));
  const leads = WHO_LEADS.test(f) || HOW_MANY.test(f);
  if ((!keys.length && !leads) || words.length > 12) return null;
  const known = words.every((w) => KEY.test(w) || MINE.test(w) || GROUP.test(w) || ASK.test(w) || FILL.test(w) || names.has(w));
  if (!known) return null;
  const only = keys.length > 0 && keys.every((w) => /^umumiy/.test(w));
  const asks = words.some((w) => ASK.test(w));
  if (only && !asks) return null; // "umumiy" alone says nothing
  return {
    game: game?.game,
    period: /\bbugun/.test(f) ? "day" : "all",
    self: words.some((w) => MINE.test(w)),
    group: words.some((w) => GROUP.test(w)) || WHO_LEADS.test(f),
    plain: leads || keys.some((w) => /^(?:reyting|natija|statistika|rekord)/.test(w)),
  };
}

const MEDALS = ["🥇", "🥈", "🥉"];
/** Games that are ranked by the best run, not by points. */
const byRecord = (game?: string) => game === "jump" || game === "pong";
const family = (game: string) => (game === "checkers" || game === "xo" ? [game, `${game}_ai`, `${game}_duel`] : [game]);
const title = (game?: string) => (game ? (GAME_NAMES[game] ?? game) : "Umumiy");
const unit = (game?: string) => (game === "pong" ? "zarba" : "ball");

/** The group's table (pure). */
export function boardHtml(rows: BoardRow[], o: { game?: string; period: "all" | "day"; asker?: string }): string {
  const head = `🏆 <b>Guruh reytingi</b>\n${title(o.game)}, ${o.period === "day" ? "bugun" : "hamma vaqt"}`;
  const list = rows.filter((r) => r.value > 0 || r.wins > 0);
  if (!list.length) return `${head}\n\nHali hech kim ${o.period === "day" ? "bugun " : ""}o'ynamagan. Birinchi bo'l.`;
  const line = (r: BoardRow, i: number) => `${MEDALS[i] ?? `${i + 1}.`} <b>${escapeHtml(r.name)}</b>: ${r.value} ${unit(o.game)}\n<i>${escapeHtml(r.note ?? (o.game === "jump" ? `${r.games} o'yin` : `${r.wins} yutuq, ${r.games} o'yin`))}</i>`;
  const mine = list.findIndex((r) => r.id === o.asker);
  const below = mine >= 10 ? `\n\n…\n${line(list[mine], mine)}` : "";
  return `${head}\n\n${list.slice(0, 10).map(line).join("\n")}${below}`;
}

export interface GameSum {
  game: string;
  games: number;
  wins: number;
  points: number;
  best: number;
}
export interface PersonSum {
  name: string;
  rank: number;
  of: number;
  games: GameSum[];
  /** finished games against the bot itself: the person's wins, the bot's, draws */
  versus: [number, number, number];
}
/** One person's results (pure). */
export function personHtml(p: PersonSum, o: { game?: string; period: "all" | "day" }): string {
  const head = `📊 <b>${escapeHtml(p.name)}</b>\n${title(o.game)}, ${o.period === "day" ? "bugun" : "hamma vaqt"}`;
  if (!p.games.length) return `${head}\n\nHali ${o.game ? "bu o'yinni" : "birorta o'yin"} o'ynamagan.`;
  const sum = (k: "games" | "wins" | "points") => p.games.reduce((s, g) => s + g[k], 0);
  const games = sum("games");
  const wins = sum("wins");
  const best = byRecord(o.game) ? Math.max(...p.games.map((g) => g.best)) : 0;
  const lines = [
    ...(p.rank ? [`Reytingda: <b>${p.rank}-o'rin</b> (${p.of} kishidan)`] : []),
    ...(best ? [`Rekord: <b>${best} ${unit(o.game)}</b>`] : []),
    `Ball: <b>${sum("points")}</b>`,
    ...(o.game === "jump" ? [`O'yin: <b>${games}</b>`] : [`Yutuq: <b>${wins}</b>, o'yin: <b>${games}</b> (${Math.round((100 * wins) / games)}%)`]),
  ];
  const [won, lost, drawn] = p.versus;
  if (won + lost + drawn) lines.push(`Zardaga qarshi: <b>${won}:${lost}</b>${drawn ? `, durang ${drawn}` : ""}`);
  const each = o.game ? "" : `\n\n<b>O'yinlar</b>\n${p.games.map((g) => (byRecord(g.game) ? `${title(g.game)}: rekord ${g.best} ${unit(g.game)}, ${g.games} o'yin` : `${title(g.game)}: ${g.wins} yutuq, ${g.games} o'yin, ${g.points} ball`)).join("\n")}`;
  return `${head}\n\n${lines.join("\n")}${each}`;
}

async function personSum(groupId: bigint, m: MemberRef, rows: BoardRow[], wish: ResultsWish, since?: Date): Promise<PersonSum> {
  const where = { groupId, userId: m.id, ...(wish.game ? { game: { in: family(wish.game) } } : {}), ...(since ? { createdAt: { gte: since } } : {}) };
  const [all, won, met] = await Promise.all([
    prisma.gameResult.groupBy({ by: ["game"], where, _sum: { points: true }, _max: { score: true }, _count: { _all: true } }),
    prisma.gameResult.groupBy({ by: ["game"], where: { ...where, won: true }, _count: { _all: true } }),
    prisma.gameResult.groupBy({ by: ["rival"], where: { ...where, rival: { not: null } }, _count: { _all: true } }),
  ]);
  const games = new Map<string, GameSum>();
  for (const r of all) {
    const game = r.game.replace(/_(?:ai|duel)$/, "");
    const g = games.get(game) ?? { game, games: 0, wins: 0, points: 0, best: 0 };
    g.games += r._count._all;
    g.wins += won.find((w) => w.game === r.game)?._count._all ?? 0;
    g.points += r._sum.points ?? 0;
    g.best = Math.max(g.best, r._max.score ?? 0);
    games.set(game, g);
  }
  const against = (o: number) => met.find((x) => x.rival === o)?._count._all ?? 0;
  const list = rows.filter((r) => r.value > 0 || r.wins > 0);
  const at = list.findIndex((r) => r.id === m.id.toString());
  return { name: m.firstName, rank: wish.game === "escape" ? 0 : at + 1, of: list.length, games: [...games.values()].sort((a, b) => b.points - a.points || b.games - a.games), versus: [against(-1), against(1), against(0)] };
}

/** Letters people decorate their names with: "𝓓𝓸𝓷𝓲𝔂𝓸𝓻" and "ꝀɇnɉȺŧøɏ" are read as plain ones, so that a typed name finds them (pure). */
const STROKED: Record<string, string> = { ꝁ: "k", ɇ: "e", ɉ: "j", ⱥ: "a", ŧ: "t", ø: "o", ɏ: "y", ƀ: "b", đ: "d", ǥ: "g", ħ: "h", ɨ: "i", ł: "l", ᵽ: "p", ɍ: "r", ʉ: "u", ƶ: "z", ȼ: "c" };
export const plainName = (name: string): string =>
  [...name.normalize("NFKC").toLowerCase()].map((c) => STROKED[c] ?? c).join("").normalize("NFD").replace(/[\u0300-\u036f\u115f\u1160\u3164]/g, "").replace(/[^\p{L}\p{N}\s'‘’ʻʼ]/gu, " ").trim();

/** Answer a request for results; false = the message asks for something else. */
export async function showResults(groupId: bigint, o: { askedBy: bigint; text: string; direct: boolean; under?: string; tagged?: bigint[]; repliedTo?: bigint; replyTo: number; may: () => Promise<boolean> }): Promise<boolean> {
  if (!resultsRequest(o.text, ANY, o.under)) return false; // no database for ordinary talk
  const members = await getMembers(groupId);
  const typed = members.map((m) => ({ ...m, firstName: plainName(m.firstName), lastName: m.lastName && plainName(m.lastName) }));
  const found = new Set(namedMembers(o.text, typed).map((m) => m.id));
  const isNamed = (m: MemberRef) => o.tagged?.includes(m.id) || found.has(m.id);
  const named = members.filter(isNamed);
  const known = typed.filter(isNamed);
  const names = new Set((fold(o.text).match(/[a-z0-9]+/g) ?? []).filter((w) => known.some((m) => namedMembers(w, [m]).length)));
  for (const m of known) for (const w of fold(`${m.firstName} ${m.lastName ?? ""}`).match(/[a-z0-9]+/g) ?? []) names.add(w);
  const wish = resultsRequest(o.text, names, o.under);
  if (!wish || (!o.direct && !wish.plain) || !(await o.may())) return false;
  const theirs = !named.length && !wish.self && !wish.group && o.repliedTo ? members.filter((m) => m.id === o.repliedTo) : [];
  const people = named.length ? named.slice(0, 3) : theirs.length ? theirs : wish.self ? members.filter((m) => m.id === o.askedBy) : [];
  const rows = await board(groupId.toString(), wish.game ?? "all", wish.period);
  const since = wish.period === "day" ? dayStart() : undefined;
  const html = people.length
    ? (await Promise.all(people.map((m) => personSum(groupId, m, rows, wish, since)))).map((p) => personHtml(p, wish)).join("\n\n")
    : boardHtml(rows, { ...wish, asker: o.askedBy.toString() });
  await sendHtml(groupId, html, { replyTo: o.replyTo, plainForLog: "[natijalar jadvali]" });
  return true;
}
/** Stands for "any word may be a name": the cheap first look at a message. */
const ANY: ReadonlySet<string> = Object.assign(new Set<string>(), { has: () => true });
/** Midnight in Tashkent, where the app's day starts too. */
const dayStart = () => new Date(Math.floor((Date.now() + 5 * 3600_000) / 864e5) * 864e5 - 5 * 3600_000);
