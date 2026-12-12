"""Transactional, idempotent balance changes."""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .db import LedgerEntry, User

CURRENCIES = ("coins", "crystals", "xp", "trophies")


class LedgerError(Exception):
    pass


async def apply_delta(
    s: AsyncSession, user: User, currency: str, delta: int, reason: str, ref: str, key: str,
    floor: int | None = 0,
) -> LedgerEntry | None:
    """Change one balance inside the caller's transaction.

    Returns None if `key` was already applied (idempotent retry). Balances may not
    go below `floor` (trophies clamp, currencies raise).
    """
    if currency not in CURRENCIES:
        raise LedgerError("bad_currency")
    existing = await s.scalar(select(LedgerEntry).where(LedgerEntry.idempotency_key == key))
    if existing is not None:
        return None
    current = getattr(user, currency)
    new = current + delta
    if floor is not None and new < floor:
        if currency == "trophies":
            new = max(floor, new)
            delta = new - current
        else:
            raise LedgerError("insufficient_funds")
    setattr(user, currency, new)
    entry = LedgerEntry(user_id=user.id, currency=currency, delta=delta, balance_after=new,
                        reason=reason, ref=ref, idempotency_key=key)
    s.add(entry)
    return entry
