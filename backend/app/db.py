from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import JSON, BigInteger, Boolean, DateTime, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    telegram_id: Mapped[int] = mapped_column(BigInteger, unique=True, index=True)
    username: Mapped[str | None] = mapped_column(String(64), nullable=True)
    first_name: Mapped[str] = mapped_column(String(128), default="")
    language: Mapped[str] = mapped_column(String(8), default="uk")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    banned: Mapped[bool] = mapped_column(Boolean, default=False)
    # balances are a cache of the ledger; the ledger is the source of truth
    coins: Mapped[int] = mapped_column(Integer, default=0)
    crystals: Mapped[int] = mapped_column(Integer, default=0)
    xp: Mapped[int] = mapped_column(Integer, default=0)
    trophies: Mapped[int] = mapped_column(Integer, default=0)
    # hidden skill rating used by matchmaking (Elo); trophies are the visible ladder
    mmr: Mapped[int] = mapped_column(Integer, default=1000, server_default="1000")
    ranked_played: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    ranked_won: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    tutorial_done: Mapped[bool] = mapped_column(Boolean, default=False)
    selected_hero: Mapped[str] = mapped_column(String(32), default="inferno")


class HeroOwnership(Base):
    __tablename__ = "hero_ownership"
    __table_args__ = (UniqueConstraint("user_id", "hero_id"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    hero_id: Mapped[str] = mapped_column(String(32))
    source: Mapped[str] = mapped_column(String(32))  # starter | progress | crystals | purchase
    acquired_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class LedgerEntry(Base):
    """Append-only history of every balance change. Never updated or deleted."""

    __tablename__ = "ledger"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    currency: Mapped[str] = mapped_column(String(16))  # coins | crystals | xp | trophies
    delta: Mapped[int] = mapped_column(Integer)
    balance_after: Mapped[int] = mapped_column(Integer)
    reason: Mapped[str] = mapped_column(String(64))
    ref: Mapped[str] = mapped_column(String(128), default="")
    idempotency_key: Mapped[str] = mapped_column(String(160), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class MatchRecord(Base):
    """Everything needed to replay and audit a match."""

    __tablename__ = "matches"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    mode: Mapped[str] = mapped_column(String(16))  # training | ranked | friendly | tournament
    status: Mapped[str] = mapped_column(String(16), default="active")  # active | finished | aborted
    engine_version: Mapped[str] = mapped_column(String(16))
    rules_version: Mapped[str] = mapped_column(String(16))
    rules_digest: Mapped[str] = mapped_column(String(32))
    rules: Mapped[dict] = mapped_column(JSON)
    seed: Mapped[str] = mapped_column(String(24))  # string: 63-bit ints overflow some drivers
    heroes: Mapped[list] = mapped_column(JSON)
    player_user_ids: Mapped[list] = mapped_column(JSON)  # null for a bot seat
    p0_user_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    p1_user_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    names: Mapped[list | None] = mapped_column(JSON, nullable=True)
    bot_seed: Mapped[str | None] = mapped_column(String(24), nullable=True)
    client_seqs: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    # anti-cheat / audit: why rewards were reduced, rating change per seat
    flags: Mapped[list | None] = mapped_column(JSON, nullable=True)
    rating_delta: Mapped[list | None] = mapped_column(JSON, nullable=True)
    bot_difficulty: Mapped[str | None] = mapped_column(String(16), nullable=True)
    commands: Mapped[list] = mapped_column(JSON, default=list)
    scores: Mapped[list] = mapped_column(JSON, default=list)
    winner_seat: Mapped[int | None] = mapped_column(Integer, nullable=True)
    end_reason: Mapped[str] = mapped_column(String(16), default="")
    final_hash: Mapped[str] = mapped_column(String(32), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class Database:
    def __init__(self, url: str) -> None:
        self.engine = create_async_engine(url, future=True)
        self.sessions = async_sessionmaker(self.engine, expire_on_commit=False, class_=AsyncSession)

    async def create_all(self) -> None:
        async with self.engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)

    async def dispose(self) -> None:
        await self.engine.dispose()
