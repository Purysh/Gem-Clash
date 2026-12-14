// App Store / Google Play in-app purchases (StoreKit 2, Play Billing) through @capgo/native-purchases.
// The store's proof goes to our server, which checks it with Apple / Google before giving the title.
import { NativePurchases, PURCHASE_TYPE, type Transaction } from "@capgo/native-purchases";
import { api, type IapResult } from "../api";
import { platform } from "../platform";

export async function storePrices(ids: string[]): Promise<Record<string, string>> {
  const { products } = await NativePurchases.getProducts({ productIdentifiers: ids, productType: PURCHASE_TYPE.INAPP });
  return Object.fromEntries(products.map((p) => [p.identifier, p.priceString]));
}

function send(productId: string, tx: Transaction): Promise<IapResult> {
  if (platform === "ios") {
    if (!tx.jwsRepresentation) throw new Error("no_jws");
    return api.iapApple(tx.jwsRepresentation);
  }
  if (!tx.purchaseToken) throw new Error("no_token");
  return api.iapGoogle(productId, tx.purchaseToken);
}

export async function buy(productId: string): Promise<IapResult> {
  const tx = await NativePurchases.purchaseProduct({ productIdentifier: productId, productType: PURCHASE_TYPE.INAPP, quantity: 1 });
  return send(productId, tx);
}

/** "Restore purchases" (required by Apple for non-consumables): sends every owned purchase to the server again. */
export async function restore(): Promise<number> {
  if (platform === "ios") await NativePurchases.restorePurchases();
  const { purchases } = await NativePurchases.getPurchases({ productType: PURCHASE_TYPE.INAPP });
  let n = 0;
  for (const tx of purchases) {
    try {
      const r = await send(tx.productIdentifier, tx);
      if (r.granted) n++;
    } catch {
      /* a purchase of another account, or a refunded one */
    }
  }
  return n;
}

export function cancelled(e: unknown): boolean {
  const s = String((e as { code?: string; message?: string })?.code ?? (e as Error)?.message ?? e).toLowerCase();
  return s.includes("cancel");
}
