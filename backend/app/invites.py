"""Invite friends: a personal link, the friend's first sign-in records who invited them, and after the friend's
first real match both get a gift (once, through the ledger with idempotency keys).

The link payload is ``ref_<code>``; the code is the inviter's user id in base 36 (short, fits Telegram's 64-character
start parameter). Rewards never depend on payments.
"""
from __future__ import annotations

import re

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from .db import LedgerEntry, User
from .economy import INVITE_REWARD_FRIEND, INVITE_REWARD_INVITER, INVITE_REWARD_LIMIT
from .ledger import apply_delta

_REF = re.compile(r"^ref_([0-9a-z]{1,12})$")
_DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz"


def code_for(user_id: int) -> str:
    n, out = int(user_id), ""
    while True:
        n, r = divmod(n, 36)
        out = _DIGITS[r] + out
        if n == 0:
            return f"ref_{out}"


def parse(start_param: str | None) -> int | None:
    m = _REF.match(start_param or "")
    if not m:
        return None
    n = int(m.group(1), 36)
    return n if n < 2**31 else None  # users.id is a 32-bit integer: a forged huge id must not break sign-in


async def attach(s: AsyncSession, user: User, start_param: str | None) -> None:
    """Called for a brand-new player only: remember who invited them."""
    rid = parse(start_param)
    if rid is None or rid == user.id or user.referrer_id is not None:
        return
    inviter = await s.get(User, rid)
    if inviter is not None and not inviter.banned:
        user.referrer_id = inviter.id


async def _paid_friends(s: AsyncSession, inviter_id: int) -> int:
    return int(await s.scalar(select(func.count()).select_from(LedgerEntry).where(
        LedgerEntry.user_id == inviter_id, LedgerEntry.reason == "invite_inviter", LedgerEntry.currency == "coins")) or 0)


async def reward_after_match(s: AsyncSession, friend: User, match_id: str) -> dict:
    """The friend has finished a match in which they really played: pay both sides once. Returns the friend's gift."""
    if friend.referrer_id is None:
        return {}
    got: dict = {}
    for cur, amount in INVITE_REWARD_FRIEND.items():
        e = await apply_delta(s, friend, cur, amount, "invite_friend", match_id, f"invite:{friend.id}:friend:{cur}")
        if e is not None:
            got[cur] = e.delta
    if not got:
        return {}  # paid before
    inviter = await s.get(User, friend.referrer_id, with_for_update=True)
    if inviter is not None and not inviter.banned and await _paid_friends(s, inviter.id) < INVITE_REWARD_LIMIT:
        for cur, amount in INVITE_REWARD_INVITER.items():
            await apply_delta(s, inviter, cur, amount, "invite_inviter", str(friend.id), f"invite:{friend.id}:inviter:{cur}")
    return got


async def summary(s: AsyncSession, user: User) -> dict:
    joined = int(await s.scalar(select(func.count()).select_from(User).where(User.referrer_id == user.id)) or 0)
    paid = await _paid_friends(s, user.id)
    return {"code": code_for(user.id), "joined": joined, "rewarded": paid, "limit": INVITE_REWARD_LIMIT,
            "reward_inviter": INVITE_REWARD_INVITER, "reward_friend": INVITE_REWARD_FRIEND}
