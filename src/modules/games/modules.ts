/** The 10 mini-games. Each is an independent GameModule registered with the engine. */
import { z } from "zod";
import { prisma } from "../../lib/infra";
import { PERSONA } from "../ai/persona";
import { aiStructured, EmojiMovie, QuizItem, WhoAmI, YesNoAnswer, ShortText } from "../ai/schemas";
import { getMembers } from "../context/memory";
import { escapeHtml, mentionHtml, resolveReference, type MemberRef } from "../mentions/mentions";
import { redact } from "../moderation/moderation";
import { getSettings } from "../admin/settings";
import { addXp } from "../scoring/xp";
import { registerGame, castVote, tallyVotes, topScorers, type GameModule, type GameCtx } from "./engine";
import { isCorrectGuess, isValidChainWord, normalizeAnswer, shuffle, lastLetter } from "./text";

const gen = <T extends z.ZodTypeAny>(schema: T, task: string, temperature = 1) =>
  aiStructured(schema, [
    { role: "system", content: `${PERSONA}\nSen guruhda o'yin boshlovchisisan. Faqat JSON qaytar.` },
    { role: "user", content: task },
  ], { temperature, maxTokens: 900 }).then((r) => r.data as z.infer<T>);

async function member(groupId: bigint, id: bigint): Promise<MemberRef | undefined> {
  return (await getMembers(groupId)).find((m) => m.id === id);
}

async function winnersLine(c: GameCtx<any>) {
  const { parts, winners } = await topScorers(c.game.id);
  const members = await getMembers(c.groupId);
  const name = (id: bigint) => {
    const m = members.find((x) => x.id === id);
    return m ? mentionHtml(m) : "?";
  };
  const table = parts.slice(0, 5).map((p, i) => `${i + 1}. ${name(p.userId)} — ${p.score}`).join("\n");
  return { winners, html: winners.length ? `🏆 G'olib: ${winners.map(name).join(", ")}\n${table}` : "Hech kim ochko olmadi 🙃" };
}

// 1. Truth or Dare ------------------------------------------------------------
type TodState = { lastPick: Record<string, number> };
const truthOrDare: GameModule<TodState> = {
  type: "truth_or_dare",
  title: "Rost yoki Jur'at",
  aliases: ["tod", "rost", "jurat"],
  description: "Tugmani bos — bot senga savol yoki topshiriq beradi",
  async start(c) {
    await c.save({ lastPick: {} });
    await c.say("🎲 <b>Rost yoki Jur'at!</b>\nTanla, qochib bo'lmaydi 😏 (10 daqiqa davom etadi)", {
      keyboard: [[{ text: "🙊 Rost", data: `g:${c.game.id}:t` }, { text: "🔥 Jur'at", data: `g:${c.game.id}:d` }]],
    });
    await c.timer("end", 10 * 60_000);
  },
  async onCallback(c, userId, data) {
    const last = c.state.lastPick[userId.toString()] ?? 0;
    if (Date.now() - last < 30_000) return "Biroz kut, navbat boshqalarga ham kerak";
    const m = await member(c.groupId, userId);
    if (!m) return "Avval guruhda biror narsa yoz";
    const truth = data === "t";
    const r = await gen(
      ShortText,
      truth
        ? `Do'stlar guruhi uchun ${m.firstName} ga bitta kulgili "rost" savoli ber (shaxsiy sir, sog'liq, pul, intim mavzusiz). JSON {"text":"savol"}`
        : `Do'stlar guruhi uchun ${m.firstName} ga chatda bajarsa bo'ladigan bitta kulgili, xavfsiz "jur'at" topshirig'i ber. JSON {"text":"topshiriq"}`,
    );
    c.state.lastPick[userId.toString()] = Date.now();
    await c.save(c.state);
    await c.addPoints(userId, 1);
    await c.say(`${mentionHtml(m)}, ${truth ? "🙊 rost" : "🔥 jur'at"}: ${escapeHtml(r.text)}`, {
      keyboard: [[{ text: "🙊 Rost", data: `g:${c.game.id}:t` }, { text: "🔥 Jur'at", data: `g:${c.game.id}:d` }]],
    });
  },
  async onTimer(c, action) {
    if (action !== "end") return;
    const w = await winnersLine(c);
    await c.finish([], `⏰ Rost yoki Jur'at tugadi!\nEng jasurlar:\n${w.html.replace("🏆 G'olib", "🦁 Eng jasur")}`);
  },
};

