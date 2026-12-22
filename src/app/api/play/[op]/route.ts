/** The web app's whole API in one function, so it stays warm: POST /api/play/<op> with a JSON body. */
import { NextResponse, after } from "next/server";
import { captureError } from "@/lib/infra";
import { rateLimit } from "@/lib/kv";
import { PlayError, openSession, readToken, startGroup, type Me } from "@/modules/arcade/auth";
import { liveConfig } from "@/modules/arcade/live";
import { RuleError, actRoom, createRoom, joinRoom, leaveRoom, openRooms, roomUrl, waitRoom } from "@/modules/arcade/rooms";
import { GAMES, board, myStats, saveSolo } from "@/modules/arcade/scores";
import { escapeHtml } from "@/modules/mentions/mentions";
import { botInfo, tg } from "@/modules/telegram/api";
import { BLOCKED_PLAY, isBlocked } from "@/modules/moderation/abuse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const home = async (me: Me) => {
  const [rooms, stats] = await Promise.all([openRooms(me.gid), myStats(me)]);
  return { rooms, stats };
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
    if (await isBlocked(me.uid)) throw new PlayError(BLOCKED_PLAY, 403); // blocked for swearing: no game at all for two days
    const id = String(b.room ?? "");
    switch (op) {
      case "home":
        return NextResponse.json(await home(me));
      case "rooms":
        return NextResponse.json({ rooms: await openRooms(me.gid) });
      case "board":
        return NextResponse.json({ rows: await board(me.gid, b.game === "all" || GAMES.includes(b.game) ? b.game : "all", String(b.period)) });
      case "create":
        return NextResponse.json(await createRoom(me, String(b.type), b.option ? String(b.option) : undefined, b.rival === true));
      case "join":
        return NextResponse.json(await joinRoom(me, id));
      case "leave":
        await leaveRoom(me, id);
        return NextResponse.json({ ok: true });
      case "act":
        return NextResponse.json(await actRoom(me, id, (b.action ?? {}) as Record<string, unknown>));
      case "link":
        return NextResponse.json({ url: await roomUrl(id) });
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
