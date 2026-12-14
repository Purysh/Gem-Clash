// The device secret behind the guest account of the store apps. Made once, kept in native storage
// (Capacitor Preferences survives WebView storage clean-ups); the server keeps only its SHA-256.
import { Preferences } from "@capacitor/preferences";

const KEY = "gc.device_secret";
let cached: string | null = null;

export async function deviceSecret(): Promise<string> {
  if (cached) return cached;
  const { value } = await Preferences.get({ key: KEY });
  if (value && /^[0-9a-f]{48}$/.test(value)) return (cached = value);
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  cached = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  await Preferences.set({ key: KEY, value: cached });
  return cached;
}
