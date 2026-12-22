/** Telegram glue. The page never waits for Telegram's script: launch data is read straight from the address. */
interface TgApp {
  ready(): void;
  expand(): void;
  disableVerticalSwipes?(): void;
  setHeaderColor?(c: string): void;
  setBackgroundColor?(c: string): void;
  openTelegramLink?(url: string): void;
  isVersionAtLeast?(v: string): boolean;
  /** Bot API 8.0: opens the chat picker with a message the bot has prepared */
  shareMessage?(id: string, done?: (sent: boolean) => void): void;
  BackButton?: { show(): void; hide(): void; onClick(f: () => void): void; offClick(f: () => void): void };
  HapticFeedback?: { impactOccurred(s: "light" | "medium" | "heavy"): void; notificationOccurred(s: "success" | "error" | "warning"): void; selectionChanged(): void };
}
export const tgApp = (): TgApp | undefined => (window as unknown as { Telegram?: { WebApp?: TgApp } }).Telegram?.WebApp;

function launch(name: string): string {
  const hash = new URLSearchParams(location.hash.slice(1));
  const fresh = hash.get(name);
  try {
    if (fresh) sessionStorage.setItem(name, fresh);
    return fresh ?? sessionStorage.getItem(name) ?? "";
  } catch {
    return fresh ?? "";
  }
}
export const initData = () => launch("tgWebAppData");

/** Follow the Telegram theme (light or dark), judged by its background colour. */
export function applyTheme() {
  let dark = matchMedia("(prefers-color-scheme: dark)").matches;
  try {
    const bg = (JSON.parse(launch("tgWebAppThemeParams")) as { bg_color?: string }).bg_color ?? "";
    const n = parseInt(bg.slice(1), 16);
    if (bg.length === 7) dark = (n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11 < 128;
  } catch {
    /* opened outside Telegram */
  }
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}
export const themeColor = () => (document.documentElement.dataset.theme === "dark" ? "#17181a" : "#f1efea");

let chrome = "";
/** Colour Telegram's own header like the screen under it. Called again without a colour once Telegram's script is there. */
export function paintChrome(color?: string) {
  if (color) chrome = color;
  if (!chrome) return;
  tgApp()?.setHeaderColor?.(chrome);
  tgApp()?.setBackgroundColor?.(chrome);
}

// Blocks on purpose: Telegram's functions return an object, which React would take for an effect's clean-up.
export const haptic = {
  tap() {
    tgApp()?.HapticFeedback?.selectionChanged();
  },
  hit(s: "light" | "medium" | "heavy" = "light") {
    tgApp()?.HapticFeedback?.impactOccurred(s);
  },
  end(s: "success" | "error" | "warning") {
    tgApp()?.HapticFeedback?.notificationOccurred(s);
  },
};

/** Send a message the bot prepared, with its buttons; false where this Telegram cannot. */
export function shareMessage(id: string): boolean {
  const app = tgApp();
  if (!app?.shareMessage || !app.isVersionAtLeast?.("8.0")) return false;
  try {
    app.shareMessage(id);
    return true;
  } catch {
    return false;
  }
}

export function openTg(url: string) {
  const app = tgApp();
  if (app?.openTelegramLink) app.openTelegramLink(url);
  else window.open(url, "_blank");
}
