/**
 * Import Telegram Desktop HTML exports into Supabase.
 *   npx tsx scripts/import-export.ts "<export dir>" ["<export dir>" ...]
 * Overlapping exports are deduplicated. History is linked automatically to the group
 * with the same title once the bot is in it (or immediately if it already is).
 */
import { importExportDir } from "../src/modules/history/history";
import { prisma, redis } from "../src/lib/infra";

const dirs = process.argv.slice(2);
if (!dirs.length) {
  console.error("usage: tsx scripts/import-export.ts <dir> [dir...]");
  process.exit(1);
}
for (const d of dirs) {
  const r = await importExportDir(d);
  console.log(`${d}\n  title=${r.title} parsed=${r.parsed} new=${r.inserted} linkedGroup=${r.linkedGroupId ?? "pending (bot not in group yet)"}`);
}
const total = await prisma.importedMessage.count();
const voices = await prisma.importedMessage.count({ where: { kind: "voice", mediaPath: { not: null } } });
console.log(`imported_messages total=${total}, voice files copied=${voices}`);
await prisma.$disconnect();
redis().disconnect();
