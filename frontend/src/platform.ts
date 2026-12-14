// Where the game runs: inside Telegram (Mini App), in the App Store / Google Play app (Capacitor), or a browser.
// The native apps bundle the web build; their API server comes from VITE_API_BASE at build time.
import { Capacitor } from "@capacitor/core";

export type Platform = "ios" | "android" | "web";

export const isNative: boolean = Capacitor.isNativePlatform();
export const platform: Platform = isNative ? (Capacitor.getPlatform() as Platform) : "web";

/** "" in Telegram / browser (same origin), e.g. "https://play.gemclash.app" in the apps. */
export const API_BASE: string = (import.meta.env.VITE_API_BASE ?? "").replace(/\/$/, "");

export function apiUrl(path: string): string {
  return path.startsWith("/") ? API_BASE + path : path;
}

export function wsUrl(path: string): string {
  if (API_BASE) return API_BASE.replace(/^http/, "ws") + path;
  const proto = location.protocol === "https:" ? "wss" : "ws";
  return `${proto}://${location.host}${path}`;
}

