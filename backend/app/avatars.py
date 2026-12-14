"""Player avatars: Telegram profile photo, the hero's portrait, or an uploaded picture.

Uploads are decoded and re-encoded by the server (centre crop, 256x256 WebP, no metadata),
so only plain pixels are ever stored or served. Opponents can report an uploaded avatar;
after REPORTS_TO_REMOVE distinct reports it is removed and uploads pause for a week.
"""
from __future__ import annotations

import io
from datetime import timedelta
from typing import Optional
from urllib.parse import urlparse

from PIL import Image, ImageOps, UnidentifiedImageError
from sqlalchemy import func, or_, and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from .db import AvatarReport, MatchRecord, User, UserAvatar, utcnow

KINDS = ("auto", "tg", "hero", "upload")
SIZE = 256
MAX_UPLOAD_BYTES = 3_000_000
MIN_SIDE = 64
UPLOAD_COOLDOWN = timedelta(seconds=30)
REPORTS_TO_REMOVE = 3
REMOVAL_BLOCK = timedelta(days=7)
TG_HOSTS = ("t.me", "telegram.org", "telesco.pe", "cdn-telegram.org")

Image.MAX_IMAGE_PIXELS = 40_000_000  # refuse decompression bombs


class AvatarError(Exception):
    pass


def clean_tg_photo(url: object) -> Optional[str]:
    """Keep only https Telegram CDN URLs from initData."""
    if not isinstance(url, str) or len(url) > 512:
        return None
    u = urlparse(url)
    host = (u.hostname or "").lower()
    if u.scheme != "https" or not any(host == h or host.endswith("." + h) for h in TG_HOSTS):
        return None
    return url


# Absolute server address for uploaded avatars (PUBLIC_BASE_URL): the store apps load the game from the
# device, so a server-relative "/api/..." picture would not resolve there. Empty = relative (Telegram).
PUBLIC_BASE = ""


def upload_url(user: User) -> str:
    return f"{PUBLIC_BASE}/api/avatars/{user.id}.webp?v={user.avatar_ver}"


def avatar_url(user: User) -> Optional[str]:
    """What the client shows; None means 'use the hero portrait'."""
    if user.avatar_kind == "upload" and user.avatar_ver > 0:
        return upload_url(user)
    if user.avatar_kind in ("auto", "tg"):
        return user.tg_photo_url
    return None


def process_image(raw: bytes) -> bytes:
    if not raw or len(raw) > MAX_UPLOAD_BYTES:
        raise AvatarError("avatar_too_big")
    try:
        im = Image.open(io.BytesIO(raw))
        if im.format not in ("JPEG", "PNG", "WEBP", "GIF"):
            raise AvatarError("avatar_bad_format")
        im.seek(0)
        im = ImageOps.exif_transpose(im)
        if min(im.size) < MIN_SIDE:
            raise AvatarError("avatar_too_small")
        im = ImageOps.fit(im.convert("RGB"), (SIZE, SIZE), Image.Resampling.LANCZOS)
    except AvatarError:
        raise
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        raise AvatarError("avatar_bad_format")
    out = io.BytesIO()
    im.save(out, "WEBP", quality=82, method=4)
    return out.getvalue()


async def save_upload(s: AsyncSession, user: User, raw: bytes) -> None:
    now = utcnow()
    if user.avatar_blocked_until and _aware(user.avatar_blocked_until) > now:
        raise AvatarError("avatar_blocked")
    row = await s.get(UserAvatar, user.id)
    if row is not None and now - _aware(row.updated_at) < UPLOAD_COOLDOWN:
        raise AvatarError("avatar_too_often")
    data = process_image(raw)
    user.avatar_ver += 1
    if row is None:
        s.add(UserAvatar(user_id=user.id, data=data, version=user.avatar_ver, updated_at=now))
    else:
        row.data, row.version, row.updated_at = data, user.avatar_ver, now
    user.avatar_kind = "upload"


async def set_kind(s: AsyncSession, user: User, kind: str) -> None:
    if kind not in KINDS:
        raise AvatarError("avatar_bad_kind")
    if kind == "upload" and (user.avatar_ver == 0 or await s.get(UserAvatar, user.id) is None):
        raise AvatarError("avatar_no_upload")
    if kind == "tg" and not user.tg_photo_url:
        raise AvatarError("avatar_no_tg_photo")
    user.avatar_kind = kind


async def report(s: AsyncSession, reporter: User, target_id: int) -> dict:
    if target_id == reporter.id:
        raise AvatarError("avatar_self_report")
    target = await s.get(User, target_id, with_for_update=True)
    if target is None or target.avatar_kind != "upload":
        raise AvatarError("avatar_nothing_to_report")
    met = await s.scalar(select(func.count()).select_from(MatchRecord).where(or_(
        and_(MatchRecord.p0_user_id == reporter.id, MatchRecord.p1_user_id == target_id),
        and_(MatchRecord.p1_user_id == reporter.id, MatchRecord.p0_user_id == target_id))))
    if not met:
        raise AvatarError("avatar_not_opponent")
    exists = await s.scalar(select(AvatarReport).where(
        AvatarReport.reporter_id == reporter.id, AvatarReport.target_id == target_id,
        AvatarReport.avatar_ver == target.avatar_ver))
    if exists is None:
        s.add(AvatarReport(reporter_id=reporter.id, target_id=target_id, avatar_ver=target.avatar_ver))
        await s.flush()
    n = await s.scalar(select(func.count()).select_from(AvatarReport).where(
        AvatarReport.target_id == target_id, AvatarReport.avatar_ver == target.avatar_ver))
    removed = n >= REPORTS_TO_REMOVE
    if removed:
        row = await s.get(UserAvatar, target_id)
        if row is not None:
            await s.delete(row)
        target.avatar_kind = "hero"
        target.avatar_blocked_until = utcnow() + REMOVAL_BLOCK
    return {"ok": True, "removed": removed}


def _aware(dt):
    from datetime import timezone
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
