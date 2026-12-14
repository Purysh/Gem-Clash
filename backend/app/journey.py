"""The journey («Мандрівка»): ten bosses of the fruit fair, fought one after another against the bot.

Progress needs no table of its own: the first win over a boss pays a one-time gift through the ledger with the key
`first_boss:{user}:{boss}:{currency}`, and that ledger row is the proof the boss is beaten. A boss opens when the
previous one is beaten. The fight itself is an ordinary training match: same engine, same rules, the bot plays the
boss's strike at the boss's difficulty.
"""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .db import LedgerEntry, User
from .economy import FIRST_BOSS_WIN

# id, shown name, region, the bot's strike, the bot's difficulty
_CAST = [
    ("panda", "Панда Жарко", "Яблуневий пасаж", "inferno", "easy"),
    ("raccoon", "Єнот Хапко", "Банановий базар", "volt", "easy"),
    ("penguin", "Пінгвін Льодик", "Ананасовий льодовик", "frost", "normal"),
    ("frog", "Жаба Кавуся", "Кавунове болото", "forest", "normal"),
    ("hedgehog", "Їжак Колючко", "Ягідний ліс", "frost", "normal"),
    ("owl", "Сова Професорка", "Сливова бібліотека", "cosmos", "normal"),
    ("cat", "Кіт Зорян", "Зоряний сад", "cosmos", "hard"),
    ("bulldog", "Бульдог Бетон", "Горіхова фортеця", "inferno", "hard"),
    ("fennec", "Фенек Шустрик", "Пустельна оаза", "volt", "hard"),
    ("lion", "Лев Корон", "Королівський ярмарок", "king", "hard"),
]


def _reward(i: int) -> dict:
    """The one-time gift for the first win. The first boss keeps the first-launch gift; each next one pays more."""
    return {"coins": FIRST_BOSS_WIN["coins"] + 100 * i, "crystals": FIRST_BOSS_WIN["crystals"] + 5 * i,
            "xp": FIRST_BOSS_WIN["xp"] + 20 * i}


JOURNEY = [{"id": b, "name": name, "region": region, "hero": hero, "difficulty": diff, "reward": _reward(i)}
           for i, (b, name, region, hero, diff) in enumerate(_CAST)]
BOSS_BY_ID = {b["id"]: b for b in JOURNEY}
BOSS_BY_NAME = {b["name"]: b for b in JOURNEY}
ORDER = [b["id"] for b in JOURNEY]


async def beaten(s: AsyncSession, user_id: int) -> set[str]:
    keys = (await s.scalars(select(LedgerEntry.idempotency_key).where(
        LedgerEntry.user_id == user_id, LedgerEntry.reason == "first_boss_win", LedgerEntry.currency == "coins"))).all()
    out = set()
    for k in keys:
        parts = k.split(":")
        if len(parts) == 4 and parts[2] in BOSS_BY_ID:
            out.add(parts[2])
    return out


def is_open(boss_id: str, done: set[str]) -> bool:
    i = ORDER.index(boss_id)
    return i == 0 or boss_id in done or ORDER[i - 1] in done


async def journey_view(s: AsyncSession, user: User) -> dict:
    done = await beaten(s, user.id)
    bosses = [{**b, "state": "done" if b["id"] in done else "open" if is_open(b["id"], done) else "locked"}
              for b in JOURNEY]
    current = next((b["id"] for b in bosses if b["state"] == "open"), None)
    return {"bosses": bosses, "current": current, "done": len(done), "total": len(JOURNEY)}
