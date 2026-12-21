/** Pure helpers for answer matching (unit-tested). */

export function normalizeAnswer(s: string): string {
  return s
    .toLowerCase()
    .replace(/[ʻʼ’‘`´']/g, "'")
    .replace(/o'/g, "o")
    .replace(/g'/g, "g")
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

/** True if the guess matches the answer or one of its aliases (typo tolerant). */
export function isCorrectGuess(guess: string, answer: string, aliases: string[] = []): boolean {
  const g = normalizeAnswer(guess);
  if (!g) return false;
  for (const cand of [answer, ...aliases]) {
    const c = normalizeAnswer(cand);
    if (!c) continue;
    if (g === c) return true;
    if (c.length >= 5 && g.includes(c)) return true;
    const tol = c.length <= 4 ? 0 : c.length <= 8 ? 1 : 2;
    if (levenshtein(g, c) <= tol) return true;
  }
  return false;
}

/** Word chain rule: next word must start with the last letter of the previous word. */
export function lastLetter(word: string): string {
  const w = normalizeAnswer(word).replace(/[^\p{L}]/gu, "");
  // skip soft endings that rarely start words
  const trimmed = w.replace(/[ьъ]+$/u, "");
  return trimmed.slice(-1);
}

export function isValidChainWord(word: string, previous: string | null, used: string[]): { ok: boolean; why?: string } {
  const w = normalizeAnswer(word);
  if (!/^\p{L}{2,30}$/u.test(w)) return { ok: false, why: "bitta so'z bo'lishi kerak" };
  if (used.includes(w)) return { ok: false, why: "bu so'z ishlatilgan" };
  if (previous) {
    const need = lastLetter(previous);
    if (need && w[0] !== need) return { ok: false, why: `"${need}" harfi bilan boshlanishi kerak` };
  }
  return { ok: true };
}

export function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
