import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { App } from "@/play/App";
import "@/play/play.css";

export const metadata: Metadata = { title: "GURUHBOSH o'yinlar", description: "UNO, Mafiya, Shashka, Sakrash va Ping-pong" };
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 1, viewportFit: "cover" };

export default function PlayPage() {
  return (
    <>
      <Script src="https://telegram.org/js/telegram-web-app.js" strategy="afterInteractive" />
      <App />
    </>
  );
}