// 2. Kim ko'proq? ---------------------------------------------------------------
type WhoMoreState = { question: string; candidates: string[] };
const whoMore: GameModule<WhoMoreState> = {
  type: "who_more",
  title: "Kim ko'proq?",
  aliases: ["kim", "kimkoproq", "kim_koproq"],
  description: "Bot savol beradi, guruh ovoz beradi",
  async start(c) {
    const members = (await getMembers(c.groupId)).slice(0, 8);
    if (members.length < 2) throw new Error("kamida 2 ta faol a'zo kerak");
    const r = await gen(ShortText, `Do'stlar guruhi uchun "Kim ko'proq ...?" formatidagi kulgili, haqoratsiz savol o'ylab top (masalan "Kim ko'proq uxlashni yaxshi ko'radi?"). JSON {"text":"savol"}`);
    await c.save({ question: r.text, candidates: members.map((m) => m.id.toString()) });
    const rows = [];
    for (let i = 0; i < members.length; i += 2)
      rows.push(members.slice(i, i + 2).map((m) => ({ text: m.firstName.slice(0, 20), data: `g:${c.game.id}:v:${m.id}` })));
    await c.say(`🤔 <b>${escapeHtml(r.text)}</b>\nOvoz bering! (60 soniya)`, { keyboard: rows });
    await c.timer("end", 60_000);
  },
  async onCallback(c, userId, data) {
    const [, id] = data.split(":");
    if (!c.state.candidates.includes(id)) return;
    const ok = await castVote(c.game.id, userId, id);
    if (ok) await c.addPoints(userId, 0);
    return ok ? "Ovoz qabul qilindi ✅" : "Siz allaqachon ovoz bergansiz";
  },
  async onTimer(c, action) {
    if (action !== "end") return;
    const tally = [...(await tallyVotes(c.game.id)).entries()].sort((a, b) => b[1] - a[1]);
    const members = await getMembers(c.groupId);
    if (!tally.length) return c.finish([], "Hech kim ovoz bermadi. Demak hammangiz birdek 😂");
    const lines = tally.map(([id, n]) => {
      const m = members.find((x) => x.id.toString() === id);
      return `${m ? mentionHtml(m) : "?"} — ${n} ovoz`;
    });
    await c.finish([], `📊 <b>${escapeHtml(c.state.question)}</b>\n${lines.join("\n")}\n\nXalq hukmi qat'iy! 😄`);
  },
};

