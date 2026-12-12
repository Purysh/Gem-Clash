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
};

export function getPrefs() {
  return { ...prefs };
}

export function setPref(key: "haptics" | "sound", value: boolean) {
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
      tg.setHeaderColor?.("#140d2b");
      tg.setBackgroundColor?.("#140d2b");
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
