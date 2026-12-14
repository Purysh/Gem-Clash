from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import JSON, BigInteger, Boolean, DateTime, ForeignKey, Integer, LargeBinary, String, UniqueConstraint
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    # NULL for players who came from the App Store / Google Play app (see UserIdentity)
    telegram_id: Mapped[int | None] = mapped_column(BigInteger, unique=True, index=True, nullable=True)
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
    # lifetime statistics (quests, achievements, profile)
    matches_played: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    pvp_wins: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    pieces_destroyed: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    specials_made: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    abilities_used: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    level_rewarded: Mapped[int] = mapped_column(Integer, default=1, server_default="1")
    selected_title: Mapped[str | None] = mapped_column(String(64), nullable=True)
    tutorial_done: Mapped[bool] = mapped_column(Boolean, default=False)
    selected_hero: Mapped[str] = mapped_column(String(32), default="inferno")
    # win streak and first-wins-of-the-day bonus (economy 1.1.0)
    win_streak: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    best_streak: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    daily_wins: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    daily_wins_day: Mapped[str] = mapped_column(String(10), default="", server_default="")
    # highest trophy count ever reached: Trophy Road milestones stay open after a losing streak
    best_trophies: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    # avatar: auto (Telegram photo, else hero) | tg | hero | upload
    avatar_kind: Mapped[str] = mapped_column(String(8), default="auto", server_default="auto")
    tg_photo_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    avatar_ver: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    # set when reports removed an upload: no new uploads before this time
    avatar_blocked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # set when the player deleted the account: personal data is wiped, the row stays for the ledger
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class UserIdentity(Base):
    """A way to log in from the mobile apps: guest (device secret hash), apple or google (OIDC subject)."""

    __tablename__ = "user_identities"
    __table_args__ = (UniqueConstraint("provider", "subject"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    provider: Mapped[str] = mapped_column(String(16))  # guest | apple | google
    subject: Mapped[str] = mapped_column(String(255))
    # Sign in with Apple refresh token: needed to revoke the grant when the account is deleted
    secret: Mapped[str | None] = mapped_column(String(1024), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    last_used_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class StorePurchase(Base):
    """One App Store / Google Play purchase, by the store's transaction id. Kept forever (refunds, audits)."""

    __tablename__ = "store_purchases"
    __table_args__ = (UniqueConstraint("platform", "transaction_id"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    platform: Mapped[str] = mapped_column(String(8))  # apple | google
    product_id: Mapped[str] = mapped_column(String(128))
    item_id: Mapped[str] = mapped_column(String(64))
    transaction_id: Mapped[str] = mapped_column(String(255))
    environment: Mapped[str] = mapped_column(String(16), default="production")  # production | sandbox
    status: Mapped[str] = mapped_column(String(16), default="paid")  # paid | refunded
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class HeroOwnership(Base):
    __tablename__ = "hero_ownership"
    __table_args__ = (UniqueConstraint("user_id", "hero_id"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    hero_id: Mapped[str] = mapped_column(String(32))
    source: Mapped[str] = mapped_column(String(32))  # starter | progress | crystals | purchase
    acquired_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    mastery_xp: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    mastery_rewarded: Mapped[int] = mapped_column(Integer, default=1, server_default="1")


class UserItem(Base):
    """Permanent inventory: titles, frames, skins. Never removed when a season ends."""

    __tablename__ = "user_items"
    __table_args__ = (UniqueConstraint("user_id", "item_id"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    item_id: Mapped[str] = mapped_column(String(64))
    kind: Mapped[str] = mapped_column(String(16))  # title | frame | skin
    source: Mapped[str] = mapped_column(String(64))
    acquired_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class StarPayment(Base):
    """One Telegram Stars payment. Kept forever: the charge id is what a refund needs."""

    __tablename__ = "star_payments"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    item_id: Mapped[str] = mapped_column(String(64))
    stars: Mapped[int] = mapped_column(Integer)
    charge_id: Mapped[str] = mapped_column(String(255), unique=True)
    status: Mapped[str] = mapped_column(String(16), default="paid")  # paid | refunded
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class QuestProgress(Base):
    __tablename__ = "quest_progress"
    __table_args__ = (UniqueConstraint("user_id", "period", "quest_id"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    period: Mapped[str] = mapped_column(String(16))  # d:2026-12-12 | w:2026-W50
    quest_id: Mapped[str] = mapped_column(String(32))
    progress: Mapped[int] = mapped_column(Integer, default=0)
    claimed: Mapped[bool] = mapped_column(Boolean, default=False)


class AchievementClaim(Base):
    __tablename__ = "achievement_claims"
    __table_args__ = (UniqueConstraint("user_id", "achievement_id"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    achievement_id: Mapped[str] = mapped_column(String(32))
    claimed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class UserAvatar(Base):
    """An uploaded avatar, re-encoded by the server (256x256 WebP, no metadata)."""

    __tablename__ = "user_avatars"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)
    data: Mapped[bytes] = mapped_column(LargeBinary)
    version: Mapped[int] = mapped_column(Integer, default=1)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AvatarReport(Base):
    """A player's report of an opponent's uploaded avatar (one per reporter and avatar version)."""

    __tablename__ = "avatar_reports"
    __table_args__ = (UniqueConstraint("reporter_id", "target_id", "avatar_ver"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    reporter_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    target_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    avatar_ver: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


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
