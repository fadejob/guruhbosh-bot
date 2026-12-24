/** The web app's whole API in one function, so it stays warm: POST /api/play/<op> with a JSON body. */
import { NextResponse, after } from "next/server";
import { captureError, logger, prisma } from "@/lib/infra";
import { rateLimit } from "@/lib/kv";
import { PlayError, openSession, readToken, startGroup, type Me } from "@/modules/arcade/auth";
import { liveConfig } from "@/modules/arcade/live";
import { RuleError, actRoom, createRoom, joinRoom, leaveRoom, openRooms, playedAlone, questionSuspect, roomByCode, roomUrl, talkToOrion, waitRoom } from "@/modules/arcade/rooms";
import { GAMES, board, myStats, saveSolo, soloLevels } from "@/modules/arcade/scores";
import { escapeHtml } from "@/modules/mentions/mentions";
import { botInfo, tg } from "@/modules/telegram/api";
import { BLOCKED_PLAY, isBlocked } from "@/modules/moderation/abuse";
import { GAME_NAMES } from "@/modules/rival/record";
import { groupApproved } from "@/modules/admin/approval";
import { zkAnswer, zkBrief, zkSpin, zkView } from "@/modules/zakovat/game";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const home = async (me: Me) => {
  const [rooms, stats, zakovat, levels] = await Promise.all([openRooms(me.gid, me.uid), myStats(me), zkBrief(me).catch(() => null), soloLevels(me)]);
  return { rooms, stats, zakovat, levels };
};

/** "Show off in the group": the bot posts the record with a button to beat it. */
async function brag(me: Me, game: string) {
  if (game !== "jump" && game !== "pong") throw new PlayError("Bunday o'yin yo'q");
  const best = (await myStats(me)).best[game] ?? 0;
  if (!best) throw new PlayError("Avval o'ynang");
  if (!(await rateLimit(`brag:${me.gid}:${me.uid}`, 2, 1800))) throw new PlayError("Hozirgina maqtandingiz, biroz kuting");
  const what = game === "jump" ? `Sakrashda <b>${best}</b> ball yig'di` : `Ping-pongda to'pni <b>${best}</b> marta qaytardi`;
  await tg().sendMessage(me.gid, `<b>${escapeHtml(me.name)}</b> ${what}. Kim o'tadi?`, {
    parse_mode: "HTML",
    reply_markup: { inline_keyboard: [[{ text: "O'ynash", url: `https://t.me/${(await botInfo()).username}?startapp=${startGroup(me.gid)}` }]] },
  });
  return { ok: true };
}

/**
 * "Call a friend": a message the player sends from the app to any chat, with a button straight to the table, instead of a bare link.
 * Telegram keeps it ready (savePreparedInlineMessage) and the app opens the chat picker with it (shareMessage).
 * If Telegram will not keep it, the phone falls back to sharing the link.
 */
async function invite(me: Me, id: string): Promise<{ url: string; prepared?: string }> {
  const room = await prisma.gameRoom.findFirst({ where: { id, groupId: BigInt(me.gid) }, select: { type: true, status: true } });
  if (!room || room.status !== "waiting") throw new PlayError("Bu stol endi ochiq emas");
  const url = await roomUrl(id);
  const game = GAME_NAMES[room.type] ?? "O'yin";
  try {
    const m = await tg().savePreparedInlineMessage(
      Number(me.uid),
      {
        type: "article",
        id: `${id}:${Date.now()}`.slice(0, 64),
        title: `${game}: do'stni chaqirish`,
        description: "Stolga kirish tugmasi bilan",
        input_message_content: {
          message_text: `🎮 <b>${escapeHtml(me.name)}</b> seni <b>${escapeHtml(game)}</b> o'yiniga chaqiryapti!\n\nStol tayyor, faqat sen yetishmayapsan. Kirib, joyingni egalla 😏`,
          parse_mode: "HTML",
        },
        reply_markup: { inline_keyboard: [[{ text: `🎮 ${game}: stolga kirish`, url }]] },
      },
      { allow_user_chats: true, allow_group_chats: true },
    );
    return { url, prepared: m.id };
  } catch (e) {
    logger.warn({ e: (e as Error).message }, "invite message not prepared, the link is shared instead");
    return { url };
  }
}

