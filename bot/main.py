"""GEM CLASH Telegram bot (aiogram 3).

/start (opens the Mini App, keeps deep-link payload), /help, /support, /paysupport, /terms.
Telegram Stars: the bot only relays pre_checkout_query and successful_payment to the backend
(BACKEND_URL + INTERNAL_SECRET); the backend decides and stores the purchase.
Run: BOT_TOKEN=... WEBAPP_URL=https://... python -m bot.main
"""
from __future__ import annotations

import asyncio
import logging
import os
import re

import aiohttp
from aiogram import Bot, Dispatcher, F, Router
from aiogram.filters import Command, CommandObject, CommandStart
from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup, Message, PreCheckoutQuery, WebAppInfo

router = Router()

TERMS = (
    "Правила GEM CLASH (коротко):\n"
    "• Гра безкоштовна; цифрові товари продаються лише за Telegram Stars.\n"
    "• Ігрові ресурси не можна вивести, обміняти на гроші чи передати іншим гравцям.\n"
    "• Ставки, азартні механіки та платні випадкові скрині відсутні.\n"
    "• Заборонені мультиакаунти, договірні матчі та використання вразливостей.\n"
    "Повна версія: /terms у застосунку (етап 5)."
)

START_PARAM = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


def webapp_url(payload: str | None = None) -> str:
    url = os.environ.get("WEBAPP_URL", "https://example.invalid")
    if payload and START_PARAM.match(payload):
        sep = "&" if "?" in url else "?"
        url = f"{url}{sep}startapp={payload}"
    return url


def play_keyboard(payload: str | None = None) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[[
        InlineKeyboardButton(text="Грати в GEM CLASH", web_app=WebAppInfo(url=webapp_url(payload)))
    ]])


@router.message(CommandStart())
async def start(message: Message, command: CommandObject) -> None:
    await message.answer(
        "Ласкаво просимо на GEM CLASH! Дуелі три-в-ряд на спільному полі. Натисніть кнопку, щоб почати.",
        reply_markup=play_keyboard(command.args),
    )


@router.message(Command("help"))
async def help_cmd(message: Message) -> None:
    await message.answer("/start — відкрити гру\n/support — підтримка\n/paysupport — питання щодо оплат\n/terms — правила")


@router.message(Command("support"))
async def support(message: Message) -> None:
    await message.answer("Опишіть проблему одним повідомленням у відповідь, і команда гри відповість. "
                         f"Ваш Telegram ID: {message.from_user.id if message.from_user else '—'}")


@router.message(Command("paysupport"))
async def paysupport(message: Message) -> None:
    # Required by Telegram for bots that accept Stars payments.
    await message.answer("Підтримка оплат: напишіть номер покупки та опис проблеми. "
                         "Повернення Stars обробляються згідно з правилами /terms.")


@router.message(Command("terms"))
async def terms(message: Message) -> None:
    await message.answer(TERMS)


async def backend(path: str, body: dict) -> dict:
    """POST to the backend's internal Stars routes. Any failure reads as a refusal."""
    url, secret = os.environ.get("BACKEND_URL", ""), os.environ.get("INTERNAL_SECRET", "")
    if not url or not secret:
        return {"ok": False, "error": "not_configured"}
    try:
        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=8)) as http:
            async with http.post(f"{url.rstrip('/')}{path}", json=body, headers={"X-Internal-Secret": secret}) as r:
                if r.status != 200:
                    return {"ok": False, "error": f"http_{r.status}"}
                return await r.json()
    except Exception:  # network trouble: never approve a payment we cannot record
        logging.exception("backend call failed: %s", path)
        return {"ok": False, "error": "backend_unreachable"}


@router.pre_checkout_query()
async def pre_checkout(q: PreCheckoutQuery) -> None:
    res = await backend("/internal/stars/precheck", {
        "telegram_id": q.from_user.id, "payload": q.invoice_payload, "currency": q.currency, "amount": q.total_amount})
    if res.get("ok"):
        await q.answer(ok=True)
    else:
        text = "Цей титул у вас уже є." if res.get("error") == "already_owned" else "Покупка зараз недоступна. Спробуйте пізніше."
        await q.answer(ok=False, error_message=text)


@router.message(F.successful_payment)
async def paid(message: Message) -> None:
    sp = message.successful_payment
    body = {"telegram_id": message.from_user.id, "payload": sp.invoice_payload, "currency": sp.currency,
            "amount": sp.total_amount, "charge_id": sp.telegram_payment_charge_id}
    res = {"ok": False}
    for delay in (0, 2, 5, 10):  # the money is already taken: retry before giving up
        await asyncio.sleep(delay)
        res = await backend("/internal/stars/paid", body)
        if res.get("ok"):
            break
    if res.get("ok"):
        await message.answer(f"Дякуємо за підтримку! Титул «{res.get('title', '')}» уже у вашому профілі.")
    else:
        logging.error("stars payment not recorded: %s", sp.telegram_payment_charge_id)
        await message.answer("Оплату отримано, але титул ще не видано. Напишіть /paysupport і вкажіть номер: "
                             f"{sp.telegram_payment_charge_id}")


def build_dispatcher() -> Dispatcher:
    dp = Dispatcher()
    dp.include_router(router)
    return dp


async def main() -> None:
    logging.basicConfig(level=logging.INFO)
    bot = Bot(os.environ["BOT_TOKEN"])
    await build_dispatcher().start_polling(bot)


if __name__ == "__main__":
    asyncio.run(main())
