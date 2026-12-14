// Sign in with Apple (iOS) and Google (Android) in the store apps. The ID token goes to the server,
// which checks it against Apple's / Google's keys (backend/app/accounts.py).
import { SocialLogin } from "@capgo/capacitor-social-login";
import { api } from "../api";
import { deviceSecret } from "./device";

const GOOGLE_WEB_CLIENT_ID: string = import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID ?? "";

export const googleReady = () => GOOGLE_WEB_CLIENT_ID !== "";

/** Returns true when the device now plays on another (older) account: the app restarts into it. */
export async function signIn(provider: "apple" | "google"): Promise<boolean> {
  let idToken: string | null = null;
  let code: string | undefined;
  if (provider === "apple") {
    await SocialLogin.initialize({ apple: {} });
    const r = await SocialLogin.login({ provider: "apple", options: { scopes: ["name"] } });
    const res = r.result as { idToken: string | null; authorizationCode?: string };
    idToken = res.idToken;
    code = res.authorizationCode;
  } else {
    await SocialLogin.initialize({ google: { webClientId: GOOGLE_WEB_CLIENT_ID, mode: "online" } });
    const r = await SocialLogin.login({ provider: "google", options: { scopes: ["profile"] } });
    idToken = (r.result as { idToken?: string | null }).idToken ?? null;
  }
  if (!idToken) throw new Error("no_id_token");
  const res = await api.authProvider(provider, { id_token: idToken, authorization_code: code, device_secret: await deviceSecret() });
  return res.switched;
}

export async function redeemTelegramCode(code: string): Promise<void> {
  await api.authLinkCode(code, await deviceSecret());
}
