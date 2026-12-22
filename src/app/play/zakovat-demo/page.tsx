/** Local preview of the Zakovat screens with made-up data: /play/zakovat-demo?s=soon|open|read|options|done|closed, or ?s=open&t=<ms>&stop=<sector> for the spinning top frozen at that moment of a push that stops on that sector. Never served in production. */
import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { Onest, Sofia_Sans_Extra_Condensed } from "next/font/google";
import { Demo } from "@/play/ZakovatDemo";
import "@/play/play.css";

const display = Sofia_Sans_Extra_Condensed({ weight: "800", subsets: ["latin", "cyrillic"], variable: "--display", display: "swap" });
const text = Onest({ subsets: ["latin", "cyrillic"], variable: "--text", display: "swap" });

export const metadata: Metadata = { title: "Zakovat: ko'rinish" };
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 1, viewportFit: "cover" };

export default async function ZakovatDemoPage({ searchParams }: { searchParams: Promise<{ s?: string; t?: string; stop?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { s, t, stop } = await searchParams;
  return (
    <div className={`${display.variable} ${text.variable}`}>
      <Demo scenario={s ?? "open"} at={t === undefined ? undefined : Number(t)} stopAt={stop === undefined ? undefined : Number(stop)} />
    </div>
  );
}
