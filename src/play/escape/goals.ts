/** What the team can do right now, in plain words, and who of them should do which part. Only what the screen already shows: no answers. */
import type { ItemId, RoomId, SpotId } from "@/modules/arcade/escape/covers";
import type { EscapeView } from "@/modules/arcade/rules/escape";

export interface Goal {
  room: RoomId;
  spot: SpotId;
  text: string;
}

/** Every step open now, in the order a team would best take them (pure). */
export function goalsOf(g: Pick<EscapeView, "flags" | "taken">): Goal[] {
  const has = (f: string) => (g.flags as string[]).includes(f);
  const got = (i: ItemId) => g.taken.includes(i);
  const out: Goal[] = [];
  const add = (room: RoomId, spot: SpotId, text: string) => out.push({ room, spot, text });
  if (!got("key")) {
    if (!got("lens")) add("archive", "desk", "Yozuv stolini oching va mis lupani oling.");
    if (!has("folder")) add("archive", "desk", "Yozuv stolidagi papkani surib qo'ying: ostida xarita bo'lagi bor.");
    else if (!got("map_a")) add("archive", "desk", "Yozuv stolidagi xarita bo'lagini oling.");
    if (!has("globe")) add("archive", "globe", "Globusni barmoq bilan aylantiring va belgilangan yulduzni toping.");
    else if (!got("map_b")) add("archive", "globe", "Globusdan chiqqan xarita bo'lagini oling.");
    if (!has("frame")) add("archive", "wall", "Devor xaritasining ramkasini surib ko'ring.");
    else if (!got("map_c")) add("archive", "wall", "Ramka ortidagi xarita bo'lagini oling.");
    if (got("map_a") && got("map_b") && got("map_c") && !has("map")) add("archive", "desk", "Uch bo'lakni birlashtiring: pastdagi bo'lakni bosing, \"Ko'rish\" ni tanlang va bo'laklarni joyiga suring.");
    if (has("map") && !has("orrery")) add("archive", "orrery", "Uch halqali asbobning halqalarini xaritadagi belgilar tartibida aylantiring. Mayda yozuvni lupa bilan o'qing.");
    if (has("orrery")) add("archive", "orrery", "Asbob ichidan jez kalitni oling: u Ustaxonani ochadi.");
    return out;
  }
  if (has("orrery") && !got("blueprint")) add("archive", "orrery", "Asbob ichidagi elektr chizmasini ham oling: u Ustaxonada kerak.");
  if (!has("power")) {
    if (!has("cabinet")) add("workshop", "cabinet", "Jez kalitni temir shkafga soling: pastda kalitni bosing, keyin shkafni.");
    else if (!got("cables")) add("workshop", "cabinet", "Shkafdagi kabellarni oling.");
    else add("workshop", "panel", "Taqsimot qutisida kabellarni joylang va burang: generator toki radio, teleskop va eshikka yetsin. Chizmaga qarang.");
    return out;
  }
  if (!has("freq")) return [{ room: "dome", spot: "telescope", text: "Yulduz xaritasini teleskopga tuting: to'rt yulduzni nishonga keltiring va fokusni tiniqlashtiring." }];
  if (!has("tuned")) return [{ room: "control", spot: "radio", text: "Radioni teleskop topgan chastotaga sozlang." }];
  if (!has("signal")) return [{ room: "control", spot: "telegraph", text: "Radioda eshitilgan signalni telegraf kalitida xuddi shunday qaytaring: qisqa va uzun bosib." }];
  return [{ room: "control", spot: "exit", text: "Asosiy chiqish: jez kalitni qulfga soling, g'ildirakni buring va richagni torting." }];
}

/** The step of this person: parallel steps are shared out by the order people sit at the table, so nobody does the same thing twice (pure). */
export function myGoal(g: Pick<EscapeView, "flags" | "taken" | "seats">, uid: string): Goal | null {
  const all = goalsOf(g);
  if (!all.length) return null;
  const people = g.seats.filter((s) => !s.gone && !s.bot);
  const i = Math.max(0, people.findIndex((s) => s.id === uid));
  return all[i % all.length];
}
