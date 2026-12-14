"""In-app purchases in the App Store and Google Play apps.

Inside Telegram digital goods are sold for Stars (shop.py). Apple and Google require their own in-app
purchase for digital goods in apps from their stores, so the apps sell the same supporter titles as
non-consumable products. The client only forwards what the store gave it; the server checks it:

  * Apple: the StoreKit 2 transaction is a JWS signed by Apple. Verified with Apple's App Store Server
    Library against Apple's root certificate (production first, then sandbox: App Review buys in sandbox).
  * Google: the purchase token is looked up with the Google Play Developer API (purchases.products.get)
    with a service account, then acknowledged (Google refunds unacknowledged purchases after 3 days).

Every purchase is stored in store_purchases by the store's transaction id, once. A transaction already
recorded for another account is refused (one purchase, one account). Refunds reported by Apple's App
Store Server Notifications take the title back.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import time
import urllib.parse
import urllib.request
from dataclasses import dataclass
from pathlib import Path

import jwt
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from .db import StorePurchase, User, UserItem
from .progression import give_item, title_name
from .shop import STAR_TITLES


class IapError(Exception):
    def __init__(self, code: str, status: int = 400) -> None:
        super().__init__(code)
        self.code = code
        self.status = status


# Store product id -> title id. The same ids are created in App Store Connect and Play Console
# (non-consumable / one-time products). Prices are set in the stores; docs/STORE_LAUNCH.md lists them.
PRODUCTS = {
    "gemclash.title.founder": "star_founder",
    "gemclash.title.gold_founder": "star_gold_founder",
    "gemclash.title.legend": "star_legend",
}
assert set(PRODUCTS.values()) == {i.id for i in STAR_TITLES}


def catalog() -> list[dict]:
    return [{"product_id": pid, "item_id": item, "name": title_name(item)} for pid, item in PRODUCTS.items()]


async def catalog_view(s: AsyncSession, user: User) -> dict:
    owned = set((await s.scalars(select(UserItem.item_id).where(UserItem.user_id == user.id))).all())
    return {"products": [{**p, "owned": p["item_id"] in owned} for p in catalog()]}


@dataclass
class Verified:
    platform: str
    product_id: str
    transaction_id: str
    environment: str


async def record(s: AsyncSession, user: User, v: Verified) -> dict:
    item_id = PRODUCTS.get(v.product_id)
    if item_id is None:
        raise IapError("unknown_product")
    prev = await s.scalar(select(StorePurchase).where(StorePurchase.platform == v.platform,
                                                      StorePurchase.transaction_id == v.transaction_id))
    if prev is not None:
        if prev.user_id != user.id:
            raise IapError("owned_by_other_account", 409)
        if prev.status != "paid":
            raise IapError("refunded")
        granted = await give_item(s, user.id, item_id, "title", f"iap_{v.platform}")  # restore after a delete
        return {"ok": True, "duplicate": True, "item_id": item_id, "title": title_name(item_id), "granted": granted}
    s.add(StorePurchase(user_id=user.id, platform=v.platform, product_id=v.product_id, item_id=item_id,
                        transaction_id=v.transaction_id, environment=v.environment, status="paid"))
    await give_item(s, user.id, item_id, "title", f"iap_{v.platform}")
    if user.selected_title is None:
        user.selected_title = item_id
    return {"ok": True, "duplicate": False, "item_id": item_id, "title": title_name(item_id), "granted": True}


async def refund(s: AsyncSession, platform: str, transaction_id: str) -> bool:
    p = await s.scalar(select(StorePurchase).where(StorePurchase.platform == platform,
                                                   StorePurchase.transaction_id == transaction_id))
    if p is None or p.status == "refunded":
        return False
    p.status = "refunded"
    await s.execute(delete(UserItem).where(UserItem.user_id == p.user_id, UserItem.item_id == p.item_id))
    u = await s.get(User, p.user_id)
    if u is not None and u.selected_title == p.item_id:
        u.selected_title = None
    return True


# ------------------------------------------------------------------ Apple
class AppleVerifier:
    def __init__(self, bundle_id: str, app_id: int, root_cert_paths: str, online_checks: bool = True,
                 roots: list[bytes] | None = None) -> None:
        from appstoreserverlibrary.models.Environment import Environment
        from appstoreserverlibrary.signed_data_verifier import SignedDataVerifier

        if roots is None:
            roots = [Path(p.strip()).read_bytes() for p in root_cert_paths.split(",") if p.strip()]
        if not bundle_id or not roots:
            raise IapError("apple_not_configured", 404)
        self.verifiers = []
        if app_id:
            self.verifiers.append(("production", SignedDataVerifier(roots, online_checks, Environment.PRODUCTION,
                                                                    bundle_id, app_id)))
        self.verifiers.append(("sandbox", SignedDataVerifier(roots, online_checks, Environment.SANDBOX, bundle_id)))

    def transaction(self, jws: str) -> Verified:
        if not jws or len(jws) > 16384:
            raise IapError("bad_transaction")
        last = None
        for env, v in self.verifiers:
            try:
                t = v.verify_and_decode_signed_transaction(jws)
            except Exception as e:  # VerificationException: wrong environment, bad chain, bad signature
                last = e
                continue
            if t.revocationDate:
                raise IapError("refunded")
            return Verified("apple", str(t.productId), str(t.originalTransactionId or t.transactionId), env)
        raise IapError("bad_transaction") from last

    def notification(self, signed_payload: str):
        """Returns (notification type, transaction id) or None when it is not about a refund."""
        for _env, v in self.verifiers:
            try:
                n = v.verify_and_decode_notification(signed_payload)
            except Exception:
                continue
            ntype = str(getattr(n.notificationType, "value", n.notificationType) or n.rawNotificationType)
            if ntype not in ("REFUND", "REVOKE") or not n.data or not n.data.signedTransactionInfo:
                return ntype, None
            t = v.verify_and_decode_signed_transaction(n.data.signedTransactionInfo)
            return ntype, str(t.originalTransactionId or t.transactionId)
        raise IapError("bad_notification")


# ------------------------------------------------------------------ Google
ANDROID_PUBLISHER = "https://androidpublisher.googleapis.com/androidpublisher/v3/applications"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"


class GoogleVerifier:
    def __init__(self, package: str, service_account_file: str, http=None) -> None:
        if not package or not service_account_file:
            raise IapError("google_not_configured", 404)
        self.package = package
        self.sa = json.loads(Path(service_account_file).read_text())
        self.http = http or _http
        self._token: tuple[str, float] | None = None

    def access_token(self) -> str:
        if self._token and self._token[1] > time.time() + 60:
            return self._token[0]
        now = int(time.time())
        assertion = jwt.encode({"iss": self.sa["client_email"], "scope": "https://www.googleapis.com/auth/androidpublisher",
                                "aud": GOOGLE_TOKEN_URL, "iat": now, "exp": now + 3600},
                               self.sa["private_key"], algorithm="RS256")
        data = self.http("POST", GOOGLE_TOKEN_URL, form={
            "grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer", "assertion": assertion})
        self._token = (data["access_token"], now + int(data.get("expires_in", 3600)))
        return self._token[0]

    def purchase(self, product_id: str, token: str) -> Verified:
        if product_id not in PRODUCTS:
            raise IapError("unknown_product")
        if not token or len(token) > 4096:
            raise IapError("bad_transaction")
        base = (f"{ANDROID_PUBLISHER}/{urllib.parse.quote(self.package)}/purchases/products/"
                f"{urllib.parse.quote(product_id)}/tokens/{urllib.parse.quote(token, safe='')}")
        auth = {"Authorization": f"Bearer {self.access_token()}"}
        try:
            p = self.http("GET", base, headers=auth)
        except Exception:
            raise IapError("bad_transaction")
        # purchaseState: 0 purchased, 1 canceled, 2 pending
        if p.get("purchaseState") != 0:
            raise IapError("pending" if p.get("purchaseState") == 2 else "not_purchased")
        if p.get("acknowledgementState") == 0:
            try:
                self.http("POST", base + ":acknowledge", headers=auth, json_body={})
            except Exception:
                pass  # the client acknowledges too; a retry of this call acknowledges again
        env = "sandbox" if p.get("purchaseType") == 0 else "production"  # 0 = license tester
        tx = p.get("orderId") or ("tok:" + hashlib.sha256(token.encode()).hexdigest())
        return Verified("google", product_id, str(tx), env)


def _http(method: str, url: str, headers: dict | None = None, form: dict | None = None, json_body=None) -> dict:
    headers = dict(headers or {})
    data = None
    if form is not None:
        data = urllib.parse.urlencode(form).encode()
        headers["Content-Type"] = "application/x-www-form-urlencoded"
    elif json_body is not None:
        data = json.dumps(json_body).encode()
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, method=method, headers=headers)
    with urllib.request.urlopen(req, timeout=15) as r:  # noqa: S310 (fixed https hosts)
        body = r.read()
    return json.loads(body) if body else {}


async def run(fn, *args):
    return await asyncio.to_thread(fn, *args)
