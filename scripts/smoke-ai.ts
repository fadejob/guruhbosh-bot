/** Live smoke test of every Mistral capability the bot uses. Run: npx tsx scripts/smoke-ai.ts */
import { writeFileSync } from "node:fs";
import { chat, embed, generateImage, moderate } from "../src/modules/ai/mistral";
import { aiStructured, ComedianDecision } from "../src/modules/ai/schemas";
import { PERSONA } from "../src/modules/ai/persona";
import { overlayCaption } from "../src/modules/memes/meme";
import { redis } from "../src/lib/infra";

const t0 = Date.now();
const c = await chat([{ role: "user", content: "Bir so'z bilan javob ber: salom" }], { maxTokens: 10 });
console.log("chat ok", c.model, c.latencyMs + "ms", JSON.stringify(c.text));
const d = await aiStructured(ComedianDecision, [
  { role: "system", content: PERSONA },
  { role: "user", content: 'Ali [ID 1]: "bugun yana ishga kechikdim, avtobus kelmadi". Hazil bilan javob ber. JSON {"action":"text","text":"...","meme_idea":null,"reason":"..."}' },
]);
console.log("comedian ok", d.meta.latencyMs + "ms", d.data);
const e = await embed(["futbol", "football"]);
console.log("embed ok dims", e[0].length);
console.log("moderation", await moderate("salom do'stlar"));
const img = await generateImage("a cartoon cat waiting for a late bus at a rainy Tashkent bus stop, comic style");
const meme = await overlayCaption(img, "avtobus kutyapman 3 soatdan beri");
writeFileSync("storage/smoke-meme.jpg", meme);
console.log("image ok bytes", img.length, "total", Date.now() - t0, "ms");
redis().disconnect();
