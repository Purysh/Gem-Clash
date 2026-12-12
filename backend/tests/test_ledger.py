import pytest

from app.db import Database, LedgerEntry, User
from app.ledger import LedgerError, apply_delta
from sqlalchemy import func, select


async def test_ledger_idempotent_and_no_overdraft(tmp_path):
    db = Database(f"sqlite+aiosqlite:///{tmp_path}/l.db")
    await db.create_all()
    async with db.sessions() as s:
        async with s.begin():
            u = User(telegram_id=1, coins=0, crystals=0, xp=0, trophies=0)
            s.add(u)
            await s.flush()
            assert await apply_delta(s, u, "coins", 100, "test", "", "k1")
            assert await apply_delta(s, u, "coins", 100, "test", "", "k1") is None
            assert u.coins == 100
            with pytest.raises(LedgerError):
                await apply_delta(s, u, "coins", -500, "spend", "", "k2")
            await apply_delta(s, u, "trophies", -15, "loss", "", "k3")
            assert u.trophies == 0  # clamped
        n = await s.scalar(select(func.count()).select_from(LedgerEntry))
        assert n == 2
    await db.dispose()
