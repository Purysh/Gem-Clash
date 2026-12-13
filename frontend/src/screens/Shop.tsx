import { useEffect, useState } from "react";
import { api, type Shop as ShopData, type ShopItem } from "../api";
import { haptic, tg } from "../telegram";
import { ui } from "./MenuChrome";

/** Title shop inside the profile: titles for coins, supporter titles for Telegram Stars (only when the server lists them). */
export function Shop({ onChanged }: { onChanged: () => Promise<void> }) {
  const [shop, setShop] = useState<ShopData | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [ask, setAsk] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const load = () => api.shop().then(setShop).catch(() => undefined);
  useEffect(() => void load(), []);
  if (!shop) return null;

  const done = async (text: string) => {
    haptic("success");
    setMsg(text);
    await Promise.all([load(), onChanged()]);
  };
  const buy = async (it: ShopItem) => {
    setMsg(null);
    if (it.currency === "coins") {
      if (ask !== it.id) return setAsk(it.id);
      setAsk(null);
      setBusy(it.id);
      try {
        const r = await api.shopBuyCoins(it.id);
        await done(`Титул «${r.title}» ваш. Оберіть його вище.`);
      } catch {
        setMsg("Не вдалося купити. Спробуйте ще раз.");
      }
      setBusy(null);
      return;
    }
    if (!tg?.openInvoice) return setMsg("Оплата зірками працює лише в Telegram.");
    setBusy(it.id);
    try {
      const { link } = await api.shopInvoice(it.id);
      tg.openInvoice(link, (status) => {
        setBusy(null);
        // the bot records the payment a moment after Telegram confirms it
        if (status === "paid") window.setTimeout(() => void done(`Дякуємо за підтримку! Титул «${it.name}» у вашому профілі.`), 1500);
      });
    } catch {
      setBusy(null);
      setMsg("Оплата зараз недоступна. Спробуйте пізніше.");
    }
  };
  const row = (it: ShopItem) => {
    const poor = it.currency === "coins" && shop.coins < it.price;
    return (
      <div key={it.id} className={`sh8 ${it.owned ? "own" : ""}`}>
        <img className="md" src={ui(it.currency === "stars" ? "r_medal" : "m2")} alt="" draggable={false} />
        <b className="ts">{it.name}</b>
        {it.owned ? <i className="ok8"><img src={ui("done")} alt="" />Є</i> : (
          <button className={`btn8 ${it.currency === "stars" ? "blue" : ""}`} disabled={busy !== null || poor} onClick={() => void buy(it)}>
            {ask === it.id ? "Купити?" : <>{it.currency === "stars" ? <span className="star8">★</span> : <img src={ui("coin2")} alt="" />}{it.price}</>}
          </button>
        )}
      </div>
    );
  };
  const coins = shop.items.filter((i) => i.currency === "coins");
  const stars = shop.items.filter((i) => i.currency === "stars");
  return (
    <section className="sec8 pan8 shop8">
      <h3 className="cap8"><img src={ui("coins")} alt="" /><span className="gold8">Крамниця титулів</span></h3>
      <p className="hint8 ts">Титул видно суперникам. Сили в бою він не додає.</p>
      {coins.map(row)}
      {stars.length > 0 && <p className="hint8 ts sup">Підтримати гру зірками Telegram</p>}
      {stars.map(row)}
      {msg && <p className="hint8 ts note" role="status">{msg}</p>}
    </section>
  );
}