// 3. Emoji orqali film ---------------------------------------------------------
type EmojiState = { round: number; items: z.infer<typeof EmojiMovie>[]; solved: boolean };
const emojiMovie: GameModule<EmojiState> = {
  type: "emoji_movie",
  title: "Emoji film",
  aliases: ["emoji", "film"],
  description: "Emojilardan filmni top (3 raund)",
  async start(c) {
    const r = await gen(
      z.object({ items: z.array(EmojiMovie).min(3).max(5) }),
      `3 ta mashhur film (jahon yoki o'zbek) uchun emoji topishmoq tuz. JSON {"items":[{"emojis":"🦁👑","title":"Arslon qirol","aliases":["The Lion King","Король лев"]}]}. Aliases ga inglizcha va ruscha nomini ham qo'sh.`,
    );
    await c.save({ round: -1, items: r.items.slice(0, 3), solved: false });
    await this.onTimer!(c, "round", { round: -1 });
  },
  async onTimer(c, action, payload) {
    const expected = Number(payload?.round ?? -1);
    if (action !== "round" || expected !== c.state.round) return; // stale timer
    if (expected >= 0 && !c.state.solved) await c.say(`⏰ Hech kim topmadi! Javob: <b>${escapeHtml(c.state.items[expected].title)}</b>`);
    const next = expected + 1;
    if (next >= c.state.items.length) {
      const w = await winnersLine(c);
      return c.finish(w.winners, `🎬 Emoji film tugadi!\n${w.html}`);
    }
    c.state.round = next;
    c.state.solved = false;
    await c.save(c.state);
    await c.say(`🎬 Raund ${next + 1}/${c.state.items.length}: qaysi film?\n\n${escapeHtml(c.state.items[next].emojis)}`);
    await c.timer("round", 60_000, { round: next });
  },
  async onMessage(c, msg) {
    const it = c.state.items[c.state.round];
    if (!it || c.state.solved) return false;
    if (!isCorrectGuess(msg.text, it.title, it.aliases)) return false;
    c.state.solved = true;
    await c.save(c.state);
    await c.addPoints(msg.userId, 1);
    await c.say(`✅ ${escapeHtml(msg.firstName)} topdi: <b>${escapeHtml(it.title)}</b>!`, { replyTo: msg.tgMessageId });
    await c.timer("round", 2500, { round: c.state.round });
    return true;
  },
};

// 4. 2 ta rost, 1 ta yolg'on -----------------------------------------------------
const TwoTruthsRound = z.object({ statements: z.array(z.string().min(5)).length(3), lie_index: z.number().int().min(0).max(2), explanation: z.string() });
type TwoTruthsState = { round: number; rounds: z.infer<typeof TwoTruthsRound>[] };
const twoTruths: GameModule<TwoTruthsState> = {
  type: "two_truths",
  title: "2 ta rost, 1 ta yolg'on",
  aliases: ["2r1y", "rostyolgon", "ikkirost"],
  description: "Qaysi gap yolg'on? (3 raund)",
  async start(c) {
    const r = await gen(
      z.object({ rounds: z.array(TwoTruthsRound).min(3).max(3) }),
      `"2 ta rost, 1 ta yolg'on" o'yini uchun 3 raund tuz: har birida qiziqarli faktlar (tabiat, tarix, O'zbekiston, texnologiya) — 2 tasi haqiqat, 1 tasi ishonarli yolg'on. Haqiqatlar aniq to'g'ri bo'lsin. JSON {"rounds":[{"statements":["...","...","..."],"lie_index":0,"explanation":"qisqa izoh"}]}`,
      0.8,
    );
    await c.save({ round: -1, rounds: r.rounds });
    await this.onTimer!(c, "next", { round: -1 });
  },
  async onCallback(c, userId, data) {
    const [, round, choice] = data.split(":");
    if (Number(round) !== c.state.round) return "Bu raund tugagan";
    const ok = await castVote(c.game.id, userId, `${round}:${choice}`);
    if (ok) await c.addPoints(userId, 0);
    return ok ? "Qabul qilindi" : "Allaqachon tanlagansiz";
  },
  async onTimer(c, action, payload) {
    if (action !== "next" || Number(payload?.round) !== c.state.round) return;
    const cur = c.state.round;
    if (cur >= 0) {
      const rd = c.state.rounds[cur];
      const votes = await prisma.vote.findMany({ where: { gameId: c.game.id, choice: `${cur}:${rd.lie_index}` } });
      for (const v of votes) await c.addPoints(v.voterId, 1);
      await c.say(`🕵️ Yolg'on — <b>${rd.lie_index + 1}</b>-gap! ${escapeHtml(rd.explanation)}\nTopganlar: ${votes.length} kishi`);
    }
    const next = cur + 1;
    if (next >= c.state.rounds.length) {
      const w = await winnersLine(c);
      return c.finish(w.winners, `🧠 O'yin tugadi!\n${w.html}`);
    }
    c.state.round = next;
    await c.save(c.state);
    const rd = c.state.rounds[next];
    await c.say(`🤥 Raund ${next + 1}/3 — qaysi biri yolg'on?\n${rd.statements.map((s, i) => `${i + 1}. ${escapeHtml(s)}`).join("\n")}\n(45 soniya)`, {
      keyboard: [[1, 2, 3].map((n) => ({ text: `${n}`, data: `g:${c.game.id}:a:${next}:${n - 1}` }))],
    });
    await c.timer("next", 45_000, { round: next });
  },
};

