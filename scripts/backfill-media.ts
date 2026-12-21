/** Store already-imported voice files in the DB (needed when the worker runs serverless). */
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { prisma } from "../src/lib/infra";
import { env } from "../src/lib/env";

const rows = await prisma.importedMessage.findMany({ where: { mediaPath: { not: null }, mediaData: null }, select: { id: true, mediaPath: true } });
let n = 0;
for (const r of rows) {
  const f = path.resolve(env().LOCAL_STORAGE_DIR, r.mediaPath!);
  if (!existsSync(f)) continue;
  await prisma.importedMessage.update({ where: { id: r.id }, data: { mediaData: readFileSync(f) } });
  n++;
}
console.log(`stored ${n}/${rows.length} voice files in DB`);
await prisma.$disconnect();
