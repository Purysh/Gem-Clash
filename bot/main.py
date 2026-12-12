"""MATCH ARENA Telegram bot (aiogram 3).

Stage 2 scope: /start (opens the Mini App, keeps deep-link payload), /help,
/support, /paysupport, /terms. Payments (Telegram Stars) arrive in stage 5.
Run: BOT_TOKEN=... WEBAPP_URL=https://... python -m bot.main
"""
from __future__ import annotations

import asyncio
import logging
import os
import re

from aiogram import Bot, Dispatcher, Router
from aiogram.filters import Command, CommandObject, CommandStart
from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup, Message, WebAppInfo

router = Router()

TERMS = (
    "Правила MATCH ARENA (коротко):\n"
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
        InlineKeyboardButton(text="Грати в MATCH ARENA", web_app=WebAppInfo(url=webapp_url(payload)))
    ]])


@router.message(CommandStart())
async def start(message: Message, command: CommandObject) -> None:
    await message.answer(
        "Ласкаво просимо на MATCH ARENA! Дуелі три-в-ряд на спільному полі. Натисніть кнопку, щоб почати.",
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