// 5. So'z zanjiri ----------------------------------------------------------------
type ChainState = { last: string; lastUser: string | null; used: string[]; lastAt: number };
const START_WORDS = ["olma", "kitob", "daraxt", "telefon", "mashina", "bozor", "quyosh", "non", "maktab", "shahar"];
const wordChain: GameModule<ChainState> = {
  type: "word_chain",
  title: "So'z zanjiri",
  aliases: ["soz", "zanjir", "sozzanjiri"],
  description: "Oldingi so'zning oxirgi harfi bilan boshlanadigan so'z yoz",
  async start(c) {
    const w = START_WORDS[Math.floor(Math.random() * START_WORDS.length)];
    await c.save({ last: w, lastUser: null, used: [w], lastAt: Date.now() });
    await c.say(`🔗 <b>So'z zanjiri!</b> Birinchi so'z: <b>${w}</b>\nKeyingi so'z "<b>${lastLetter(w)}</b>" harfi bilan boshlansin. Ketma-ket ikki marta yozish mumkin emas. 4 daqiqa!`);
    await c.timer("end", 4 * 60_000);
  },
  async onMessage(c, msg) {
    const word = msg.text.trim();
    if (word.includes(" ") || word.length > 30) return false; // normal chat continues
    if (c.state.lastUser === msg.userId.toString()) {
      await c.say("navbatni boshqalarga ham ber 😅", { replyTo: msg.tgMessageId });
      return true;
    }
    const v = isValidChainWord(word, c.state.last, c.state.used);
    if (!v.ok) {
      await c.say(`❌ ${escapeHtml(v.why ?? "")}`, { replyTo: msg.tgMessageId });
      return true;
    }
    const w = normalizeAnswer(word);
    await c.save({ last: w, lastUser: msg.userId.toString(), used: [...c.state.used, w], lastAt: Date.now() });
    await c.addPoints(msg.userId, 1);
    await c.say(`✅ <b>${escapeHtml(w)}</b> → endi "<b>${lastLetter(w)}</b>"`);
    return true;
  },
  async onTimer(c, action) {
    if (action !== "end") return;
    const w = await winnersLine(c);
    await c.finish(w.winners, `🔗 So'z zanjiri tugadi! ${c.state.used.length} ta so'z.\n${w.html}`);
  },
};

// 6. Tezkor savol-javob -------------------------------------------------------------
type QuizState = { q: number; items: z.infer<typeof QuizItem>[]; solved: boolean };
const quickQuiz: GameModule<QuizState> = {
  type: "quick_quiz",
  title: "Tezkor savol-javob",
  aliases: ["quiz", "viktorina", "tezkor"],
  description: "5 ta savol, birinchi to'g'ri javob ochko oladi",
  async start(c) {
    const r = await gen(
      z.object({ items: z.array(QuizItem).min(5).max(6) }),
      `5 ta qisqa, qiziqarli viktorina savoli tuz (umumiy bilim, javobi 1-3 so'z). Javoblar aniq to'g'ri bo'lsin. JSON {"items":[{"question":"...","answer":"...","aliases":["muqobil yozilishi"]}]}`,
      0.7,
    );
    await c.save({ q: -1, items: r.items.slice(0, 5), solved: false });
    await this.onTimer!(c, "next", { q: -1 });
  },
  async onMessage(c, msg) {
    const it = c.state.items[c.state.q];
    if (!it || c.state.solved || !isCorrectGuess(msg.text, it.answer, it.aliases)) return false;
    c.state.solved = true;
    await c.save(c.state);
    await c.addPoints(msg.userId, 1);
    await c.say(`⚡ ${escapeHtml(msg.firstName)} birinchi! Javob: <b>${escapeHtml(it.answer)}</b>`, { replyTo: msg.tgMessageId });
    await c.timer("next", 2000, { q: c.state.q });
    return true;
  },
  async onTimer(c, action, payload) {
    if (action !== "next" || Number(payload?.q) !== c.state.q) return;
    if (c.state.q >= 0 && !c.state.solved) await c.say(`⏰ Vaqt tugadi. Javob: <b>${escapeHtml(c.state.items[c.state.q].answer)}</b>`);
    const next = c.state.q + 1;
    if (next >= c.state.items.length) {
      const w = await winnersLine(c);
      return c.finish(w.winners, `🏁 Viktorina tugadi!\n${w.html}`);
    }
    await c.save({ ...c.state, q: next, solved: false });
    await c.say(`❓ Savol ${next + 1}/${c.state.items.length}: <b>${escapeHtml(c.state.items[next].question)}</b> (25 soniya)`);
    await c.timer("next", 25_000, { q: next });
  },
};

