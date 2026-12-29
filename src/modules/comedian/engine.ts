/**
 * Comedian engine: decides whether/how to react and produces the text.
 * Ordinary answers see only the message itself; jokes and the bot's own messages also get the group's memory.
 */
import { prisma, logger } from "../../lib/infra";
import { ANSWER_ONLY, IDEA_FIRST, leaksExample, personaMessages, talkMessages } from "../ai/persona";
import { aiBanter, aiFirstOf, LineOptions, LineScores } from "../ai/schemas";
import { aiAvailable, useGemini, useGroq } from "../ai/mistral";
import { env } from "../../lib/env";
import { buildContext, contextPrompt, formatTranscript, realPeopleText, talkContext, type GroupContext } from "../context/memory";
import { renderMentions, normalizeAiMentions, escapeHtml, displayName, membersForPrompt } from "../mentions/mentions";
import { isOutputSafe, isRepeat, textHash, maskProfanity, humanize } from "../moderation/moderation";
import { getSettings } from "../admin/settings";
import { FEELINGS, HINTS, pickFeeling, SAFE_LINES, situation, treatment } from "../emotion/emotion";
import { SULKING, WALK_OUTS } from "../rival/lines";
import { account, accountText, latestGames } from "../rival/record";
import { groupWords, roughEnough, roughIn, rudeWord } from "../rival/rude";
import { bringsScore, howToPlay, saidAlready, scoreMatters } from "./sense";
import { SULK_MIN, endSulk, isSulking, nextOf, startSulk } from "../rival/rival";
import { botInfo, sendHtml, typing } from "../telegram/api";
import { kvGet, kvSet, kvSetNx } from "../../lib/kv";
import { slipsIn } from "../../lib/uzbek";
import { wantsAnswer } from "./heed";
import { judgeAbuse, offenceNote, recordOffence } from "../moderation/abuse";

async function logInteraction(
  groupId: bigint,
  kind: string,
  meta: { model: string; promptTokens: number; completionTokens: number; latencyMs: number } | null,
  output: string | null,
  error?: string,
) {
  await prisma.aiInteraction
    .create({
      data: {
        groupId,
        kind,
        model: meta?.model ?? "unknown",
        promptTokens: meta?.promptTokens ?? 0,
        completionTokens: meta?.completionTokens ?? 0,
        latencyMs: meta?.latencyMs ?? 0,
        output,
        textHash: output ? textHash(output) : null,
        success: !error,
        error: error?.slice(0, 500),
      },
    })
    .catch((e) => logger.warn({ e: e.message }, "log interaction failed"));
}

/** Deliver an AI line to the group: mention rendering, safety, repetition guard. */
export async function deliver(groupId: bigint, ctx: Pick<GroupContext, "members" | "recentJokes">, aiText: string, kind: string, replyTo?: number, meta?: Parameters<typeof logInteraction>[2], footer?: () => Promise<string>) {
  const normalized = maskProfanity(normalizeAiMentions(humanize(aiText, ctx.recentJokes), ctx.members));
  if (!isOutputSafe(normalized)) {
    await logInteraction(groupId, kind, meta ?? null, normalized, "unsafe output blocked");
    return false;
  }
  if (await isRepeat(groupId, normalized)) {
    await logInteraction(groupId, kind, meta ?? null, normalized, "repeat blocked");
    return false;
  }
  const { html } = renderMentions(normalized, ctx.members);
  if (!html) return false;
  await sendHtml(groupId, html + (footer ? await footer() : ""), { replyTo, plainForLog: normalized }); // the footer is a note under the line, never part of it
  await logInteraction(groupId, kind, meta ?? null, normalized);
  return true;
}

const OPTIONS_JSON = `JSON, exactly three options: {"options":[{"idea":"","text":""},{"idea":"","text":""},{"idea":"","text":""}]`;

const FALLBACKS = [
  "hozir miyam qotib qoldi. sevinma, birozdan keyin javobini olasan",
  "server meni sotdi, keyin gaplashamiz. bu taslim bo'lish emas",
  "javobim tayyor edi, internet yutib yubordi. kutib tur",
];

