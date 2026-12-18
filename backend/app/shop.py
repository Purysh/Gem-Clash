"""Title shop (first release, agreed with GPT): prestige titles only, nothing that changes match strength.

Coins buy ordinary titles (the only coin sink for now). Telegram Stars buy three "supporter" titles;
that part is off unless STARS_ENABLED is set, and the shop then does not list those items at all.
Every Stars payment is stored in `star_payments` by its Telegram charge id (needed for refunds).
"""
from __future__ import annotations

import asyncio
import json
import secrets
import urllib.request
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .db import StarPayment, User, UserItem
from .ledger import LedgerError, apply_delta
from .progression import give_item, title_name


@dataclass(frozen=True)
class ShopItem:
    id: str  # also the title id in the inventory
    price: int
    currency: str  # coins | stars


COIN_TITLES = [
    ShopItem("shop_regular", 1500, "coins"),
    ShopItem("shop_gourmet", 5000, "coins"),
    ShopItem("shop_blade", 15000, "coins"),
    ShopItem("shop_king", 40000, "coins"),
]
STAR_TITLES = [
    ShopItem("star_founder", 49, "stars"),
    ShopItem("star_gold_founder", 149, "stars"),
    ShopItem("star_legend", 299, "stars"),
]
ITEMS = {i.id: i for i in COIN_TITLES + STAR_TITLES}


async def shop_view(s: AsyncSession, user: User, stars_enabled: bool) -> dict:
    owned = set((await s.scalars(select(UserItem.item_id).where(UserItem.user_id == user.id))).all())
    items = COIN_TITLES + (STAR_TITLES if stars_enabled else [])
    return {
        "stars_enabled": stars_enabled,
        "coins": user.coins,
        "items": [{"id": i.id, "name": title_name(i.id), "price": i.price, "currency": i.currency,
                   "owned": i.id in owned} for i in items],
    }


async def buy_with_coins(s: AsyncSession, user: User, item_id: str) -> dict:
    item = ITEMS.get(item_id)
    if item is None or item.currency != "coins":
        raise LedgerError("bad_item")
    if not await give_item(s, user.id, item.id, "title", "shop_coins"):
        raise LedgerError("already_owned")
    await apply_delta(s, user, "coins", -item.price, "shop_title", item.id, f"shop:{user.id}:{item.id}")
    return {"ok": True, "coins": user.coins, "title": title_name(item.id)}


def star_item(item_id: str) -> ShopItem:
    item = ITEMS.get(item_id)
    if item is None or item.currency != "stars":
        raise LedgerError("bad_item")
    return item


def make_payload(user: User, item: ShopItem) -> str:
    return f"shop:{user.telegram_id}:{item.id}:{secrets.token_hex(4)}"


def parse_payload(payload: str) -> tuple[int, ShopItem]:
    parts = payload.split(":")
    if len(parts) != 4 or parts[0] != "shop" or not parts[1].isdigit():
        raise LedgerError("bad_payload")
    return int(parts[1]), star_item(parts[2])


async def precheck(s: AsyncSession, telegram_id: int, payload: str, currency: str, amount: int) -> None:
    """Called for Telegram's pre_checkout_query: the last moment to refuse a payment."""
    tg, item = parse_payload(payload)
    if tg != telegram_id or currency != "XTR" or amount != item.price:
        raise LedgerError("bad_payment")
    user = await s.scalar(select(User).where(User.telegram_id == telegram_id))
    if user is None:
        raise LedgerError("no_user")
    if await s.scalar(select(UserItem).where(UserItem.user_id == user.id, UserItem.item_id == item.id)):
        raise LedgerError("already_owned")


async def record_paid(s: AsyncSession, telegram_id: int, payload: str, currency: str, amount: int, charge_id: str) -> dict:
    """Called for successful_payment. Idempotent on the Telegram charge id."""
    if await s.scalar(select(StarPayment).where(StarPayment.charge_id == charge_id)):
        return {"ok": True, "duplicate": True}
    tg, item = parse_payload(payload)
    if tg != telegram_id or currency != "XTR":
        raise LedgerError("bad_payment")
    user = await s.scalar(select(User).where(User.telegram_id == telegram_id).with_for_update())
    if user is None:
        raise LedgerError("no_user")
    s.add(StarPayment(user_id=user.id, item_id=item.id, stars=amount, charge_id=charge_id, status="paid"))
    await give_item(s, user.id, item.id, "title", "stars")
    if user.selected_title is None:
        user.selected_title = item.id
    return {"ok": True, "title": title_name(item.id)}


async def create_invoice_link(bot_token: str, user: User, item: ShopItem) -> str:
    """Bot API createInvoiceLink in Stars (currency XTR, empty provider token)."""
    body = json.dumps({
        "title": title_name(item.id), "description": f"Титул «{title_name(item.id)}» у GEM CLASH. Лише вигляд, сили в бою не додає.",
        "payload": make_payload(user, item), "provider_token": "", "currency": "XTR",
        "prices": [{"label": title_name(item.id), "amount": item.price}],
    }).encode()

    def call() -> str:
        req = urllib.request.Request(f"https://api.telegram.org/bot{bot_token}/createInvoiceLink", data=body,
                                     headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=10) as r:  # noqa: S310 (fixed https host)
            data = json.loads(r.read())
        if not data.get("ok"):
            raise LedgerError("invoice_failed")
        return data["result"]

    try:
        return await asyncio.to_thread(call)
    except LedgerError:
        raise
    except Exception:
        raise LedgerError("invoice_failed")
