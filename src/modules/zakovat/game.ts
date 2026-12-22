/**
 * The Sunday Zakovat of a group, from the week's texts to Monday's results:
 *  - prepareGame (Saturday evening, again on Sunday if it failed): the questions from the texts sent since the last game, once
 *  - the app: zkView / zkSpin / zkAnswer; the server keeps the right answers, the clock and who drew what
 *  - announceOpen (Sunday morning) and announceZakovat (Monday 14:00): results, points, Zarda's word, then the week is deleted
 */
import { Prisma } from "@prisma/client";
import { logger, prisma } from "../../lib/infra";
import { kvSetNx } from "../../lib/kv";
import { ZK_OPEN_AT, localMidnight } from "../scheduler/plan";
import { getSettings } from "../admin/settings";
import { PlayError, type Me } from "../arcade/auth";
import { getMembers } from "../context/memory";
import { displayName, escapeHtml } from "../mentions/mentions";
import { shuffleOptions } from "../quiz/quiz";
import { botInfo, sendHtml } from "../telegram/api";
import { zakovatVerdict } from "./banter";
import { questionsFrom, type Draft, type SourceText } from "./questions";
import { gameTimes, pairUp, peopleScores, quotaFor, stateAt, zardaTeam } from "./rules";
import { QUESTION_MS, READ_MS, ZAKOVAT_POINTS, hopsBetween, nextFree, spinMs, type ZkBrief, type ZkQuestion, type ZkView } from "./view";

/** An answer may arrive this late, for the network. */
const GRACE_MS = 3000;
export const zakovatStart = (gid: bigint | string) => `z${String(gid).replace("-", "")}`;
const appUrl = async (groupId: bigint) => `https://t.me/${(await botInfo()).username}?startapp=${zakovatStart(groupId)}`;

/** The game of this week, if it was made: the one not yet announced and deleted. */
const currentGame = (groupId: bigint) => prisma.zakovatGame.findFirst({ where: { groupId }, orderBy: { opensAt: "desc" } });

// ---- the questions, once a week ----

