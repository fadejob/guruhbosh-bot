import type { Metadata, Viewport } from "next";
import { Onest, Sofia_Sans_Extra_Condensed } from "next/font/google";
import Script from "next/script";
import { App } from "@/play/App";
import "@/play/play.css";

const display = Sofia_Sans_Extra_Condensed({ weight: "800", subsets: ["latin", "cyrillic"], variable: "--display", display: "swap" });
const text = Onest({ subsets: ["latin", "cyrillic"], variable: "--text", display: "swap" });

export const metadata: Metadata = { title: "GURUHBOSH o'yinlar", description: "UNO, Xodilka, X-O, Mafiya, Shashka, Sakrash va Ping-pong" };
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 1, viewportFit: "cover" };

export default function PlayPage() {
  return (
    <div className={`${display.variable} ${text.variable}`}>
      <Script src="https://telegram.org/js/telegram-web-app.js" strategy="afterInteractive" />
      <App />
    </div>
  );
}
