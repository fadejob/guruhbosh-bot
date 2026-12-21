/** Read the imported chat history into group memory now (instead of waiting for scheduler ticks). */
import { prisma } from "../src/lib/infra";
import { digestImported } from "../src/modules/history/history";

const groupId = BigInt(process.argv[2] ?? "0");
if (!groupId) throw new Error("usage: tsx scripts/digest-history.ts <groupId>");
let total = 0;
for (let round = 0; round < 20; round++) {
  const n = await digestImported(groupId, 1);
  if (!n) break;
  total += n;
  console.log(`digested ${total}`);
}
const left = await prisma.importedMessage.count({ where: { groupId, processed: false } });
console.log(`done: ${total} digested, ${left} left`);
await prisma.$disconnect();
