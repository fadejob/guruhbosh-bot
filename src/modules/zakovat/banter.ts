/**
 * Zarda about the week's Zakovat, the most prestigious game of the week, whose title it wants more than any other.
 * One line a day at a random evening moment, and its word on the result after Monday's results. Nothing is ready-made:
 * the AI writes every line in Zarda's character from the week's real facts and one angle of the day, and a second
 * model reads it before it goes out (comicLine). When no line is good enough, Zarda says nothing that day.
 */
import { prisma } from "../../lib/infra";
import { getSettings } from "../admin/settings";
import { comicLine } from "../comedian/engine";
import { teasable } from "../comedian/jokes";
import { displayName } from "../mentions/mentions";
import { isSulking } from "../rival/rival";
import { localMidnight, weekday } from "../scheduler/plan";
import { ZAKOVAT_POINTS } from "./view";

/** What today's line is about: picked at random, so no two days sound alike. Only the angle is given, never the words. */
export const WEEK_ANGLES = [
  "boast that your bot team is already preparing and will take the Zakovat title again",
  "suspect that people are not reading the daily texts, and warn that Sunday will show it",
  "call out the named person: ask if they read today's text, dare them to come on Sunday",
  "say that the Zakovat title is the most respected thing in this group, worth more than any duel",
  "count down the days to Sunday like a threat",
  "pick on the topic of the latest text: claim you already know every answer from it",
  "mock the idea that people here call themselves 'bilimdonlar' (experts)",
  "say how much each right answer is worth and that you will take those points",
] as const;
export const SUNDAY_ANGLES = [
  "the Zakovat table is open right now: dare people to come in and spin the top",
  "call out the named person: have they played their share yet, or are they afraid",
  "boast about how fast your bot team answers compared to people",
  "remind that the table closes at midnight and you will not accept 'I had no time'",
  "say the results come on Monday at 14:00 and you have already written your victory speech",
] as const;

const pick = <T>(xs: readonly T[], rand = Math.random) => xs[Math.floor(rand() * xs.length)];
const DAYS_TO_SUNDAY: Record<string, number> = { Mon: 6, Tue: 5, Wed: 4, Thu: 3, Fri: 2, Sat: 1 };

/** Today's line. On Sunday only while the group's game is really open; in the week only once texts have been sent. */
export async function postZakovatBanter(groupId: bigint, now = new Date()): Promise<boolean> {
  const { gamesEnabled, timezone } = await getSettings(groupId);
  if (!gamesEnabled || (await isSulking(groupId))) return false;
  const day = weekday(now, timezone);
  const who = pick(await teasable(groupId));
  const person = who ? `Nomi aytilgan odam: {{u:${who.id}}} (${displayName(who)}).` : "Hech kimni nomini aytma.";
  let facts: string;
  let angle: string;
  if (day === "Sun") {
    const game = await prisma.zakovatGame.findFirst({ where: { groupId, opensAt: { lte: now }, closesAt: { gt: now } }, include: { questions: { select: { userId: true } } } });
    if (!game) return false;
    const taken = game.questions.filter((q) => q.userId !== null);
    const hoursLeft = Math.max(0, Math.round((game.closesAt.getTime() - now.getTime()) / 3_600_000));
    const left = game.questions.length - taken.length;
    const players = new Set(taken.map((q) => q.userId!.toString())).size;
    facts = `Bugun yakshanba, Zakovat ochiq. Hali ishlanmagan savollar: ${left} ta. Bugun o'ynagan odamlar soni: ${players}. Stol yarim tunda yopiladi (${hoursLeft} soat qoldi). Natijalar dushanba 14:00 da.`;
    angle = pick(SUNDAY_ANGLES.filter((a) => who || !a.includes("named person")));
  } else {
    const posts = await prisma.zakovatPost.findMany({ where: { groupId, gameId: null }, orderBy: { sentAt: "desc" }, include: { text: { select: { title: true } } } });
    if (!posts.length) return false; // nothing collected yet: nothing to talk about
    const sentToday = posts.filter((p) => p.sentAt >= localMidnight(now, timezone)).map((p) => `"${p.text.title}"`);
    facts = `Haftalik Zakovat yakshanba kuni (${DAYS_TO_SUNDAY[day]} kundan keyin) ilovada bo'ladi: Zardaning botlar jamoasi guruh a'zolariga qarshi. Bu hafta guruhga ${posts.length} ta matn yuborildi, savollar shulardan tuziladi${sentToday.length ? `; bugungisi: ${sentToday.join(", ")}` : `; oxirgisi: "${posts[0].text.title}"`}. Har to'g'ri javob ${ZAKOVAT_POINTS} ball.`;
    angle = pick(WEEK_ANGLES.filter((a) => who || !a.includes("named person")));
  }
  return comicLine(
    groupId,
    "zakovat_banter",
    `Zakovat haqida guruhga o'zing gap tashla. Zakovat haftaning eng obro'li o'yini, uning chempionligi senga hammadan ko'ra kerak. ${facts} ${person} Bugungi mavzu (inglizcha, so'zma-so'z tarjima qilma): ${angle}. Faqat shu faktlarga tayan, natija yoki son to'qima. 1-2 gap.`,
  );
}

export interface ZkOutcome {
  /** right answers of the people, and of Zarda's team */
  people: number;
  zarda: number;
  /** questions the people answered at all, of how many */
  played: number;
  total: number;
  /** the person with most right answers, if anyone got one */
  best?: { id: bigint; name: string; right: number };
}

/** How the week ended for Zarda (pure). */
export function verdictKind(o: Pick<ZkOutcome, "people" | "zarda" | "played">): "empty" | "draw" | "won" | "lost" {
  if (!o.played) return "empty";
  if (o.people === o.zarda) return "draw";
  return o.zarda > o.people ? "won" : "lost";
}

const MOOD = {
  won: "Your team won: boast without mercy, it is the title of the week. You may grudgingly mention the best person's effort.",
  lost: "Your team lost: never admit it honestly, find an absurd excuse (the spinning top, the questions leaked...) and demand revenge next Sunday. You may grudgingly name the best person.",
  draw: "It ended level: claim a draw is really your win and promise to settle it next Sunday.",
  empty: "Nobody of the people played: say they were scared and the title is yours without a fight.",
} as const;

/** Zarda's word on the result, sent right after Monday's results (which state the score themselves). */
export async function zakovatVerdict(groupId: bigint, o: ZkOutcome): Promise<boolean> {
  const kind = verdictKind(o);
  const best = o.best ? ` Odamlar ichida eng ko'p topgan: {{u:${o.best.id}}} (${o.best.name}), ${o.best.right} ta.` : "";
  return comicLine(
    groupId,
    "zakovat_verdict",
    `Haftalik Zakovat natijalari hozirgina e'lon qilindi. To'g'ri javoblar: a'zolar jamoasi ${o.people} ta, sening botlar jamoang ${o.zarda} ta.${best} Shu natijaga o'z munosabatingni bildir. Mood (English, do not translate word by word): ${MOOD[kind]} Sonlarni o'zgartirma va yangisini to'qima. 1-2 gap.`,
  );
}
