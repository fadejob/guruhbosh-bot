/**
 * Full rehearsal with the real AI, channel search and database, but nothing reaches Telegram:
 * every outgoing API call is intercepted and printed. Uses a throwaway inactive group that is deleted at the end.
 * Usage: npx tsx scripts/dry-run.ts [replies|video|auto|quiz|jokes|duel] [half: 0 or 1, replies only, so both halves can run side by side]
 */
import { prisma } from "../src/lib/infra";
import { tg } from "../src/modules/telegram/api";
import { handleReply } from "../src/modules/comedian/engine";
import { reactMood, treatment } from "../src/modules/emotion/emotion";
import { sendVideoFor } from "../src/modules/videos/videos";
import { autoMessage } from "../src/modules/scheduler/auto";
import { roastUser } from "../src/modules/roast/roast";
import { tellJoke } from "../src/modules/comedian/jokes";
import { announceDuel } from "../src/modules/arcade/challenge";
import { announceResults, answerQuiz, postQuiz } from "../src/modules/quiz/quiz";

const part = process.argv[2] ?? "replies";
const no = BigInt(["replies", "video", "auto", "quiz", "jokes", "duel"].indexOf(part) + 1);
const half = Number(process.argv[3] ?? -1);
const slot = no + BigInt(half + 1) * 10n;
const G = -999100000n - slot;
const base = 999100000n + slot * 10n;
const people = ["Aziz", "Sherzod", "Bekzod", "Temur"].map((firstName, i) => ({ id: base + BigInt(i), firstName, username: `test_${firstName.toLowerCase()}` }));
const say = (s: string) => console.log(s);

let mid = 5000;
tg().config.use(async (prev, method, payload, signal) => {
  if (method === "getMe") return prev(method, payload, signal);
  const p = payload as Record<string, unknown>;
  if (method !== "sendChatAction") say(`   → ${method}: ${p.video ? `[${p.video}] ` : ""}${p.text ?? p.caption ?? ""}`);
  return { ok: true, result: method.startsWith("send") ? { message_id: ++mid } : true } as never;
});

const chat = [
  "bollar bugun futbolga kim chiqadi", "man chiqaman", "Sherzod yana butsini unutib keladi aniq", "bir marta unutdim xolos", "o'tgan hafta ham tapochkada o'ynading", "xaxaxa rostdan",
  "kecha Bekzod gol urolmadi bo'sh darvozaga", "shamol edi", "shamol emish obbo", "Temur nega jim", "ishdaman bollar", "sen doim ishdasan yakshanbayam", "nima qilay smena",
  "man och qoldim osh qilaylik", "kim pishiradi", "Aziz pishiradi", "man tuxum qovurishniyam bilmayman", "zerikdim nima qilamiz", "kechqurun yig'ilamizmi", "yig'ilamiz lekin Sherzod butsini olsin",
];

async function cleanup() {
  await prisma.scheduledEvent.deleteMany({ where: { groupId: G } });
  await prisma.group.deleteMany({ where: { id: G } });
  for (const model of [prisma.memoryEmbedding, prisma.usageLog] as { deleteMany: (a: { where: { groupId: bigint } }) => Promise<unknown> }[]) await model.deleteMany({ where: { groupId: G } });
  await prisma.kv.deleteMany({ where: { key: { contains: G.toString() } } });
  await prisma.rateHit.deleteMany({ where: { key: { contains: G.toString() } } });
  await prisma.user.deleteMany({ where: { id: { in: people.map((p) => p.id) } } });
}