// 7. Kimman? ---------------------------------------------------------------------------
type WhoAmIState = z.infer<typeof WhoAmI> & { questions: number; hinted: boolean };
const whoAmI: GameModule<WhoAmIState> = {
  type: "who_am_i",
  title: "Kimman?",
  aliases: ["kimman", "whoami"],
  description: "Bot mashhur odamni o'ylaydi, siz ha/yo'q savollar bilan topasiz",
  async start(c) {
    const r = await gen(WhoAmI, `"Kimman?" o'yini uchun hamma biladigan mashhur shaxs yoki personaj tanla (sportchi, aktyor, multfilm qahramoni, tarixiy shaxs). JSON {"character":"...","aliases":["boshqa yozilishlari"],"hint":"juda umumiy maslahat"}`);
    await c.save({ ...r, questions: 0, hinted: false });
    await c.say(`🧐 <b>Kimman?</b> Men bir mashhur shaxsni o'yladim. "?" bilan tugaydigan ha/yo'q savollar bering yoki ismini yozing. 25 ta savol, 8 daqiqa.\nMaslahat: ${escapeHtml(r.hint)}`);
    await c.timer("end", 8 * 60_000);
  },
  async onMessage(c, msg) {
    if (isCorrectGuess(msg.text, c.state.character, c.state.aliases)) {
      await c.addPoints(msg.userId, 3);
      const w = await winnersLine(c);
      await c.finish(w.winners, `🎉 ${escapeHtml(msg.firstName)} topdi! Men — <b>${escapeHtml(c.state.character)}</b> edim.`);
      return true;
    }
    if (!msg.text.trim().endsWith("?")) return false;
    if (c.state.questions >= 25) {
      await c.finish([], `Savollar tugadi! Men <b>${escapeHtml(c.state.character)}</b> edim 😎`);
      return true;
    }
    const a = await gen(YesNoAnswer, `Sen "${c.state.character}" sifatida "Kimman?" o'yinida savolga javob berasan. Savol: "${msg.text}". Faqat haqiqatga mos "ha", "yo'q" yoki "bilmadim" de, ismingni oshkor qilma. comment — juda qisqa hazil (ixtiyoriy). JSON {"answer":"ha|yo'q|bilmadim","comment":""}`, 0.3);
    c.state.questions++;
    await c.save(c.state);
    await c.addPoints(msg.userId, 0);
    await c.say(`${a.answer === "ha" ? "✅ Ha" : a.answer === "yo'q" ? "❌ Yo'q" : "🤷 Bilmadim"}${a.comment ? ` — ${escapeHtml(a.comment)}` : ""} (${c.state.questions}/25)`, { replyTo: msg.tgMessageId });
    return true;
  },
  async onTimer(c, action) {
    if (action === "end") await c.finish([], `⏰ Vaqt tugadi! Men <b>${escapeHtml(c.state.character)}</b> edim.`);
  },
};