export async function POST(req: Request, ctx: { params: Promise<{ op: string }> }) {
  const { op } = await ctx.params;
  try {
    const b = (await req.json().catch(() => ({}))) as Record<string, any>;
    if (op === "session") {
      const s = await openSession(String(b.initData ?? ""), b.group ? String(b.group) : undefined);
      if (await isBlocked(s.me.id)) throw new PlayError(BLOCKED_PLAY, 403);
      return NextResponse.json({ ...s, ...(await home({ uid: s.me.id, gid: s.gid, name: s.me.name })), live: liveConfig() });
    }
    const me = readToken((req.headers.get("authorization") ?? "").replace("Bearer ", ""));
    if (!me) throw new PlayError("Qaytadan oching", 401);
    if (!(await groupApproved(me.gid))) throw new PlayError("Bu guruhda bot hali ishga tushirilmagan", 403);
    if (await isBlocked(me.uid)) throw new PlayError(BLOCKED_PLAY, 403); // blocked for swearing: no game at all for two days
    const id = String(b.room ?? "");
    switch (op) {
      case "home":
        return NextResponse.json(await home(me));
      case "rooms":
        return NextResponse.json({ rooms: await openRooms(me.gid, me.uid) });
      case "board":
        return NextResponse.json({ rows: await board(me.gid, b.game === "all" || GAMES.includes(b.game) ? b.game : "all", String(b.period)) });
      case "create":
        return NextResponse.json(await createRoom(me, String(b.type), b.option ? String(b.option) : undefined, b.rival === true));
      case "join":
        return NextResponse.json(await joinRoom(me, id));
      case "code":
        return NextResponse.json(await roomByCode(me, String(b.code)));
      case "leave":
        await leaveRoom(me, id);
        return NextResponse.json({ ok: true });
      case "act":
        return NextResponse.json(await actRoom(me, id, (b.action ?? {}) as Record<string, unknown>, b.key ? String(b.key).slice(0, 24) : undefined));
      case "played":
        return NextResponse.json(await playedAlone(me, id, String(b.run), b.tape));
      case "question":
        return NextResponse.json(await questionSuspect(me, id, { who: String(b.who), text: typeof b.text === "string" ? b.text : "", show: b.show ? String(b.show) : undefined }));
      case "orion":
        return NextResponse.json(await talkToOrion(me, id, typeof b.text === "string" ? b.text : ""));
      case "link":
        return NextResponse.json({ url: await roomUrl(id) });
      case "invite":
        return NextResponse.json(await invite(me, id));
      case "zk":
        return NextResponse.json(await zkView(me));
      case "zk_spin":
        if (!(await rateLimit(`zk:spin:${me.gid}:${me.uid}`, 6, 60))) throw new PlayError("Biroz sekinroq");
        return NextResponse.json(await zkSpin(me));
      case "zk_answer":
        return NextResponse.json(await zkAnswer(me, Number(b.choice)));
      case "wait":
        return NextResponse.json(await waitRoom(id, me, Number(b.v) || 0, b.live === true, req.signal));
      case "solo":
        return NextResponse.json(await saveSolo(me, String(b.game), String(b.run), (b.data ?? {}) as Record<string, unknown>));
      case "brag":
        return NextResponse.json(await brag(me, String(b.game)));
      default:
        throw new PlayError("Topilmadi", 404);
    }
  } catch (e) {
    if (e instanceof PlayError) return NextResponse.json({ error: e.message }, { status: e.status });
    if (e instanceof RuleError) return NextResponse.json({ error: e.message }, { status: 409 });
    after(() => captureError(e, { op }));
    return NextResponse.json({ error: "Xatolik, yana urinib ko'ring" }, { status: 500 });
  }
}
