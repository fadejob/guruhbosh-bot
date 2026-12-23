/**
 * Smart video search in public Telegram channels, straight from the channel's web preview (t.me/s/…).
 * No AI here: topic map + both alphabets → parallel searches → ad/news filter → ranking.
 */
import { env } from "../../lib/env";
import { logger } from "../../lib/infra";
import { fold, foldedWords, plainApostrophe, stem, toCyrillic, wordMatches } from "../../lib/uzbek";
import { detectTopics, type Topic } from "./topics";

export interface ChannelVideo {
  channel: string;
  postId: number;
  seconds: number;
  views: number;
  text: string; // caption without the channel's boilerplate
}
export interface QueryWord {
  word: string;
  weight: number;
}

const COMMAND = /^(video|vidyo|vide|kulgi|tashla|top|yubor|jonat|qidir|ber|kor?sat|xaqida|xaqda|mavzu|boyicha|togrisida|bitta|biror|bir|narsa|manga|menga|bizga|guruxga|iltimos|zor|yana|shu|bot|kuldir|guruxbosh|endi|xozir|bugun|kecha|ertaga|uchun|bilan|lekin|nima|qanaqa|qanday|kerak|bolgan|bolsa|boldi|edi|ekan|xam|meni|seni|sani|mani|bizni|sizlar|xamma|juda|faqat|kim|qani|deb|dedi|yoki|agar)$/;
/** Everyday verb forms ("ketdim", "kelyapti") match half the channel and say nothing about the topic. */
const COMMON_VERB = /^(kel|ket|bor|qil|qol|bol|qoti?b|tur|yur|ayt|kor|ol|ber|chiq|yegim|xech|xar)\w*(yap|vot|dim|ding|dik|di|gim|gan|miz|man|san|may|ib|b|ti|ch)\w*$|^xech$/;
const ASK_VIDEO = /\b(?:vid(?:eo|yo|io|e|os)|rolik|klip)\w*/;
const ASK_VERB = /\b(tashla|top|yubor|jonat|qidir|ber|korsat|ot|bormi|kerak|quy|qoy|qani|bolsin)\w*/;
const NO_VIDEO = /\b(?:tashlama|yuborma|berma|kerakmas|ochir|korgan|kordi|kordim|korib|tashladi|tashladim|tashlagan|yubordi|yubordim|yuborgan|nega|nimaga|kim|kimning)\b|\bkerak\s+emas/;
const JUST_VIDEO = /^(?:\W*(?:zarda\w*|bot|bitta|bita|yana|yangi|kulgili|zor|boshqa|menga|bizga|iltimos)\W+)*(?:video|vidyo|vidio|rolik|klip)(?:cha|chi)?(?:\W+(?:zarda|iltimos|plz))?\W*$/;

/** "video tashla futbol haqida" → true. */
export function isVideoRequest(text: string): boolean {
  const f = fold(text);
  if (NO_VIDEO.test(f)) return false;
  return (ASK_VIDEO.test(f) && ASK_VERB.test(f)) || JUST_VIDEO.test(f) || (/\bprikol/.test(f) && /\b(?:tashla|yubor|jonat|korsat)\w*/.test(f));
}