// 8. Roast Battle -------------------------------------------------------------------------
type BattleState = { a: string; b: string; phase: "roast" | "vote"; roasts: Record<string, string> };
const roastBattle: GameModule<BattleState> = {
  type: "roast_battle",
  title: "Roast Battle",
  aliases: ["battle", "roastbattle"],
  description: "Ikki kishi bir-birini roast qiladi, guruh g'olibni tanlaydi. /oyin battle @a @b",
  async start(c, starter, args) {
    const settings = await getSettings(c.groupId);
    if (!settings.roastEnabled) throw new Error("roast bu guruhda o'chirilgan");
    const members = await getMembers(c.groupId);
    const refs = args.split(/\s+/).filter(Boolean).map((r) => resolveReference(r, members)).filter((m): m is MemberRef => !!m);
    const a: MemberRef | undefined = refs[0];
    let b: MemberRef | undefined = refs[1];
    if (!b && a && a.id !== starter.id) b = members.find((m) => m.id === starter.id);
    if (!a || !b || a.id === b.id) throw new Error("ikkita ishtirokchini belgilang: /oyin battle @user1 @user2");
    const optOut = await prisma.user.findMany({ where: { id: { in: [a.id, b.id] }, roastOptOut: true } });
    if (optOut.length) throw new Error("ishtirokchilardan biri roastdan voz kechgan");
    await c.save({ a: a.id.toString(), b: b.id.toString(), phase: "roast", roasts: {} });
    await c.say(`🥊 <b>ROAST BATTLE!</b>\n${mentionHtml(a)} 🆚 ${mentionHtml(b)}\nHar biringiz bitta xabarda raqibingizni hazil bilan roast qiling (haqoratsiz!). 3 daqiqa. Yozmagan uchun men yozaman 😈`);
    await c.timer("vote", 3 * 60_000);
  },
  async onMessage(c, msg) {
    const id = msg.userId.toString();
    if (c.state.phase !== "roast" || (id !== c.state.a && id !== c.state.b) || c.state.roasts[id]) return false;
    if (msg.text.trim().length < 8) return false;
    c.state.roasts[id] = redact(msg.text.trim()).slice(0, 500);
    await c.save(c.state);
    await c.say("🎤 qabul qilindi!", { replyTo: msg.tgMessageId });
    if (c.state.roasts[c.state.a] && c.state.roasts[c.state.b]) await c.timer("vote", 1000);
    return true;
  },
  async onCallback(c, userId, data) {
    const [, choice] = data.split(":");
    if (c.state.phase !== "vote" || ![c.state.a, c.state.b].includes(choice)) return;
    if (userId.toString() === c.state.a || userId.toString() === c.state.b) return "O'zingizga ovoz berolmaysiz 😏";
    return (await castVote(c.game.id, userId, choice)) ? "Ovoz qabul qilindi" : "Allaqachon ovoz bergansiz";
  },
  async onTimer(c, action) {
    const members = await getMembers(c.groupId);
    const A = members.find((m) => m.id.toString() === c.state.a);
    const B = members.find((m) => m.id.toString() === c.state.b);
    if (!A || !B) return c.finish([], "Ishtirokchi topilmadi, battle bekor.");
    if (action === "vote" && c.state.phase === "roast") {
      for (const [me, other] of [[A, B], [B, A]] as const) {
        if (!c.state.roasts[me.id.toString()]) {
          const r = await gen(ShortText, `${me.firstName} nomidan ${other.firstName} ga qisqa, do'stona, haqoratsiz roast yoz (1-2 gap). JSON {"text":"..."}`);
          c.state.roasts[me.id.toString()] = `(GURUHBOSH yordami) ${r.text}`;
        }
      }
      c.state.phase = "vote";
      await c.save(c.state);
      await c.say(
        `🗳 <b>Ovoz berish!</b> (90 soniya)\n\n${mentionHtml(A)}:\n«${escapeHtml(c.state.roasts[c.state.a])}»\n\n${mentionHtml(B)}:\n«${escapeHtml(c.state.roasts[c.state.b])}»`,
        { keyboard: [[{ text: `🔥 ${A.firstName.slice(0, 20)}`, data: `g:${c.game.id}:v:${A.id}` }, { text: `🔥 ${B.firstName.slice(0, 20)}`, data: `g:${c.game.id}:v:${B.id}` }]] },
      );
      await c.timer("end", 90_000);
      return;
    }
    if (action === "end" && c.state.phase === "vote") {
      const t = await tallyVotes(c.game.id);
      const va = t.get(c.state.a) ?? 0,
        vb = t.get(c.state.b) ?? 0;
      await c.addPoints(A.id, va);
      await c.addPoints(B.id, vb);
      if (va === vb) return c.finish([], `🤝 Durrang! ${va}:${vb}. Ikkalangiz ham bir xil darajada yaralandingiz 😂`);
      const [win, lose] = va > vb ? [A, B] : [B, A];
      await addXp(c.groupId, win.id, 0, "roast_win", { roastWins: 1 });
      await addXp(c.groupId, lose.id, 0, "roast_loss", { roastLosses: 1 });
      await c.finish([win.id], `🏆 Roast Battle g'olibi: ${mentionHtml(win)} (${Math.max(va, vb)}:${Math.min(va, vb)})!\n${mentionHtml(lose)}, muz qo'yib ol 🧊`);
    }
  },
};

