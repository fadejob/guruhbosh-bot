import { cookies } from "next/headers";
import { NOTE } from "./session";

const NOTES: Record<string, [text: string, bad?: boolean]> = {
  saqlandi: ["Saqlandi"],
  ochirildi: ["O'chirildi"],
  chiqdi: ["Bot guruhdan chiqdi"],
  parol: ["Parol noto'g'ri", true],
  kop: ["Urinishlar ko'payib ketdi, 15 daqiqadan keyin qayta kiring", true],
  son: ["Saqlanmadi: sonlardan biri bo'sh yoki chegaradan tashqarida", true],
  matn: ["Saqlanmadi: matn kamida 3 harf bo'lsin", true],
  xato: ["Bajarilmadi, birozdan keyin qayta urinib ko'ring", true],
};

export async function Note() {
  const code = (await cookies()).get(NOTE)?.value;
  const note = code && Object.hasOwn(NOTES, code) ? NOTES[code] : null;
  return note && <p className={note[1] ? "note bad" : "note"} role="status">{note[0]}</p>;
}

export const when = (d: Date | null | undefined) =>
  d ? new Intl.DateTimeFormat("ru-RU", { timeZone: "Asia/Tashkent", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(d) : "hali yo'q";