/** Make the coming Sunday's game from the texts collected since the last one. Never twice: a game already made stays as it is. */
export async function prepareGame(groupId: bigint, now = new Date()): Promise<boolean> {
  const { timezone } = await getSettings(groupId);
  const times = gameTimes(now, timezone);
  if (now >= times.closesAt) return false;
  if (await prisma.zakovatGame.findUnique({ where: { groupId_opensAt: { groupId, opensAt: times.opensAt } } })) return false; // the questions are already there
  const posts = await prisma.zakovatPost.findMany({ where: { groupId, gameId: null, sentAt: { lt: times.opensAt } }, orderBy: { sentAt: "asc" }, include: { text: true } });
  if (!posts.length) return false;

  const drafts: Draft[] = [];
  for (const part of pairUp(posts.map((p) => p.text))) drafts.push(...(await questionsFrom(part.texts as SourceText[], part.questions)));
  if (!drafts.length) {
    logger.warn({ groupId: groupId.toString() }, "zakovat: no questions could be made");
    return false;
  }
  drafts.sort(() => Math.random() - 0.5); // sectors in no particular order
  const members = Math.max(1, (await getMembers(groupId)).length);
  try {
    await prisma.$transaction(async (tx) => {
      const game = await tx.zakovatGame.create({ data: { groupId, ...times, members, quota: quotaFor(drafts.length, members) } });
      await tx.zakovatQuestion.createMany({
        data: drafts.map((d, i) => {
          const { options, correct } = shuffleOptions(d.options, 0);
          return { gameId: game.id, n: i + 1, question: d.question, options, correct, explanation: d.explanation || null, textKeys: d.textKeys };
        }),
      });
      await tx.zakovatPost.updateMany({ where: { id: { in: posts.map((p) => p.id) } }, data: { gameId: game.id } });
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return false; // made by another run meanwhile
    throw e;
  }
  logger.info({ groupId: groupId.toString(), questions: drafts.length, texts: posts.length }, "zakovat game ready");
  return true;
}

// ---- the app ----

type QuestionRow = { n: number; question: string; options: string[]; userId: bigint | null; takenAt: Date | null; choice: number | null };
const live = (q: { takenAt: Date | null }, now: number) => !!q.takenAt && now < q.takenAt.getTime() + QUESTION_MS + GRACE_MS;

function asked(q: QuestionRow, now: number, stopAt = q.n): ZkQuestion {
  const startedAt = q.takenAt!.getTime();
  return { n: q.n, stopAt, question: q.question, startedAt, options: now >= startedAt + READ_MS ? q.options : null, choice: q.choice };
}

export async function zkView(me: Me, now = new Date()): Promise<ZkView> {
  const groupId = BigInt(me.gid);
  const uid = BigInt(me.uid);
  const game = await currentGame(groupId);
  const t = now.getTime();
  if (!game || game.status === "announced") {
    const { timezone } = await getSettings(groupId);
    const sunday = gameTimes(now, timezone);
    const next = t >= sunday.opensAt.getTime() ? gameTimes(new Date(sunday.closesAt.getTime() + 3600_000), timezone) : sunday; // no game this Sunday: the next one
    const texts = await prisma.zakovatPost.count({ where: { groupId, gameId: null } });
    return { state: "soon", opensAt: +next.opensAt, closesAt: +next.closesAt, resultsAt: +next.resultsAt, texts, total: 0, taken: [], mine: [], quota: 0, members: 0, current: null, now: t };
  }
  const qs = await prisma.zakovatQuestion.findMany({ where: { gameId: game.id }, orderBy: { n: "asc" } });
  const state = stateAt(game, now);
  const mine = qs.filter((q) => q.userId === uid);
  const running = state === "open" ? mine.find((q) => q.choice === null && live(q, t)) : undefined;
  return {
    state,
    opensAt: +game.opensAt,
    closesAt: +game.closesAt,
    resultsAt: +game.resultsAt,
    texts: await prisma.zakovatPost.count({ where: { groupId, gameId: game.id } }),
    total: state === "soon" ? 0 : qs.length,
    taken: state === "soon" ? [] : qs.filter((q) => q.userId !== null).map((q) => q.n),
    mine: mine.map((q) => q.n),
    quota: game.quota,
    members: game.members,
    current: running ? asked(running, t) : null,
    now: t,
  };
}

/** Push the spinning top: the arrow stops on any sector; from a played one it moves on clockwise to the first free one. */
export async function zkSpin(me: Me, now = new Date()): Promise<ZkView> {
  const groupId = BigInt(me.gid);
  const uid = BigInt(me.uid);
  const game = await currentGame(groupId);
  if (!game || game.status === "announced" || stateAt(game, now) !== "open") throw new PlayError("Zakovat hozir yopiq");
  const t = now.getTime();
  for (let attempt = 0; attempt < 6; attempt++) {
    const qs = await prisma.zakovatQuestion.findMany({ where: { gameId: game.id }, select: { n: true, userId: true, takenAt: true, choice: true } });
    const mine = qs.filter((q) => q.userId === uid);
    if (mine.some((q) => q.choice === null && live(q, t))) throw new PlayError("Avval ochiq savolingizni tugating");
    if (mine.length >= game.quota) throw new PlayError("Ulushingizni ishlab bo'ldingiz");
    const stopAt = 1 + Math.floor(Math.random() * qs.length);
    const n = nextFree(stopAt, qs.length, new Set(qs.filter((q) => q.userId !== null).map((q) => q.n)));
    if (n === null) throw new PlayError("Hamma savollar o'ynaldi");
    const takenAt = new Date(t + spinMs(hopsBetween(stopAt, n, qs.length)));
    const got = await prisma.zakovatQuestion.updateMany({ where: { gameId: game.id, n, userId: null }, data: { userId: uid, takenAt } });
    if (!got.count) continue; // someone else drew it this very moment
    const view = await zkView(me, now);
    const q = await prisma.zakovatQuestion.findUniqueOrThrow({ where: { gameId_n: { gameId: game.id, n } } });
    return { ...view, current: asked(q, t, stopAt) };
  }
  throw new PlayError("Stol band, yana bir bor aylantiring");
}

/** An answer, only within the question's 25 seconds of options. The right answer is never sent back. */
export async function zkAnswer(me: Me, choice: number, now = new Date()): Promise<ZkView> {
  if (!Number.isInteger(choice) || choice < 0 || choice > 3) throw new PlayError("Variant noto'g'ri");
  const game = await currentGame(BigInt(me.gid));
  if (!game || stateAt(game, now) === "soon") throw new PlayError("Zakovat hozir yopiq");
  const t = now.getTime();
  const q = (await prisma.zakovatQuestion.findMany({ where: { gameId: game.id, userId: BigInt(me.uid), choice: null } })).find((x) => live(x, t));
  if (!q) throw new PlayError("Bu savolning vaqti tugagan");
  if (t < q.takenAt!.getTime() + READ_MS) throw new PlayError("Variantlar hali ochilmagan");
  await prisma.zakovatQuestion.updateMany({ where: { id: q.id, choice: null }, data: { choice, answeredAt: now } });
  const view = await zkView(me, now);
  return { ...view, current: asked({ ...q, choice }, t) };
}

/** What the menu shows. */
export async function zkBrief(me: Me, now = new Date()): Promise<ZkBrief> {
  const v = await zkView(me, now);
  return { state: v.state, left: v.state === "open" ? Math.min(Math.max(0, v.quota - v.mine.length), v.total - v.taken.length) : 0, texts: v.texts, opensAt: v.opensAt, resultsAt: v.resultsAt };
}

// ---- the group ----

/** Sunday from 9:00 (or as soon as the questions are there): the table is open. Said once per game. */
export async function announceOpen(groupId: bigint, now = new Date()): Promise<boolean> {
  const game = await currentGame(groupId);
  if (!game || game.status !== "ready" || stateAt(game, now) !== "open") return false;
  const { timezone } = await getSettings(groupId);
  const hour = (now.getTime() - localMidnight(now, timezone).getTime()) / 3600_000;
  if (hour < ZK_OPEN_AT || hour >= 22 || !(await kvSetNx(`zk:opened:${game.id}`, "1", 3 * 86400))) return false;
  const total = await prisma.zakovatQuestion.count({ where: { gameId: game.id } });
  await sendHtml(
    groupId,
    `🧠 <b>Zakovat ochildi!</b>\n\nBu haftaning matnlaridan <b>${total} ta savol</b> tayyor. Har biringizga <b>${game.quota} tadan</b>. Pirildoqni aylantiring, savol 20 soniya o'qiladi, keyin 25 soniya variantlar.\n\nQarshingizda Zardaning botlar jamoasi. Stol bugun soat 24:00 da yopiladi, natijalar dushanba 14:00 da. Har to'g'ri javob ${ZAKOVAT_POINTS} ball.`,
    { keyboard: [[{ text: "🧠 Zakovatga kirish", url: await appUrl(groupId) }]], plainForLog: "[zakovat] o'yin ochildi" },
  );
  return true;
}

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** The results message (pure). */
export function resultsHtml(o: {
  people: number;
  zarda: number;
  total: number;
  played: number;
  players: number;
  rows: { name: string; right: number; played: number }[];
  answers: { n: number; question: string; answer: string }[];
}): string {
  const head = o.people > o.zarda ? "🏆 G'olib: <b>bilimdonlar!</b>" : o.people < o.zarda ? "😈 G'olib: <b>Zarda jamoasi</b>" : "🤝 <b>Durang</b>";
  const rows = o.rows.length
    ? o.rows.slice(0, 15).map((r, i) => `${i + 1}. ${r.name}: ${r.right}/${r.played}${r.right ? `, +${r.right * ZAKOVAT_POINTS} ball` : ""}`).join("\n")
    : "Bu hafta hech kim o'ynamadi.";
  let html = `🧠 <b>Zakovat natijalari</b>\n\nBilimdonlar <b>${o.people}</b> : <b>${o.zarda}</b> Zarda jamoasi\n${head}\n${o.total} ta savoldan ${o.played} tasi ishlandi, ${o.players} kishi o'ynadi.\n\n<b>O'yinchilar</b>\n${rows}\n\n<b>To'g'ri javoblar</b>`;
  for (const a of o.answers) {
    const line = `\n${a.n}. ${escapeHtml(cut(a.question, 110))} <b>${escapeHtml(a.answer)}</b>`;
    if (html.length + line.length > 3900) {
      html += "\n…";
      break;
    }
    html += line;
  }
  return html;
}

/** Monday 14:00: the answers, the score against Zarda's team, 23 points per right answer, Zarda's word; then the week is deleted. */
export async function announceZakovat(groupId: bigint, now = new Date()): Promise<boolean> {
  const game = await currentGame(groupId);
  if (!game || game.status !== "ready" || now < game.closesAt) return false;
  if (!(await prisma.zakovatGame.updateMany({ where: { id: game.id, status: "ready" }, data: { status: "announced" } })).count) return false; // claimed once
  try {
    const qs = await prisma.zakovatQuestion.findMany({ where: { gameId: game.id }, orderBy: { n: "asc" } });
    const scores = peopleScores(qs);
    const people = scores.reduce((s, r) => s + r.right, 0);
    const team = zardaTeam(qs.length, game.members, Number(game.id % 2147483647n));
    const zarda = team.right.filter(Boolean).length;
    const users = await prisma.user.findMany({ where: { id: { in: scores.map((r) => r.userId) } } });
    const name = (id: bigint) => {
      const u = users.find((x) => x.id === id);
      return u ? displayName(u) : "?";
    };
    const won = scores.filter((r) => r.right > 0);
    if (won.length)
      await prisma.gameResult.createMany({
        data: won.map((r) => ({ groupId, userId: r.userId, game: "zakovat", points: r.right * ZAKOVAT_POINTS, won: people > zarda, rival: null, runKey: `zk:${game.id}` })),
        skipDuplicates: true,
      });
    await sendHtml(
      groupId,
      resultsHtml({
        people,
        zarda,
        total: qs.length,
        played: qs.filter((q) => q.userId !== null).length,
        players: scores.length,
        rows: scores.map((r) => ({ name: escapeHtml(name(r.userId)), right: r.right, played: r.played })),
        answers: qs.map((q) => ({ n: q.n, question: q.question, answer: q.options[q.correct] })),
      }),
      { plainForLog: `[zakovat] natija ${people}:${zarda}` },
    );
    const best = won[0];
    await zakovatVerdict(groupId, { people, zarda, played: qs.filter((q) => q.userId !== null).length, total: qs.length, best: best && { id: best.userId, name: name(best.userId), right: best.right } }).catch((e) =>
      logger.warn({ e: (e as Error).message }, "zakovat verdict failed"),
    );
  } catch (e) {
    await prisma.zakovatGame.update({ where: { id: game.id }, data: { status: "ready" } }); // nothing was said: try again
    throw e;
  }
  await cleanUp(groupId, game.id);
  return true;
}

/**
 * The week is over: its questions go, and so do its texts once every group has had them in a game.
 * The post rows stay as the mark that a text was sent to this group (they hold no text).
 */
async function cleanUp(groupId: bigint, gameId: bigint) {
  const used = await prisma.zakovatPost.findMany({ where: { groupId, gameId }, select: { textId: true } });
  await prisma.zakovatGame.delete({ where: { id: gameId } });
  const groups = await prisma.group.count({ where: { isActive: true } });
  for (const { textId } of used) {
    const played = await prisma.zakovatPost.count({ where: { textId, gameId: { not: null } } });
    if (played >= groups) await prisma.zakovatText.delete({ where: { id: textId } }).catch(() => undefined);
  }
}