// 9. Tasodifiy topshiriq ---------------------------------------------------------------------
type TaskState = { target: string; task: string; tgMessageId?: number };
const randomTask: GameModule<TaskState> = {
  type: "random_task",
  title: "Tasodifiy topshiriq",
  aliases: ["topshiriq", "task", "vazifa"],
  description: "Bot tasodifiy a'zoga kulgili topshiriq beradi (5 daqiqa)",
  async start(c) {
    const members = (await getMembers(c.groupId)).slice(0, 15);
    if (!members.length) throw new Error("a'zolar topilmadi");
    const target = shuffle(members)[0];
    const r = await gen(ShortText, `${target.firstName} uchun guruh chatida 5 daqiqada bajarsa bo'ladigan bitta kulgili, xavfsiz topshiriq o'ylab top (masalan: guruh haqida 4 qatorli she'r yozish, 3 ta emoji bilan kayfiyatini tushuntirish). JSON {"text":"topshiriq"}`);
    await c.save({ target: target.id.toString(), task: r.text });
    await c.say(`🎯 ${mentionHtml(target)}, sening topshirig'ing: <b>${escapeHtml(r.text)}</b>\n5 daqiqa vaqting bor, bajarsang +XP!`);
    await c.timer("end", 5 * 60_000);
  },
  async onMessage(c, msg) {
    if (msg.userId.toString() !== c.state.target || msg.text.trim().length < 2) return false;
    await c.addPoints(msg.userId, 1);
    const r = await gen(ShortText, `${msg.firstName} ga "${c.state.task}" topshirig'i berilgan edi. U shunday javob berdi: "${redact(msg.text).slice(0, 500)}". Bajarilishiga 1 gapda kulgili baho ber. JSON {"text":"..."}`);
    await c.finish([msg.userId], `✅ ${escapeHtml(r.text)}`);
    return true;
  },
  async onTimer(c, action) {
    if (action !== "end") return;
    const m = await member(c.groupId, BigInt(c.state.target));
    await c.finish([], `⏰ ${m ? mentionHtml(m) : "Kimdir"} topshiriqni bajarmadi. Uyat, uyat 🙈`);
  },
};

