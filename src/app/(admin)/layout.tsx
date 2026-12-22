import type { Viewport } from "next";
import { Onest } from "next/font/google";
import "./admin.css";

const text = Onest({ subsets: ["latin", "cyrillic"], variable: "--text", display: "swap" });
export const metadata = { title: "GURUHBOSH boshqaruvi", robots: { index: false } };
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <div className={`panel ${text.variable}`}>{children}</div>;
}