/** Answer a message addressed to the bot: only that message, in one random feeling. Jokes, roasts and clips have their own paths. */
/** `called`: the bot was named; a bare reply to its message is answered only when it is meant for the bot. */
export async function handleReply(groupId: bigint, tgMessageId: number, called = true) {
  if (!aiAvailable()) {
    if (!called) return;
    await sendHtml(groupId, escapeHtml(FALLBACKS[Math.floor(Math.random() * FALLBACKS.length)]), { replyTo: tgMessageId });
    return;
  }

  const find = (id: number) => prisma.message.findUnique({ where: { groupId_tgMessageId: { groupId, tgMessageId: id } }, include: { user: true } });
  const [ctx, trigger, bot, last, sulking] = await Promise.all([talkContext(groupId), find(tgMessageId), botInfo(), kvGet(`feeling:${groupId}`), isSulking(groupId)]);
  if (!trigger) return;
  const author = trigger.user ? displayName(trigger.user) : "kimdir";
  const replied = trigger.replyToTgId ? await find(trigger.replyToTgId) : null;
  const repliedLine = replied?.text ? `(${replied.fromBot ? "sening" : (replied.user ? displayName(replied.user) : "kimdir") + "ning"} "${replied.text.slice(0, 300)}" degan gapiga javoban) ` : "";
  const spoken = (trigger.text ?? "").replace(new RegExp(`@${bot.username}`, "gi"), "").trim() || (trigger.text ?? "");

  const kind = situation(spoken, !!replied?.fromBot);
  // the AI judges swearing on its own, next to the answer: the first time a warning in brackets goes under the answer, the second time a 2-day block
  const verdict = trigger.userId ? judgeAbuse(spoken) : Promise.resolve(false);
  let noted: Promise<string> | null = null;
  const note = () => (noted ??= verdict.then(async (bad) => (bad && trigger.userId ? offenceNote(await recordOffence(trigger.userId), author) : "")).catch(() => ""));
  if (!called && replied?.fromBot && !["insult", "sad", "complaint"].includes(kind)) {
    const earlier = formatTranscript(ctx.msgs.filter((m) => m.tgMessageId !== tgMessageId).slice(-6));
    if (!(await wantsAnswer({ text: spoken, botLine: replied.text ?? "", author, earlier }))) {
      if (await note()) await sendHtml(groupId, (await note()).trim(), { replyTo: tgMessageId }); // a warning for swearing is still due
      return logInteraction(groupId, "reply_skipped", null, null);
    }
  }
  if (sulking) {
    // it has walked out: only a kind word or a sad person brings it back early
    if (kind !== "sad" && treatment(spoken) !== "praise") {
      if (await kvSetNx(`rival:sulkword:${groupId}`, "1", SULK_MIN * 60)) {
        const line = escapeHtml(await nextOf(`rival:line:sulkword:${groupId}`, SULKING));
        await sendHtml(groupId, line + (await note()), { replyTo: tgMessageId, plainForLog: line }); // once, so that silence is not taken for a fault
      } else if (await note()) await sendHtml(groupId, (await note()).trim(), { replyTo: tgMessageId }); // silent, but the warning is still due
      return logInteraction(groupId, "reply_sulking", null, null);
    }
    await endSulk(groupId);
  } else if (kind === "insult" && (await startSulk(groupId, 0.35))) {
    const line = escapeHtml(await nextOf(`rival:line:walkout:${groupId}`, WALK_OUTS));
    await sendHtml(groupId, line + (await note()), { replyTo: tgMessageId, plainForLog: line });
    return;
  }
  await typing(groupId);
  const feeling = pickFeeling(kind, last);
  await kvSet(`feeling:${groupId}`, feeling, 86400);
  const plain = async () => {
    const lines = SAFE_LINES[kind];
    const line = lines.find((l) => !ctx.recentJokes.includes(l)) ?? lines[Math.floor(Math.random() * lines.length)];
    await sendHtml(groupId, escapeHtml(line) + (await note()), { replyTo: tgMessageId, plainForLog: line });
    await logInteraction(groupId, "reply_plain", null, line);
  };

  try {
    const under = replied?.text ?? "";
    const score = scoreMatters(spoken, under); // otherwise the bot is not even told the score, so it cannot drag it in
    const rules = howToPlay(spoken, under);
    const [mine, played, words, rough, own] = await Promise.all([
      score && trigger.userId ? account(groupId, trigger.userId) : null,
      score ? latestGames(groupId) : "",
      groupWords(groupId),
      rudeWord(groupId),
      prisma.message.findMany({ where: { groupId, fromBot: true, tgMessageId: { lt: tgMessageId } }, orderBy: { tgMessageId: "desc" }, take: 8, select: { text: true } }),
    ]);
    const said = own.map((m) => m.text ?? "").filter((t) => t && t.length < 300);
    const history = [mine && accountText(mine, author), played && `Guruhda oxirgi o'yinlar, yangisidan boshlab: ${played}.`].filter(Boolean).join(" ");
    const clean = (t: string) => !slipsIn(t).length && (score || !bringsScore(t)) && !saidAlready(t, said) && (kind === "sad" ? !roughIn(t, [...words.allowed, ...words.blocked]).length : roughEnough(t, words));
    const earlier = ctx.msgs.filter((m) => m.tgMessageId !== tgMessageId && (score || !m.fromBot || !bringsScore(m.text ?? "")));
    const now = new Date().toLocaleString("en-GB", { timeZone: "Asia/Tashkent", weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
    const before = `Hozir: ${now}. Oxirgi xabarlar faqat gapni tushunish uchun, ularni o'zing eslatma:\n${formatTranscript(earlier) || "(yo'q)"}`;
    const question = `[his: ${feeling}] ${repliedLine}${author}: ${spoken}\n\n[${ANSWER_ONLY} Hozirgi hissing: ${FEELINGS[feeling]}. ${HINTS[kind] ?? ""}${history && kind !== "sad" ? ` ${history} O'yindan hech qachon bosh tortma, "o'ynamayman" yoki "qo'rqaman" dema.` : ""}${score || kind === "sad" ? "" : " Gap o'yin natijasi haqida emas: hisob, kim yutgani va kim oldindaligini tilga olma. Avval bu odam nima demoqchi ekanini tushun, keyin aynan shunga javob ber."}${rules ? ` U o'yin qanday o'ynalishini so'rayapti, har bir variantda oxirigacha, bitta gapda tushuntir: ${rules}.` : ""}${said.length ? ` Yaqinda aytgan gaplaring, ularni va ularning fikrini takrorlama: ${said.slice(0, 4).map((t) => `"${t.slice(0, 90)}"`).join(", ")}.` : ""}${kind === "sad" ? "" : rough ? ` Jahling chiqqan bo'lsa, bitta dag'al so'z ishlatsang bo'ladi, masalan "${rough}". Ikkitasi mumkin emas.` : " Hech qanday dag'al yoki haqoratli so'z ishlatma."}`;
    const manner =
      kind === "sad"
        ? " That person is down and the bot has called a truce: only warm, sincere support is right, any teasing or bragging scores 0."
        : ` The bot plays the group's hot-tempered, boastful rival, now in the mood "${FEELINGS[feeling]}": anger, contempt, irony, bragging${rough ? ` and one rough word (jinni, tentak, ahmoq, ${rough})` : ""} are allowed, never required${rough ? "" : "; any rough or insulting word (jinni, tentak, ahmoq and the like) scores 0"}: the tone must not lower a score, a calm, short or even friendly line is as good as an angry one. Offering help is out of character. But if the message tells of sadness, illness, loss or trouble, only warm support is right and teasing scores 0. Its true game record: ${history || "none"} Any other game result is invented and scores 0.`;
    const task = `Answer this message of ${author}: ${repliedLine}"${spoken}". The time now: ${now}. The line must answer exactly this message (a question gets its right answer); bringing in other people, earlier events or another topic scores 4 at most. First decide what the person means, together with the message they reply to; a line that takes it for something else scores 3 at most. A remark or a boast asks for nothing back: a short comeback that doubts it, agrees or teases about that same thing is a full answer.${score ? "" : " The message is not about a game result, so a line about the score or who beat whom scores 0."}${rules ? ` They ask how the game is played (${rules}); a line that does not explain it scores 2 at most.` : ""} A line claiming that something is written, shown or done somewhere scores 0 unless it is visible here.${manner}${kind === "complaint" ? " They did not understand the bot's earlier line, so the answer must admit that." : ""}`;
    const real = [...ctx.members.map(displayName), author, repliedLine, spoken, ...earlier.filter((m) => !m.fromBot).map((m) => m.text ?? ""), history].join(" ");
    let feedback = "";
    for (let i = 0; i < LINE_TRIES; i++) {
      const { data, meta } = await aiBanter(LineOptions, talkMessages(before, `${question}${feedback}\n${OPTIONS_JSON}}]`), { temperature: feedback ? 0.6 : 0.3, maxTokens: 500, timeoutMs: 25_000 });
      const { text, why } = await bestLine(ctx, task, data.options.map((x) => x.text), { real, fits: clean, last: i === LINE_TRIES - 1 });
      if (text && (await deliver(groupId, ctx, text, "reply", tgMessageId, meta, note))) return;
      if (!text) await logInteraction(groupId, "reply", meta, null, `no sense: ${why}`);
      feedback = retryNote(why);
    }
  } catch (e) {
    await logInteraction(groupId, "reply", null, null, (e as Error).message);
    logger.warn({ e: (e as Error).message, groupId: groupId.toString() }, "reply AI failed");
  }
  // nothing good enough, or the AI is out: a plain honest line; never rethrow, a queue retry would double-post
  await plain().catch(() => undefined);
}

/** Independent reading of finished lines: understandable, logical, and nothing in them invented. */
type JudgeContext = Pick<GroupContext, "members" | "msgs" | "memories" | "recentJokes">;
async function scoreLines(ctx: JudgeContext, task: string, lines: string[], models: string[]) {
  const talk = ctx.msgs.filter((m) => !m.fromBot).slice(-12).map((m) => `${m.user ? displayName(m.user) : "?"}: ${(m.text ?? "").slice(0, 160)}`).join("\n");
  const { data } = await aiFirstOf(
    models.map((model) => ({ model, timeoutMs: 9000 })),
    LineScores,
    [
      {
        role: "user",
        content: `A bot in an Uzbek friends' group chat wants to post ONE of the lines below. Score each like a strict reader with no goodwill: never repair a line in your head. Plain, unfunny, disagreeing or cheeky lines are fine; lines that are unclear are not. This is casual spoken Uzbek: small letters, dropped pronouns and short forms are normal and no mistake. A word you are not sure about is no mistake either: call a word wrong only when you know the right form for certain.
Members:\n${membersForPrompt(ctx.members)}
Known facts:\n${ctx.memories.join("\n") || "(none)"}
What people wrote last:\n${talk || "(nobody wrote)"}
The bot's task: ${task.slice(0, 2600)}

The lines ({{u:ID}} = that member is tagged):
${lines.map((l, i) => `${i + 1}. "${l}"`).join("\n")}

For every line, in the same order:
"gap": in a few English words, what a reader has to guess to make it logical: a missing step, a word that is not real Uzbek or is used wrongly, an ending that does not follow from the beginning, a quote or deed pinned on the wrong person. "nothing" when it is complete as written.
"score":
8-10 = a normal person gets it at first reading and it fits the task. General remarks, questions, teasing, irony and obvious exaggeration need no source in the chat.
4-6 = there is a gap, an odd phrase, a word cut short or with a broken ending ("kechiras" for "kechir", "qilas" for "qilasan", "o'qgim" for "o'qigim"), "siz" forms ("so'ramang", "boshlang") to one person who is "sen", two parts that have nothing to do with each other, several unrelated questions, a story without an ending, or it does not fit what that person said.
0-3 = nonsense; states the opposite of how ordinary things work; claims something about a person that is not above, or that another person said or did; names somebody who is not a member; or mocks somebody who is sad, ill or exhausted.
Return JSON: {"lines":[{"gap":"","score":0}]} with exactly ${lines.length} items.`,
      },
    ],
    { temperature: 0, maxTokens: 500 },
  );
  if (data.lines.length !== lines.length) throw new Error("scores do not match the lines");
  return data.lines;
}

const LINE_TRIES = 2; // the first try is written calmly (cleanest Uzbek), the second looks further
type Read = { gap: string; score: number };
/** The line both readers understood best; null = none is good enough. On the last try one doubting reader is outvoted: a ready general line would fit the message even less. (pure) */
export function pickLine(reads: Read[][], last = false): number | null {
  const lowest = (i: number) => Math.min(...reads.map((r) => r[i].score));
  const mean = (i: number) => reads.reduce((s, r) => s + r[i].score, 0) / reads.length;
  const good = (reads[0] ?? []).map((_, i) => i).filter((i) => lowest(i) >= (last ? 5 : 6) && mean(i) >= (last ? 6.5 : 7));
  return good.sort((a, b) => mean(b) - mean(a) || lowest(b) - lowest(a))[0] ?? null;
}

/**
 * The only way from drafts to the group: two different models read exactly the texts that could be posted, the clearest one wins.
 * When neither reader can be reached nothing is good enough.
 */
export async function bestLine(ctx: JudgeContext, task: string, drafts: string[], o: { real: string; wording?: boolean; fits?: (text: string) => boolean; last?: boolean }): Promise<{ text: string | null; why: string }> {
  const lines = [...new Set(drafts.map((d) => humanize(d, ctx.recentJokes)))].filter((l) => l && !leaksExample(l, o.real, { wording: o.wording }) && (o.fits?.(l) ?? true));
  if (!lines.length) return { text: null, why: `yaroqli variant yo'q: ${drafts.join(" / ")}` };
  const second = [...(useGemini() ? [env().GEMINI_FAST_MODEL] : []), ...(useGroq() ? [env().GROQ_SPARE_MODEL] : [])];
  const readers = second.length ? [[], second] : [[]]; // [] = the main model
  const reads = (await Promise.allSettled(readers.map((m) => scoreLines(ctx, task, lines, m)))).flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  const best = pickLine(reads, o.last);
  const why = lines.map((l, i) => `"${l.slice(0, 100)}" ${reads.map((r) => r[i].score).join("+") || "tekshirilmadi"} ${reads.find((r) => r[i].score < 7)?.[i].gap.slice(0, 80) ?? ""}`).join(" | ");
  return { text: best === null ? null : lines[best], why };
}
const retryNote = (why: string) => `\nOldingi variantlaring yaramadi: ${why.slice(0, 500)}. Butunlay boshqa, soddaroq, oxirigacha tugallangan gaplar yoz.`;

/**
 * One comic line for welcome / roast / report / prediction.
 * Every line is read a second time before it is posted; false = nothing good enough was written.
 */
export async function comicLine(groupId: bigint, kind: string, task: string, opts: { replyTo?: number; maxTokens?: number } = {}) {
  const ctx = await buildContext(groupId);
  if (!aiAvailable()) return false;
  const real = `${realPeopleText(ctx)} ${task}`;
  let feedback = "";
  for (let i = 0; i < LINE_TRIES; i++) {
    const { data, meta } = await aiBanter(
      LineOptions,
      personaMessages(contextPrompt(ctx), `[${task}\n${IDEA_FIRST}${feedback}\n${OPTIONS_JSON}}]`),
      { temperature: feedback ? 0.6 : 0.3, maxTokens: opts.maxTokens ?? 500 },
    );
    const { text, why } = await bestLine(ctx, task, data.options.map((x) => x.text), { real, wording: true });
    if (text) return deliver(groupId, ctx, text, kind, opts.replyTo, meta);
    await logInteraction(groupId, kind, meta, null, `no sense: ${why}`);
    feedback = retryNote(why);
  }
  return false;
}

export async function welcome(groupId: bigint, userIds: bigint[]) {
  const settings = await getSettings(groupId);
  if (!settings.welcomeNew) return;
  const users = await prisma.user.findMany({ where: { id: { in: userIds } } });
  if (!users.length) return;
  const who = users.map((u) => `{{u:${u.id}}} (${displayName(u)})`).join(", ");
  const ok = await comicLine(
    groupId,
    "welcome",
    `Guruhga yangi a'zo(lar) qo'shildi: ${who}. Ularni darhol ${"{{u:ID}}"} bilan belgilab, guruh uslubida hazil bilan kutib ol. Xohlasang, o'zini tanishtirishni taklif qil (masalan qiziqishlari). 1-3 gap.`,
  ).catch((e) => {
    logger.warn({ e: (e as Error).message }, "welcome AI failed");
    return false;
  });
  if (!ok) {
    const names = users.map((u) => (u.username ? `@${escapeHtml(u.username)}` : `<a href="tg://user?id=${u.id}">${escapeHtml(u.firstName)}</a>`)).join(", ");
    await sendHtml(groupId, `${names}, xush kelibsan! O'zingni tanishtir, bu yerda hazilni yuragi keng odamlar yashaydi 😄`);
  }
}

export async function prediction(groupId: bigint, replyTo?: number) {
  return comicLine(groupId, "prediction", `Guruh a'zolaridan biri yoki butun guruh uchun kulgili, absurd, lekin guruh kontekstiga bog'liq "bashorat" qil. 1-2 gap, astrolog ohangida.`, { replyTo });
}