/** Search words of a message: its own meaningful words first, then the captions' words for each detected topic. */
export function queryWords(text: string, topics: Topic[] = detectTopics(text)): QueryWord[] {
  const own = (plainApostrophe(text.toLowerCase()).replace(/@\w+/g, " ").match(/[\p{L}']{4,}/gu) ?? [])
    .filter((w) => !COMMAND.test(fold(w)) && !ASK_VIDEO.test(fold(w)) && !ASK_VERB.test(fold(w)))
    .filter((w) => !COMMON_VERB.test(fold(w)))
    .map((w) => ({ word: stem(w), weight: 3 }));
  const mapped = topics.flatMap((x) => x.search.map((word) => ({ word, weight: 2 })));
  const seen = new Set<string>();
  return [...own.slice(0, 5), ...mapped].filter(({ word }) => {
    const k = fold(word);
    return !seen.has(k) && !!seen.add(k);
  });
}

const EMPTY_PRAISE = /^(?:kulg|prikol|qiziq|rosa|daxshat|gap yoq|zor|malades|obuna|kanal|dost|oxirigacha|korib|koring|xaxa|omma)/;
/** Does a channel caption say what happens in the clip, or only "zo'r video 😂"? (pure) */
export const tellsWhat = (caption: string): boolean => queryWords(caption, []).filter((q) => !EMPTY_PRAISE.test(fold(q.word))).length >= 3;

const decode = (s: string) =>
  s.replace(/<br\s*\/?>/g, " ").replace(/<[^>]+>/g, "").replace(/&#0?39;/g, "'").replace(/&#33;/g, "!").replace(/&quot;/g, '"').replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
const BOILERPLATE = /📊|📲|📱|👈|Ўзинг кириб|🔻|♦️|⚡️\s*Telegram|https?:|Hoziroq obuna|Ҳозироқ обуна|Бизнинг расмий|Bizning rasmiy|D[oõ]stlarga Ulashing|[\p{S}\s]*@[A-Za-z_]{4,}/u;
const views = (s: string) => Math.round(parseFloat(s) * (/M$/.test(s) ? 1e6 : /K$/.test(s) ? 1e3 : 1)) || 0;

export function parseChannelHtml(html: string, channel: string): ChannelVideo[] {
  return html
    .split('<div class="tgme_widget_message_wrap')
    .slice(1)
    .flatMap((p) => {
      const postId = Number(p.match(/data-post="[^"]*\/(\d+)"/)?.[1]);
      const d = p.match(/message_video_duration[^>]*>\s*(\d+):(\d+)/);
      if (!p.includes("message_video_player") || !postId || !d) return [];
      const raw = decode(p.match(/js-message_text"[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? "");
      const at = raw.search(BOILERPLATE);
      const text = (at < 0 ? raw : raw.slice(0, at)).trim();
      return [{ channel, postId, seconds: Number(d[1]) * 60 + Number(d[2]), views: views(p.match(/message_views">([^<]+)/)?.[1] ?? "0"), text }];
    });
}

const AD = /\b(narx|som|ming som|buyurtma|yetkazib|dostavka|chegirma|aksiya|xitoydan|sotiladi|sotuv|zakaz|onlayn|online|kafolat|garantiya|vakansiya|ishga olamiz|kurs|reklama|obuna|bonus|yutib|konkurs|telefon raqam|murojaat|sifatli|qulaylik|professional|komplekt)\w*/;
const UNFIT = /\b(vafot|marxum|qabr|oldir|olgan|oldi va|avariya|xalok|fojia|kasal|rak|operatsiya|duo|alloh|allox|namoz|quron|makka|payg|ramazon|xadis|seks|jinsiy|erkaklik|fox?ish|yalangoch|prezident|xukumat|deputat|urush|raketa|ukraina|rossiya|tabrik|muborak|assalom)\w*/;
const LAUGH = /[😂🤣😅😁😆😄😃🤪😜🤭🤓😹]/u;

/** Funny short clip rather than an advert, news or something the group should not get. */
export function isFunnyClip(v: ChannelVideo): boolean {
  if (v.seconds < 3 || v.seconds > 75 || v.text.length < 4 || v.text.length > 260) return false;
  if (/\+?998|\d{2}[ -]?\d{3}[ -]?\d{2}[ -]?\d{2}|[📞💵💰📦🚚🛒]/u.test(v.text)) return false;
  const f = fold(v.text);
  return LAUGH.test(v.text) && !AD.test(f) && !UNFIT.test(f);
}

const hit = (words: string[], q: string) => {
  const parts = foldedWords(q);
  return parts.length > 0 && parts.every((p) => words.some((w) => wordMatches(w, p)));
};

/** 0 = no query word in the caption. Own words count most, then topic words, popularity, brevity. */
export function scoreVideo(v: ChannelVideo, query: QueryWord[]): number {
  const words = foldedWords(v.text);
  const match = query.reduce((s, q) => s + (hit(words, q.word) ? q.weight : 0), 0);
  if (!match) return 0;
  return match + Math.min(2, Math.log10(v.views + 1) / 2.5) - Math.max(0, v.text.length - 90) / 80;
}

async function fetchPage(channel: string, q: string, before?: number): Promise<ChannelVideo[]> {
  const url = `https://t.me/s/${channel}?q=${encodeURIComponent(q)}${before ? `&before=${before}` : ""}`;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { "User-Agent": "Mozilla/5.0" } });
    return r.ok ? parseChannelHtml(await r.text(), channel) : [];
  } catch (e) {
    logger.warn({ e: (e as Error).message, channel }, "channel search failed");
    return [];
  }
}

export const videoChannels = () => env().VIDEO_CHANNELS.split(/[,\s]+/).map((c) => c.replace(/^@/, "")).filter(Boolean);
export const videoKey = (v: { channel: string; postId: number }) => `${v.channel}/${v.postId}`;

/** Ranked funny clips for the query; `sent` holds keys of clips the group already got. */
export async function searchVideos(query: QueryWord[], sent: Set<string>, limit = 5): Promise<ChannelVideo[]> {
  const terms = query.slice(0, 7).flatMap(({ word }) => [word.replace(/'/g, "ʻ"), toCyrillic(word)]);
  const pages = await Promise.all(
    videoChannels().flatMap((c) =>
      terms.map(async (q) => {
        const first = await fetchPage(c, q);
        // a full page of fresh posts is mostly adverts: look one page deeper
        return first.length >= 12 ? [...first, ...(await fetchPage(c, q, Math.min(...first.map((v) => v.postId))))] : first;
      }),
    ),
  );
  const unique = [...new Map(pages.flat().map((v) => [videoKey(v), v])).values()];
  return unique
    .filter((v) => !sent.has(videoKey(v)) && isFunnyClip(v))
    .map((v) => ({ v, s: scoreVideo(v, query) + Math.random() * 0.6 }))
    .filter((x) => x.s > 1)
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map((x) => x.v);
}
