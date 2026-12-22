/**
 * Load the Zakovat texts (src/data/knowledge.json) into Supabase. Safe to run again: every text is upserted by its key.
 *   npx tsx scripts/zakovat-import.ts [--dry]
 * --dry checks the file and prints what would be written, without touching the database.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { prisma, redis } from "../src/lib/infra";

interface BankItem {
  q: string;
  o: string[]; // the first option is the right one
}
interface Entry {
  id: string;
  yonalish: string;
  sarlavha: string;
  asosiy_malumot: string;
  hayotiy_ahamiyati?: string;
  amaliy_xulosa?: string;
  manbalar: unknown[];
  tekshirilganlik?: unknown;
  bank: BankItem[];
}
interface Knowledge {
  yonalishlar: { nomi: string; bilimlar: Entry[] }[];
}

const MAX_OPTION = 60;
const dry = process.argv.includes("--dry");
const file = join(process.cwd(), "src/data/knowledge.json");
const kb = JSON.parse(readFileSync(file, "utf8")) as Knowledge;
const entries = kb.yonalishlar.flatMap((y) => y.bilimlar);

/** Everything wrong with one entry, so a bad file stops the import before anything is written (pure). */
function problems(e: Entry): string[] {
  const out: string[] = [];
  if (!e.id || !e.sarlavha || !e.asosiy_malumot) out.push("missing id, title or body");
  if (!e.manbalar?.length) out.push("no sources");
  if (!e.bank?.length) out.push("no ready questions");
  for (const [i, b] of (e.bank ?? []).entries()) {
    if (!b.q?.trim()) out.push(`question ${i + 1} is empty`);
    if (b.o?.length !== 4) out.push(`question ${i + 1} has ${b.o?.length ?? 0} options, not 4`);
    if (new Set(b.o).size !== b.o?.length) out.push(`question ${i + 1} repeats an option`);
    for (const o of b.o ?? []) if (!o.trim() || o.length > MAX_OPTION) out.push(`question ${i + 1}: option "${o}" is empty or over ${MAX_OPTION} characters`);
  }
  return out;
}

const keys = new Set<string>();
const bad: string[] = [];
for (const e of entries) {
  if (keys.has(e.id)) bad.push(`${e.id}: key used twice`);
  keys.add(e.id);
  for (const p of problems(e)) bad.push(`${e.id}: ${p}`);
}
if (bad.length) {
  console.error(`knowledge.json is not ready, nothing written:\n  ${bad.join("\n  ")}`);
  process.exit(1);
}

if (dry) {
  console.log(`ok: ${entries.length} texts, ${entries.reduce((n, e) => n + e.bank.length, 0)} ready questions (dry run, nothing written)`);
  process.exit(0);
}

let created = 0;
for (const e of entries) {
  const data = {
    direction: e.yonalish,
    title: e.sarlavha,
    body: e.asosiy_malumot,
    lesson: e.amaliy_xulosa ?? null,
    meaning: e.hayotiy_ahamiyati ?? null,
    sources: e.manbalar as object[],
    checked: (e.tekshirilganlik ?? undefined) as object | undefined,
    bank: e.bank as unknown as object[],
  };
  const before = await prisma.zakovatText.findUnique({ where: { key: e.id }, select: { id: true } });
  await prisma.zakovatText.upsert({ where: { key: e.id }, create: { key: e.id, ...data }, update: data });
  if (!before) created++;
}
const total = await prisma.zakovatText.count();
console.log(`zakovat_texts: ${created} new, ${entries.length - created} updated, ${total} in the table`);
await prisma.$disconnect();
redis().disconnect();
