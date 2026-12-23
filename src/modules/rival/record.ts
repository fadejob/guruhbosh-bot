/** The bot's own account with every person, counted only from finished games in `game_results`. */
import { prisma } from "../../lib/infra";

/** How a game ended for the bot: 1 = it won, -1 = the person beat it, 0 = a draw. */
export type Outcome = 1 | 0 | -1;

export const GAME_NAMES: Record<string, string> = {
  uno: "UNO", mafia: "Mafiya", trail: "Xodilka", checkers: "Shashka", checkers_ai: "Shashka", xo: "X-O", xo_ai: "X-O", xo_duel: "X-O", duel: "Sakrash dueli", jump: "Sakrash", pong: "Ping-pong", zakovat: "Zakovat", detective: "Detektiv", escape: "Escape Room",
};

export interface Account {
  won: number;
  lost: number;
  drawn: number;
  /** games lost to this person in a row, counted back from the last one */
  streak: number;
  last: { game: string; outcome: Outcome } | null;
}

/** `rows` = newest first (pure). */
export function accountOf(counts: { won: number; lost: number; drawn: number }, rows: { game: string; rival: number | null }[]): Account {
  const other = rows.findIndex((r) => r.rival !== -1);
  return { ...counts, streak: other < 0 ? rows.length : other, last: rows[0] ? { game: rows[0].game, outcome: rows[0].rival as Outcome } : null };
}

export async function account(groupId: bigint, userId: bigint): Promise<Account> {
  const where = { groupId, userId, rival: { not: null } };
  const [sums, rows] = await Promise.all([
    prisma.gameResult.groupBy({ by: ["rival"], where, _count: { _all: true } }),
    prisma.gameResult.findMany({ where, orderBy: { id: "desc" }, take: 20, select: { game: true, rival: true } }),
  ]);
  const of = (o: Outcome) => sums.find((s) => s.rival === o)?._count._all ?? 0;
  return accountOf({ won: of(1), lost: of(-1), drawn: of(0) }, rows);
}

/** One line under a message; empty before the first game (pure). `name` is already HTML. */
export const tallyHtml = (a: Account, name: string): string =>
  a.won + a.lost + a.drawn ? `📊 Hisob: men ${a.won}, ${name} ${a.lost}${a.drawn ? `, durang ${a.drawn}` : ""}` : "";

/** The same account for the AI, so that it never has to invent a score (pure). */
export function accountText(a: Account, name: string, afraid = false): string {
  if (!a.last) return `${name} bilan hali birorta o'yin o'ynamagansan, hisob yo'q.`;
  const last = a.last.outcome > 0 ? "sen yutgansan" : a.last.outcome < 0 ? `${name} yutgan` : "durang bo'lgan";
  return `${name} bilan haqiqiy hisob: sen ${a.won} marta yutgansan, u ${a.lost} marta, durang ${a.drawn}. Oxirgi o'yin ${GAME_NAMES[a.last.game] ?? a.last.game}: ${last}.${a.streak > 1 ? ` U seni ketma-ket ${a.streak} marta yutdi, alaming ichingda.` : ""}${afraid ? ` Hozir ${name} bilan o'ynashdan qo'rqyapsan va bir necha kun chiqmaysan, lekin qo'rqqaningni tan olmay, bahona topasan.` : ""}`;
}

interface Played {
  game: string;
  won: boolean;
  score: number;
  rival: number | null;
  runKey: string;
  user: { firstName: string };
}
/** The latest games as one sentence each, newest first (pure). */
export function gamesText(rows: Played[], max = 6): string {
  const runs = new Map<string, Played[]>();
  for (const r of rows) runs.set(r.runKey, [...(runs.get(r.runKey) ?? []), r]);
  return [...runs.values()]
    .slice(0, max)
    .map((run) => {
      const title = GAME_NAMES[run[0].game] ?? run[0].game;
      const names = (list: Played[]) => list.map((r) => r.user.firstName).join(", ");
      const rest = run.filter((r) => !r.won);
      if (run.length === 1) {
        const [r] = run;
        const end = r.rival === null ? `${r.score} ball yig'di` : r.rival > 0 ? "senga yutqazdi" : r.rival < 0 ? "seni yutdi" : "sen bilan durang qildi";
        return `${title}: ${r.user.firstName} ${end}`;
      }
      return rest.length === run.length ? `${title}: ${names(run)} orasida ${run[0].rival === 1 ? "sen yutding" : "durang"}` : `${title}: ${names(run.filter((r) => r.won))} yutdi${rest.length ? `, ${names(rest)} yutqazdi` : ""}`;
    })
    .join("; ");
}
/** Everything played in the group in the last day: the rival keeps an eye on all of it. */
export async function latestGames(groupId: bigint): Promise<string> {
  const rows = await prisma.gameResult.findMany({
    where: { groupId, createdAt: { gte: new Date(Date.now() - 864e5) } },
    orderBy: { id: "desc" },
    take: 24,
    select: { game: true, won: true, score: true, rival: true, runKey: true, user: { select: { firstName: true } } },
  });
  return gamesText(rows);
}
