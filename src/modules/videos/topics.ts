/** Hand-made topic map used by the video search: what people say → which words the channel's captions use. */
import { foldedWords, wordMatches } from "../../lib/uzbek";

export interface Topic {
  id: string;
  /** folded word prefixes that reveal the topic in a chat message */
  keys: string[];
  /** Latin words to search for (the Cyrillic form is generated) */
  search: string[];
  related: string[];
}

const t = (id: string, keys: string, search: string, related: string): Topic => ({
  id,
  keys: keys.split(" "),
  search: search.split(","),
  related: related.split(" "),
});

export const TOPICS: Topic[] = [
  t("dost", "dost ortoq jora ogayn bratan jigar", "do'st,dosting,jo'ra,o'rtoq", "qarz sayohat oyin"),
  t("qarz", "qarz nasiya kredit", "qarz,qarzdor", "pul dost"),
  t("pul", "pul oylik maosh million dollar boy", "pul,oylik,boy", "ish qarz"),
  t("ish", "ish boshliq ofis xodim direktor majlis", "ishxona,boshliq,ishchi", "pul dangasa uyqu"),
  t("uyqu", "uyqu uxla uyg yotoq", "uyqu,uxlash", "dangasa dars"),
  t("dangasa", "dangasa erin bekorchi yalqov", "dangasa,erinchoq", "uyqu ish"),
  t("dars", "dars maktab imtixon sinf oqi baxo talaba universitet kontrolni", "dars,maktab,talaba", "oqituvchi uyqu bola"),
  t("oqituvchi", "oqituvchi ustoz domla", "o'qituvchi,ustoz", "dars bola"),
  t("bola", "bola ogil farzand chaqaloq", "bola,bolalar", "dars ota"),
  t("ota", "ota dada ona oyi", "dada,ona,ota", "bola qaynona"),
  t("er-xotin", "xotin er uylan oila turmush", "xotin,erkak,er xotin", "qaynona toy kelin"),
  t("qaynona", "qaynona kuyov qaynota", "qaynona,kuyov", "kelin er-xotin"),
  t("kelin", "kelin", "kelin", "qaynona toy"),
  t("toy", "toy nikox sovchi", "to'y,kelin kuyov", "kelin raqs"),
  t("raqs", "raqs oyna musiqa qoshiq", "raqs,qo'shiq", "toy"),
  t("sevgi", "sevgi seva sevib oshiq uchrashuv", "sevgi,sevgan", "er-xotin telefon"),
  t("telefon", "telefon internet instagram tiktok telegram layk", "telefon,internet", "sevgi er-xotin"),
  t("mashina", "mashina moshina cobalt gentra malibu shofer xaydovchi yol gai probka", "mashina,haydovchi,shofyor", "yoqilgi sayohat"),
  t("yoqilgi", "benzin metan gaz propan", "metan,benzin,gaz", "mashina qish"),
  t("futbol", "futbol gol myach darvoza messi ronaldo jamoa", "futbol,futbolchi", "sport dost"),
  t("sport", "sport zal boks kurash yugur mashq", "sport,boks,mashq", "futbol"),
  t("ovqat", "ovqat osh somsa palov non choy qorin och shashlik lavash", "osh,somsa,ovqat,choy", "dieta mehmon"),
  t("dieta", "dieta ozish semir vazn", "dieta,ozish", "ovqat sport"),
  t("mehmon", "mexmon", "mehmon", "ovqat ota"),
  t("bozor", "bozor magazin sotuv narx savdo", "bozor,sotuvchi", "pul"),
  t("kechikish", "kechik kech kutib kutyap kutdi", "kutish,kech qolgan,soat", "dost uyqu"),
  t("bahona", "baxona aldadi yolgon alda", "yolg'on,aldash,bahona", "kechikish dost"),
  t("qish", "qish sovuq qor muz isitgich", "qish,sovuq", "yoqilgi uyqu"),
  t("hayvon", "mushuk kuchuk eshak qoy sigir xoroz tovuq maymun", "mushuk,kuchuk,eshak", "qishloq"),
  t("qishloq", "qishloq dala moshin traktor", "qishloq,dala", "hayvon"),
  t("sayohat", "sayoxat dengiz togga samolyot dam", "sayohat,samolyot,dengiz", "dost mashina"),
  t("oyin", "oyin pubg pleysteyshn kompyuter", "o'yin,o'yinchi", "bola dost"),
  t("sartarosh", "soch sartarosh soqol", "sartarosh,soch", "ish"),
  t("doktor", "doktor shifokor tish ukol", "doktor,tish", "qorquv"),
  t("qorquv", "qorq choch", "qo'rqoq,qo'rqinchli", "dost hayvon"),
  t("prikol", "prikol kulgi xazil latifa yumor", "prikol,latifa,hazil", "dost er-xotin"),
];

export const topicById = new Map(TOPICS.map((x) => [x.id, x]));

/** Topics present in a text, by word prefix (short keys must match the whole word). */
export function detectTopics(text: string): Topic[] {
  const words = foldedWords(text);
  return TOPICS.filter((topic) => topic.keys.some((k) => words.some((w) => wordMatches(w, k))));
}
