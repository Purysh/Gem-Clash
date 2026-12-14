import { useEffect, useState } from "react";
import { api, getApps } from "../api";
import { isNative, platform } from "../platform";
import { haptic } from "../telegram";
import { ui } from "./MenuChrome";

type Logins = { telegram: boolean; apple: boolean; google: boolean };

/**
 * Account block of the profile.
 * In the store apps: save progress with Apple (iOS) / Google (Android), or open the Telegram account with a code.
 * In Telegram: a code for the phone app (only once the apps are in the stores).
 * Everywhere: delete the account (App Store 5.1.1(v), Google Play account deletion policy).
 */
export function Account() {
  const apps = getApps();
  const [logins, setLogins] = useState<Logins | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState("");
  const [del, setDel] = useState(false);
  useEffect(() => void api.account().then((a) => setLogins(a.logins)).catch(() => undefined), []);
  if (!logins) return null;

  const run = async (fn: () => Promise<void>, fail = "Не вийшло. Спробуйте ще раз.") => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      const c = String((e as Error)?.message ?? "");
      setMsg(c.includes("cancel") ? null : c === "bad_code" ? "Код не підходить або вже минув." : fail);
    }
    setBusy(false);
  };
  const provider = platform === "ios" ? "apple" : platform === "android" ? "google" : null;
  const saved = logins.telegram || logins.apple || logins.google;
  const showPhone = !isNative && apps?.mobile_auth && (apps.app_store_url || apps.play_store_url);

  return (
    <section className="sec8 pan8 acc8">
      <h3 className="cap8"><img src={ui("ribbon")} alt="" /><span className="gold8">Акаунт</span></h3>
      {isNative && apps?.mobile_auth && (
        <>
          <p className="hint8 ts">{saved ? "Прогрес збережено. Він повернеться на новому телефоні." : "Зараз прогрес живе лише на цьому телефоні. Збережіть його, щоб не втратити."}</p>
          {provider && !logins[provider] && (
            <button className="btn8 blue wide" disabled={busy} onClick={() => void run(async () => {
              const { signIn } = await import("../native/login");
              const switched = await signIn(provider);
              haptic("success");
              if (switched) location.reload();
              else setLogins({ ...logins, [provider]: true });
            })}>{provider === "apple" ? " Увійти через Apple" : "Увійти через Google"}</button>
          )}
          {!logins.telegram && (typing ? (
            <div className="code8">
              <input className="ts" inputMode="numeric" autoComplete="one-time-code" maxLength={8} placeholder="Код з Telegram"
                value={typed} onChange={(e) => setTyped(e.target.value.replace(/\D/g, ""))} />
              <button className="btn8" disabled={busy || typed.length < 8} onClick={() => void run(async () => {
                const { redeemTelegramCode } = await import("../native/login");
                await redeemTelegramCode(typed);
                location.reload();
              })}>Увійти</button>
            </div>
          ) : (
            <button className="btn8 violet wide" disabled={busy} onClick={() => setTyping(true)}>Я граю в Telegram: ввести код</button>
          ))}
          {typing && <p className="hint8 ts">У Telegram відкрийте гру: Профіль → Акаунт → «Грати на телефоні». Там буде код.</p>}
        </>
      )}
      {showPhone && (code ? (
        <>
          <p className="hint8 ts">Встановіть гру на телефон і введіть цей код у Профілі. Код діє 10 хвилин.</p>
          <b className="lc8 gold8">{code.replace(/(\d{4})(\d{4})/, "$1 $2")}</b>
          <div className="row8">
            {apps.app_store_url && <a className="btn8 blue" href={apps.app_store_url} target="_blank" rel="noreferrer">App Store</a>}
            {apps.play_store_url && <a className="btn8 blue" href={apps.play_store_url} target="_blank" rel="noreferrer">Google Play</a>}
          </div>
        </>
      ) : (
        <button className="btn8 blue wide" disabled={busy} onClick={() => void run(async () => setCode((await api.linkCode()).code))}>
          Грати на телефоні
        </button>
      ))}
      {del ? (
        <>
          <p className="hint8 ts warn">Акаунт, рівні, монети, кристали і титули зникнуть назавжди. Це не скасувати.</p>
          <div className="row8">
            <button className="btn8" disabled={busy} onClick={() => setDel(false)}>Ні, залишити</button>
            <button className="btn8 red" disabled={busy} onClick={() => void run(async () => {
              await api.deleteAccount();
              location.reload();
            }, "Не вийшло. Якщо ви в бою, спершу завершіть його.")}>Так, видалити</button>
          </div>
        </>
      ) : (
        <button className="lnk8 ts" disabled={busy} onClick={() => setDel(true)}>Видалити акаунт</button>
      )}
      {msg && <p className="hint8 ts note" role="status">{msg}</p>}
    </section>
  );
}
