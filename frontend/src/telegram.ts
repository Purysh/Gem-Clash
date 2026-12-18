// Thin wrapper over Telegram.WebApp (https://core.telegram.org/bots/webapps).
// Everything degrades gracefully when the page is opened outside Telegram.

type Haptic = {
  impactOccurred(style: "light" | "medium" | "heavy" | "rigid" | "soft"): void;
  notificationOccurred(type: "error" | "success" | "warning"): void;
  selectionChanged(): void;
};

type WebApp = {
  initData: string;
  version: string;
  platform: string;
  colorScheme: "light" | "dark";
  ready(): void;
  expand(): void;
  isVersionAtLeast(v: string): boolean;
  disableVerticalSwipes?: () => void;
  enableClosingConfirmation?: () => void;
  disableClosingConfirmation?: () => void;
  setHeaderColor?: (c: string) => void;
  setBackgroundColor?: (c: string) => void;
  HapticFeedback?: Haptic;
  onEvent(name: string, cb: () => void): void;
  openTelegramLink?: (url: string) => void;
  openLink?: (url: string) => void;
  openInvoice?: (url: string, cb?: (status: "paid" | "cancelled" | "failed" | "pending") => void) => void;
  initDataUnsafe?: { start_param?: string };
};

declare global {
  interface Window {
    Telegram?: { WebApp?: WebApp };
  }
}

export const tg: WebApp | undefined = window.Telegram?.WebApp;
export const inTelegram = !!tg && !!tg.initData;

const prefs = {
  haptics: localStorage.getItem("ma.haptics") !== "0",
  sound: localStorage.getItem("ma.sound") !== "0",
  /** full animations; off = economy mode for weak phones */
  effects: localStorage.getItem("ma.effects") !== "0",
};

export function getPrefs() {
  return { ...prefs };
}

export function setPref(key: "haptics" | "sound" | "effects", value: boolean) {
  prefs[key] = value;
  localStorage.setItem(`ma.${key}`, value ? "1" : "0");
}

export function initTelegram() {
  if (!tg) return;
  try {
    tg.ready();
    tg.expand();
    if (tg.isVersionAtLeast("7.7")) tg.disableVerticalSwipes?.();
    if (tg.isVersionAtLeast("6.1")) {
      tg.setHeaderColor?.("#0b1519");
      tg.setBackgroundColor?.("#0b1519");
    }
  } catch {
    /* older clients */
  }
}

export function haptic(kind: "tap" | "match" | "big" | "error" | "success" | "warning") {
  if (!prefs.haptics) return;
  const h = tg?.HapticFeedback;
  if (h && tg?.isVersionAtLeast("6.1")) {
    if (kind === "tap") h.selectionChanged();
    else if (kind === "match") h.impactOccurred("light");
    else if (kind === "big") h.impactOccurred("heavy");
    else h.notificationOccurred(kind);
  } else if (navigator.vibrate) {
    navigator.vibrate(kind === "big" ? 40 : kind === "error" ? [20, 40, 20] : 10);
  }
}

export function setClosingConfirmation(on: boolean) {
  if (!tg || !tg.isVersionAtLeast("6.2")) return;
  if (on) tg.enableClosingConfirmation?.();
  else tg.disableClosingConfirmation?.();
}

/** Deep-link payload: Telegram start_param, or ?startapp= when opened via the bot button. */
export function startParam(): string | null {
  const p = tg?.initDataUnsafe?.start_param || new URLSearchParams(location.search).get("startapp");
  return p && /^[A-Za-z0-9_-]{1,64}$/.test(p) ? p : null;
}

const BOT = (import.meta.env.VITE_BOT_USERNAME as string | undefined) || "GemClash_bot";
const APP = import.meta.env.VITE_APP_NAME as string | undefined;

/** Link a friend can open to join a duel, or null when the bot is not configured. */
export function duelLink(code: string): string | null {
  return appLink(`duel_${code}`);
}

/** Direct link that opens the game itself (the bot's Main Mini App) with a start payload. */
export function appLink(payload: string): string {
  return APP ? `https://t.me/${BOT}/${APP}?startapp=${payload}` : `https://t.me/${BOT}?startapp=${payload}`;
}

/** Open an outside link (WhatsApp, Viber...) from inside Telegram or a browser. */
export function openOutside(url: string) {
  if (tg?.openLink) tg.openLink(url);
  else window.open(url, "_blank", "noopener");
}

/** The phone's own share sheet (any messenger); false when the webview has none. */
export async function systemShare(url: string, text: string): Promise<boolean> {
  if (!navigator.share) return false;
  try {
    await navigator.share({ text, url });
    return true;
  } catch (e) {
    return (e as Error)?.name === "AbortError";
  }
}

export function shareLink(url: string, text: string): boolean {
  const share = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
  if (tg?.openTelegramLink && tg.isVersionAtLeast("6.1")) {
    tg.openTelegramLink(share);
    return true;
  }
  window.open(share, "_blank", "noopener");
  return true;
}
