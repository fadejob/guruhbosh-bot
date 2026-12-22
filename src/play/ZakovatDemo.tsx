"use client";
/** Made-up Zakovat for the local preview page: the real screens, an in-memory server. */
import { useMemo } from "react";
import { READ_MS, hopsBetween, nextFree, spinMs, type ZkView } from "@/modules/zakovat/view";
import { Toaster } from "./ui";
import { Zakovat, type Still, type ZkSource } from "./Zakovat";

const QUESTIONS = [
  {
    question: "XIX asrda Angliyada pochta xizmati xatni olgan odamdan haq olgan. Ba'zilar konvert sirtiga mayda belgilar qo'yib, xatni ochmasdan qaytarib yuborishgan. Shu ayyorlikka chek qo'yish uchun qanday yangilik joriy etildi?",
    options: ["Oldindan to'lanadigan pochta markasi", "Konvertni ochib tekshirish", "Xat og'irligiga qarab soliq", "Pochtachilarga mukofot"],
  },
  {
    question: "Qadimgi qal'alarning ko'pchiligida aylanma zinapoyalar soat mili bo'ylab yuqoriga ko'tarilgan. Himoyachilar yuqoridan turib jang qilgani uchun bu ularga qanday ustunlik bergan?",
    options: ["O'ng qo'l bilan qilich siltash uchun joy qolgan", "Zinapoya tezroq qurilgan", "Yuqoriga yorug'lik ko'proq tushgan", "Dushman adashib qolgan"],
  },
  {
    question: "Shamol generatorlari bahor va kuzda ba'zi kunlari ataylab to'xtatib qo'yiladi. Ayni shu fasllarda kimni asrash uchun shunday qilinadi?",
    options: ["Ko'chib o'tayotgan qushlarni", "Parraklarni muzlashdan", "Yaqin atrofdagi asalarilarni", "Elektr tarmog'ini ortiqcha yukdan"],
  },
];

const DAY = 864e5;
/** Next Monday 14:00 on this computer's clock, where the results really come out. */
function nextMonday(now: number): number {
  const d = new Date(now);
  d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7));
  d.setHours(14, 0, 0, 0);
  return d.getTime();
}
function fake(scenario: string): ZkSource {
  const now = Date.now();
  const total = 20;
  const v: ZkView = {
    state: scenario === "soon" ? "soon" : scenario === "closed" ? "closed" : "open",
    opensAt: scenario === "soon" ? now + 2 * DAY + 5 * 36e5 : now - 9 * 36e5,
    closesAt: now + 15 * 36e5,
    resultsAt: nextMonday(now),
    texts: 11,
    total: scenario === "soon" ? 0 : total,
    taken: scenario === "soon" ? [] : [2, 3, 5, 8, 9, 11, 14, 17, 18],
    mine: scenario === "done" || scenario === "closed" ? [5, 11, 17] : [],
    quota: scenario === "soon" ? 0 : 3,
    members: 7,
    current: null,
    now,
  };
  let k = 0;
  if (scenario === "read" || scenario === "options") {
    v.current = { n: 12, stopAt: 12, question: QUESTIONS[0].question, startedAt: now - (scenario === "read" ? 6000 : READ_MS + 4000), options: scenario === "options" ? QUESTIONS[0].options : null, choice: null };
    v.taken.push(12);
    v.mine.push(12);
  }
  const view = (): ZkView => {
    const c = v.current;
    const ready = c && Date.now() - c.startedAt >= READ_MS;
    return { ...v, now: Date.now(), taken: [...v.taken], mine: [...v.mine], current: c && { ...c, options: ready ? QUESTIONS[k % QUESTIONS.length].options : null } };
  };
  const wait = <T,>(x: T) => new Promise<T>((r) => setTimeout(() => r(x), 250));
  return {
    load: () => wait(view()),
    spin: () => {
      // as the server does: the arrow stops on any sector; from a played one it moves on clockwise to the first free one
      const stopAt = 1 + Math.floor(Math.random() * total);
      const n = nextFree(stopAt, total, new Set(v.taken));
      if (n === null) return wait(view());
      k++;
      v.taken.push(n);
      v.mine.push(n);
      v.current = { n, stopAt, question: QUESTIONS[k % QUESTIONS.length].question, startedAt: Date.now() + spinMs(hopsBetween(stopAt, n, total)), options: null, choice: null };
      return wait(view());
    },
    answer: (choice) => {
      if (v.current) v.current = { ...v.current, choice };
      return wait(view());
    },
  };
}

export function Demo({ scenario, at, stopAt = 8 }: { scenario: string; at?: number; stopAt?: number }) {
  const source = useMemo(() => fake(scenario), [scenario]);
  return (
    <div className="app">
      <Zakovat source={source} onExit={() => location.assign("?s=open")} still={at === undefined ? undefined : ({ stopAt, n: nextFree(stopAt, 20, new Set([2, 3, 5, 8, 9, 11, 14, 17, 18])) ?? stopAt, at } satisfies Still)} />
      <Toaster />
    </div>
  );
}