// 10. Sirli ishtirokchi --------------------------------------------------------------------------
type MysteryState = { target: string; hints: string[]; shown: number };
const mysteryMember: GameModule<MysteryState> = {
  type: "mystery_member",
  title: "Sirli ishtirokchi",
  aliases: ["sirli", "mystery"],
  description: "Bot guruhdagi bir a'zo haqida maslahatlar beradi — kimligini toping",
  async start(c) {
    const members = await getMembers(c.groupId);
    const optOut = new Set((await prisma.user.findMany({ where: { profilingOptOut: true }, select: { id: true } })).map((u) => u.id.toString()));
    const candidates: { m: MemberRef; msgs: string[] }[] = [];
    for (const m of shuffle(members).slice(0, 10)) {
      if (optOut.has(m.id.toString())) continue;
      const msgs = await prisma.message.findMany({ where: { groupId: c.groupId, userId: m.id, kind: "text" }, orderBy: { createdAt: "desc" }, take: 40 });
      if (msgs.length >= 5) candidates.push({ m, msgs: msgs.map((x) => redact(x.text ?? "")) });
    }
    if (candidates.length < 1 || members.length < 3) throw new Error("hali yetarli suhbat yo'q (kamida 3 a'zo va 5+ xabar kerak)");
    const pick = candidates[0];
    const facts = await prisma.userMemory.findMany({ where: { groupId: c.groupId, userId: pick.m.id, source: "stated" }, take: 10 });
    const r = await gen(
      z.object({ hints: z.array(z.string().min(5)).length(3) }),
      `"Sirli ishtirokchi" o'yini. Quyidagi guruh a'zosining xabarlari va o'zi aytgan faktlari asosida 3 ta maslahat yoz: 1-chisi juda noaniq, 3-chisi ancha aniq. Ism, username, shaxsiy sir, manzil, telefon yozma; faqat guruhda ochiq aytilgan narsalar. Kulgili bo'lsin.
Faktlar: ${facts.map((f) => f.content).join("; ") || "yo'q"}
Xabarlari: ${pick.msgs.slice(0, 40).join(" | ").slice(0, 3000)}
JSON {"hints":["...","...","..."]}`,
      0.8,
    );
    await c.save({ target: pick.m.id.toString(), hints: r.hints, shown: 1 });
    await c.say(`🕵️ <b>Sirli ishtirokchi!</b> Kim haqida gapiryapman? Ismini yoki @username ni yozing.\n\n1-maslahat: ${escapeHtml(r.hints[0])}`);
    await c.timer("hint", 45_000, { n: 1 });
  },
  async onMessage(c, msg) {
    const members = await getMembers(c.groupId);
    const words = msg.text.split(/\s+/).slice(0, 4);
    const hit = words.map((w) => resolveReference(w.replace(/[?!.,]/g, ""), members)).find(Boolean) ?? resolveReference(msg.text.trim(), members);
    if (!hit) return false;
    if (hit.id.toString() !== c.state.target) {
      await c.say("❌ yo'q, u emas", { replyTo: msg.tgMessageId });
      return true;
    }
    if (msg.userId.toString() === c.state.target) {
      await c.say("o'zingni topding, tabriklaymiz, lekin ochko yo'q 😂", { replyTo: msg.tgMessageId });
      return true;
    }
    await c.addPoints(msg.userId, 4 - c.state.shown);
    await c.finish([msg.userId], `🎉 ${escapeHtml(msg.firstName)} topdi! Sirli ishtirokchi — ${mentionHtml(hit)}!`);
    return true;
  },
  async onTimer(c, action, payload) {
    if (action !== "hint" || Number(payload?.n) !== c.state.shown) return;
    if (c.state.shown >= 3) {
      const m = await member(c.groupId, BigInt(c.state.target));
      return c.finish([], `⏰ Hech kim topmadi! Sirli ishtirokchi — ${m ? mentionHtml(m) : "?"} edi.`);
    }
    c.state.shown++;
    await c.save(c.state);
    await c.say(`${c.state.shown}-maslahat: ${escapeHtml(c.state.hints[c.state.shown - 1])}`);
    await c.timer("hint", 45_000, { n: c.state.shown });
  },
};

export const GAMES = [truthOrDare, whoMore, emojiMovie, twoTruths, wordChain, quickQuiz, whoAmI, roastBattle, randomTask, mysteryMember];
for (const g of GAMES) registerGame(g);