async function main() {
  await cleanup();
  await prisma.group.create({ data: { id: G, title: "sinov", isActive: false, lastMessageAt: new Date(), settings: { create: { memesEnabled: false } } } });
  await prisma.user.createMany({ data: people });
  await prisma.groupMember.createMany({ data: people.map((p) => ({ groupId: G, userId: p.id })) });
  const who = [0, 2, 0, 1, 0, 3, 0, 2, 3, 0, 3, 1, 3, 2, 1, 1, 0, 2, 3, 0];
  await prisma.message.createMany({ data: chat.map((text, i) => ({ groupId: G, tgMessageId: i + 1, userId: people[who[i]].id, kind: "text", text, createdAt: new Date(Date.now() - (chat.length - i) * 30_000) })) });

  if (part === "replies") {
    await prisma.message.create({ data: { groupId: G, tgMessageId: 90, fromBot: true, kind: "text", text: "@test_sherzod bir kun ishga bormadi. Ertasiga qo'rqib bordi, chunki hech kim sezmagan ekan." } });
    for (const [i, [w, text]] of ([[1, "@kuldir_bizni_bot men haqimda nima deb o'ylaysan"], [2, "sen jinni botsan, foydang yo'q"], [3, "bot, ishdan charchadim, hech narsaga kuchim yo'q 😔"], [0, "@kuldir_bizni_bot ertaga imtihonim bor lekin o'qigim kelmayapti"], [1, "bot Bekzodni tuzla"], [2, "O'zbekiston poytaxti qaysi shahar edi"], [3, "tez javob ber bot nega jimsan, buyuraman"], [1, "ertaga aniq zalga boraman, bu safar rost"],
      [0, "yo'q bu manosiz? tugallanmagan"], [2, "men guruhdagi eng aqlli odamman"], [3, "choy kofedan ming marta yaxshi"], [1, "pul baxt keltirmaydi"]] as [number, string][]).entries()) {
      if (half >= 0 && i % 2 !== half) continue;
      await prisma.message.create({ data: { groupId: G, tgMessageId: 100 + i, userId: people[w].id, kind: "text", text, replyToTgId: text.includes("manosiz") ? 90 : null } });
      await reactMood(G, treatment(text));
      say(`\n${people[w].firstName}: ${text}`);
      await handleReply(G, 100 + i, "mention");
      for (const r of await prisma.aiInteraction.findMany({ where: { groupId: G, success: false }, orderBy: { id: "asc" } })) say(`   ✗ rad etildi: ${r.output} (${r.error?.slice(0, 160)})`);
      await prisma.aiInteraction.deleteMany({ where: { groupId: G, success: false } });
      const spent = await prisma.aiInteraction.findFirst({ where: { groupId: G }, orderBy: { id: "desc" }, select: { latencyMs: true } });
      say(`   (yozish ${spent?.latencyMs} ms)`);
    }
  } else if (part === "video") {
    for (const q of ["bot video tashla futbol haqida", "qarzini bermaydigan do'st haqida video top", "video tashla", "kosmonavt haqida video tashla"]) {
      const t = Date.now();
      say(`\n${q}`);
      say(`   (${(await sendVideoFor(G, q, 1)) ? "yuborildi" : "topilmadi"}, ${Date.now() - t} ms)`);
    }
    say("\n[so'ralmagan, suhbatga qarab]");
    say(`   (${await sendVideoFor(G, null)})`);
  } else if (part === "auto") {
    for (let i = 0; i < 6; i++) {
      say(`\n[o'zidan #${i + 1}]`);
      say(`   (${await autoMessage(G)})`);
      if (i === 1) await prisma.group.update({ where: { id: G }, data: { lastMessageAt: new Date(Date.now() - 3 * 3600_000) } }); // the talk dies down
    }
  } else if (part === "jokes") {
    for (const request of ["latifa ayt", "futbol haqida latifa ayt", "kosmonavt haqida latifa ayt", "Sherzod haqida latifa ayt"]) {
      say(`\n[${request ?? "kunlik latifa"}]`);
      say(`   (${await tellJoke(G, { request, replyTo: request ? 1 : undefined })})`);
    }
    for (const p of people.slice(0, 3)) {
      say(`\n[${p.firstName}ni roast qil]`);
      say(`   (${await roastUser(G, p.id, people[3].id, 1)})`);
    }
  } else if (part === "duel") {
    for (let i = 0; i < 3; i++) say(`   (${await announceDuel(G)})`);
  } else {
    for (let i = 0; i < 3; i++) say(`   savol: ${await postQuiz(G)}`);
    const qs = await prisma.quizQuestion.findMany({ where: { groupId: G }, orderBy: { id: "asc" } });
    for (const q of qs) {
      say(`   manba=${q.sourceId} to'g'ri=${q.correct} izoh=${q.explanation}`);
      await answerQuiz(G, people[0].id, `quiz:${q.id}:${q.correct}`);
      await answerQuiz(G, people[1].id, `quiz:${q.id}:${(q.correct + 1) % 4}`);
    }
    if (qs[0]) say(`   ikkinchi urinish: ${await answerQuiz(G, people[0].id, `quiz:${qs[0].id}:0`)}`);
    say(`   boshqa guruhdan: ${await answerQuiz(-1n, people[0].id, `quiz:${qs[0]?.id}:0`)}`);
    await announceResults(G);
    say(`   qayta e'lon: ${await announceResults(G)}`);
  }
}
try {
  await main();
} finally {
  await cleanup();
  await prisma.$disconnect();
}
