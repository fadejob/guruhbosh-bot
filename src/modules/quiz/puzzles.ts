/** Logic questions: a hand-checked bank plus generators whose answer is computed, so the key is never wrong. */
import bank from "../../data/logic.json";

export interface Puzzle {
  id: string;
  question: string;
  options: string[]; // the right one is first; shuffled before posting
  explanation: string;
}
type Rand = () => number;
const NAMES = ["Aziz", "Bobur", "Sardor", "Jasur", "Dilshod", "Otabek"];
const DAYS = ["dushanba", "seshanba", "chorshanba", "payshanba", "juma", "shanba", "yakshanba"];

/** The answer and three different believable wrong numbers. */
function near(answer: number, wrong: number[], unit = ""): string[] {
  const list = [answer];
  for (const n of [...wrong, answer + 1, answer + 2, answer + 3, answer + 4]) if (n > 0 && !list.includes(n) && list.length < 4) list.push(n);
  return list.map((n) => `${n}${unit}`);
}
const shuffled = <T>(list: T[], r: Rand): T[] => list.map((x) => ({ x, k: r() })).sort((a, b) => a.k - b.k).map((o) => o.x);

const GENERATORS: ((int: (a: number, b: number) => number, r: Rand) => Puzzle)[] = [
  (int) => {
    const [a, k, c] = [int(2, 6), int(2, 3), int(1, 4)];
    const s = [a];
    while (s.length < 6) s.push(s[s.length - 1] * k + c);
    return { id: `mul-${a}-${k}-${c}`, question: `${s.slice(0, 5).join(", ")}, ... Keyingi son qaysi?`, options: near(s[5], [s[4] * k, s[5] + k, s[4] + s[3]]), explanation: `Har son ${k} ga ko'paytirilib, ${c} qo'shiladi.` };
  },
  (int) => {
    const [a, b] = [int(3, 9), int(2, 5)];
    const s = [a];
    for (let i = 0; i < 5; i++) s.push(s[i] + b * (i + 1));
    return { id: `step-${a}-${b}`, question: `${s.slice(0, 5).join(", ")}, ... Keyingi son qaysi?`, options: near(s[5], [s[4] + b * 4, s[5] + b, s[5] - 1]), explanation: `Farq har safar ${b} taga oshadi: +${b}, +${b * 2}, +${b * 3}...` };
  },
  (int) => {
    const [son, k, years] = [int(4, 12), int(3, 5), int(2, 9)];
    const father = son * k;
    return { id: `age-${son}-${k}-${years}`, question: `Ota o'g'lidan ${k} baravar katta, yoshlari yig'indisi ${father + son}. ${years} yildan keyin ota nechchi yoshda bo'ladi?`, options: near(father + years, [father, father + son, father + years * 2]), explanation: `Hozir o'g'il ${son}, ota ${father} yoshda. ${father} + ${years} = ${father + years}.` };
  },
  (int) => {
    const [d, n] = [int(0, 6), int(20, 120)];
    const right = DAYS[(d + n) % 7];
    return { id: `day-${d}-${n}`, question: `Bugun ${DAYS[d]}. ${n} kundan keyin haftaning qaysi kuni bo'ladi?`, options: [right, ...[1, 2, 6].map((x) => DAYS[(d + n + x) % 7])], explanation: `${n} ni 7 ga bo'lsak, ${n % 7} qoldiq qoladi: shuncha kun oldinga sanaymiz.` };
  },
  (int) => {
    const [people, days, k] = [int(2, 6) * 2, int(3, 9) * 2, 2];
    return { id: `work-${people}-${days}`, question: `${people} ta usta devorni ${days} kunda quradi. ${people * k} ta usta xuddi shunday devorni necha kunda quradi?`, options: near(days / k, [days * k, days, days - k], " kunda"), explanation: `Usta ${k} baravar ko'p bo'lsa, vaqt ${k} baravar kam ketadi.` };
  },
  (_, r) => {
    const [a, b, c, d] = shuffled(NAMES, r);
    const facts = shuffled([`${a} ${b}dan oldin keldi`, `${b} ${c}dan oldin keldi`, `${c} ${d}dan oldin keldi`], r);
    return { id: `order-${a}-${b}-${c}-${d}`, question: `${facts.join(", ")}. Ikkinchi bo'lib kim keldi?`, options: [b, a, c, d], explanation: `Tartib: ${a}, ${b}, ${c}, ${d}.` };
  },
  (int) => {
    const [apple, pear, plum] = [int(2, 9), int(2, 9), int(2, 9)];
    return { id: `fruit-${apple}-${pear}-${plum}`, question: `3 ta olma = ${apple * 3}. Olma + 2 ta nok = ${apple + pear * 2}. Nok + shaftoli = ${pear + plum}. Olma + nok x shaftoli nechaga teng?`, options: near(apple + pear * plum, [(apple + pear) * plum, apple + pear + plum, apple * pear + plum]), explanation: `Olma ${apple}, nok ${pear}, shaftoli ${plum}. Avval ko'paytiriladi: ${pear} x ${plum} + ${apple}.` };
  },
  (int) => {
    const [heads, rabbits] = [int(8, 20), int(2, 7)];
    const legs = rabbits * 4 + (heads - rabbits) * 2;
    return { id: `legs-${heads}-${rabbits}`, question: `Hovlida tovuq va quyonlar bor: jami ${heads} ta bosh va ${legs} ta oyoq. Quyon nechta?`, options: near(rabbits, [heads - rabbits, rabbits + 2, rabbits - 1], " ta"), explanation: `Hammasi tovuq bo'lsa, ${heads * 2} oyoq bo'lardi. Ortiqcha ${legs - heads * 2} ta oyoq har quyonda 2 tadan.` };
  },
];

export function makePuzzle(rand: Rand = Math.random): Puzzle {
  const int = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
  return GENERATORS[int(0, GENERATORS.length - 1)](int, rand);
}

/** The next question this group has not seen: mostly from the bank, sometimes a computed one, for ever once the bank is used up. */
export function nextPuzzle(used: Set<string>, rand: Rand = Math.random): Puzzle {
  const left = bank.filter((q) => !used.has(q.id));
  if (left.length && rand() < 0.65) return left[Math.floor(rand() * left.length)];
  for (let i = 0; i < 50; i++) {
    const p = makePuzzle(rand);
    if (!used.has(p.id)) return p;
  }
  return left[0] ?? makePuzzle(rand);
}
