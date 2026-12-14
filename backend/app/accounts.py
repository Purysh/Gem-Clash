"""Accounts for the App Store / Google Play apps, the Telegram link code, and account deletion.

Inside Telegram a player is identified by the signed initData (security.py). The native apps have no
Telegram, so a player there gets:
  * a guest identity: the app makes a random device secret on first launch and keeps it; the server
    stores only its SHA-256. Playing needs no sign-up (App Review 5.1.1(v)).
  * optionally Sign in with Apple (iOS) or Google (Android) so progress survives a new phone.
  * optionally the Telegram link code: a code shown in the Telegram version moves this device onto the
    player's Telegram account, so the same progress is used in Telegram and on the phone.

Every login also sends the device's guest secret; after it the guest identity points at the account the
player ended up in, so the next app start logs straight into it.
"""
from __future__ import annotations

import asyncio
import hashlib
import secrets
import time
import urllib.parse
import urllib.request
import json
from dataclasses import dataclass

import jwt
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from .db import User, UserAvatar, UserIdentity, UserItem, HeroOwnership, utcnow
from .economy import STARTER_HEROES, STARTING_BALANCE
from .ledger import apply_delta

APPLE_ISSUER = "https://appleid.apple.com"
APPLE_JWKS = "https://appleid.apple.com/auth/keys"
GOOGLE_ISSUERS = ("https://accounts.google.com", "accounts.google.com")
GOOGLE_JWKS = "https://www.googleapis.com/oauth2/v3/certs"

LINK_CODE_TTL = 600
LINK_CODE_DIGITS = 8


class AccountError(Exception):
    def __init__(self, code: str, status: int = 400) -> None:
        super().__init__(code)
        self.code = code
        self.status = status


# ------------------------------------------------------------------ new players
async def setup_new_user(s: AsyncSession, user: User) -> None:
    """Starting balance, starter strikes and the newcomer title: the same for Telegram and the apps."""
    await s.flush()
    for cur, amount in STARTING_BALANCE.items():
        await apply_delta(s, user, cur, amount, "starting_balance", "", f"start:{user.id}:{cur}")
    for h in STARTER_HEROES:
        s.add(HeroOwnership(user_id=user.id, hero_id=h, source="starter"))
    s.add(UserItem(user_id=user.id, item_id="newcomer", kind="title", source="starter"))


def guest_name() -> str:
    return f"Гравець {secrets.randbelow(9000) + 1000}"


def guest_subject(secret: str) -> str:
    if not isinstance(secret, str) or not (32 <= len(secret) <= 128) or not secret.isalnum():
        raise AccountError("bad_device_secret")
    return hashlib.sha256(secret.encode()).hexdigest()


# ------------------------------------------------------------------ ID tokens
_jwks: dict[str, jwt.PyJWKClient] = {}


def _jwks_client(url: str) -> jwt.PyJWKClient:
    if url not in _jwks:
        _jwks[url] = jwt.PyJWKClient(url, cache_keys=True, lifespan=6 * 3600, timeout=10)
    return _jwks[url]


@dataclass
class VerifiedId:
    provider: str
    subject: str
    name: str | None = None


def verify_id_token(token: str, *, jwks_url: str, issuers: tuple[str, ...], audiences: list[str],
                    key=None, now: float | None = None) -> dict:
    """Checks signature (RS256 from the provider's JWKS), issuer, audience and expiry. `key` is for tests."""
    if not token or len(token) > 8192:
        raise AccountError("bad_id_token", 401)
    if not audiences:
        raise AccountError("provider_not_configured", 404)
    try:
        signing_key = key if key is not None else _jwks_client(jwks_url).get_signing_key_from_jwt(token).key
        claims = jwt.decode(token, signing_key, algorithms=["RS256"], audience=audiences,
                            options={"require": ["exp", "iat", "sub", "iss", "aud"], "verify_iss": False},
                            leeway=60)
    except AccountError:
        raise
    except Exception:
        raise AccountError("bad_id_token", 401)
    if claims.get("iss") not in issuers:
        raise AccountError("bad_id_token", 401)
    return claims


async def verify_apple(id_token: str, bundle_id: str, key=None) -> VerifiedId:
    claims = await asyncio.to_thread(verify_id_token, id_token, jwks_url=APPLE_JWKS, issuers=(APPLE_ISSUER,),
                                     audiences=[bundle_id] if bundle_id else [], key=key)
    return VerifiedId("apple", str(claims["sub"]))


async def verify_google(id_token: str, client_ids: list[str], key=None) -> VerifiedId:
    claims = await asyncio.to_thread(verify_id_token, id_token, jwks_url=GOOGLE_JWKS, issuers=GOOGLE_ISSUERS,
                                     audiences=client_ids, key=key)
    name = claims.get("given_name") or claims.get("name")
    return VerifiedId("google", str(claims["sub"]), str(name)[:64] if name else None)


# ------------------------------------------------------------------ Sign in with Apple REST
@dataclass
class AppleKey:
    team_id: str
    key_id: str
    private_key: str
    client_id: str

    @property
    def ok(self) -> bool:
        return bool(self.team_id and self.key_id and self.private_key and self.client_id)

    def client_secret(self) -> str:
        now = int(time.time())
        return jwt.encode({"iss": self.team_id, "iat": now, "exp": now + 300, "aud": APPLE_ISSUER,
                           "sub": self.client_id}, self.private_key.replace("\\n", "\n"),
                          algorithm="ES256", headers={"kid": self.key_id})


def _post_form(url: str, fields: dict) -> dict:
    req = urllib.request.Request(url, data=urllib.parse.urlencode(fields).encode(),
                                 headers={"Content-Type": "application/x-www-form-urlencoded"})
    with urllib.request.urlopen(req, timeout=10) as r:  # noqa: S310 (fixed https host)
        body = r.read()
    return json.loads(body) if body else {}


async def apple_refresh_token(key: AppleKey, authorization_code: str) -> str | None:
    """Exchanges the one-time authorization code; the refresh token is what revocation needs."""
    if not key.ok or not authorization_code:
        return None
    try:
        data = await asyncio.to_thread(_post_form, f"{APPLE_ISSUER}/auth/token", {
            "client_id": key.client_id, "client_secret": key.client_secret(),
            "code": authorization_code, "grant_type": "authorization_code"})
        return data.get("refresh_token")
    except Exception:
        return None


async def apple_revoke(key: AppleKey, refresh_token: str) -> bool:
    if not key.ok or not refresh_token:
        return False
    try:
        await asyncio.to_thread(_post_form, f"{APPLE_ISSUER}/auth/revoke", {
            "client_id": key.client_id, "client_secret": key.client_secret(),
            "token": refresh_token, "token_type_hint": "refresh_token"})
        return True
    except Exception:
        return False


# ------------------------------------------------------------------ login / binding
async def _identity(s: AsyncSession, provider: str, subject: str) -> UserIdentity | None:
    return await s.scalar(select(UserIdentity).where(UserIdentity.provider == provider,
                                                     UserIdentity.subject == subject))


async def _usable(s: AsyncSession, user_id: int) -> User | None:
    u = await s.get(User, user_id)
    return u if u is not None and u.deleted_at is None and not u.banned else None


async def login_guest(s: AsyncSession, device_secret: str) -> User:
    """First app start creates a guest account; later starts log into whatever the device is bound to."""
    sub = guest_subject(device_secret)
    ident = await _identity(s, "guest", sub)
    if ident is not None:
        user = await _usable(s, ident.user_id)
        if user is None:
            raise AccountError("forbidden", 403)
        ident.last_used_at = utcnow()
        user.last_seen_at = utcnow()
        return user
    user = User(telegram_id=None, first_name=guest_name(), coins=0, crystals=0, xp=0, trophies=0)
    s.add(user)
    await setup_new_user(s, user)
    s.add(UserIdentity(user_id=user.id, provider="guest", subject=sub))
    return user


async def _bind_device(s: AsyncSession, device_secret: str | None, user: User) -> None:
    if not device_secret:
        return
    sub = guest_subject(device_secret)
    ident = await _identity(s, "guest", sub)
    if ident is None:
        s.add(UserIdentity(user_id=user.id, provider="guest", subject=sub))
    else:
        ident.user_id = user.id
        ident.last_used_at = utcnow()


async def login_provider(s: AsyncSession, vid: VerifiedId, device_secret: str | None,
                         refresh_token: str | None = None) -> tuple[User, bool]:
    """Apple / Google login. Returns (user, switched): switched means the device moved to another account.

    Known identity -> its account. Unknown identity -> attached to the device's current account (the guest
    progress is kept and is now safe), or a new account if the device has none.
    """
    ident = await _identity(s, vid.provider, vid.subject)
    switched = False
    if ident is not None:
        user = await _usable(s, ident.user_id)
        if user is None:
            raise AccountError("forbidden", 403)
        ident.last_used_at = utcnow()
        if refresh_token:
            ident.secret = refresh_token
        if device_secret:
            dev = await _identity(s, "guest", guest_subject(device_secret))
            switched = dev is not None and dev.user_id != user.id
    else:
        user = None
        if device_secret:
            dev = await _identity(s, "guest", guest_subject(device_secret))
            if dev is not None:
                user = await _usable(s, dev.user_id)
        if user is None:
            user = User(telegram_id=None, first_name=vid.name or guest_name(), coins=0, crystals=0, xp=0, trophies=0)
            s.add(user)
            await setup_new_user(s, user)
        s.add(UserIdentity(user_id=user.id, provider=vid.provider, subject=vid.subject, secret=refresh_token))
    await _bind_device(s, device_secret, user)
    user.last_seen_at = utcnow()
    return user, switched


async def identities_view(s: AsyncSession, user: User) -> dict:
    rows = (await s.scalars(select(UserIdentity.provider).where(UserIdentity.user_id == user.id))).all()
    return {"telegram": user.telegram_id is not None, "apple": "apple" in rows, "google": "google" in rows}


# ------------------------------------------------------------------ Telegram link code
def new_link_code() -> str:
    return "".join(str(secrets.randbelow(10)) for _ in range(LINK_CODE_DIGITS))


async def redeem_link_code(s: AsyncSession, user_id: int, device_secret: str) -> User:
    user = await _usable(s, user_id)
    if user is None:
        raise AccountError("bad_code", 400)
    await _bind_device(s, device_secret, user)
    user.last_seen_at = utcnow()
    return user


# ------------------------------------------------------------------ deletion
async def delete_account(s: AsyncSession, user: User, apple_key: AppleKey | None = None) -> dict:
    """Deletes the account (App Store 5.1.1(v), Google Play account deletion policy).

    Personal data goes: name, username, Telegram id and photo, uploaded avatar, every login identity
    (Sign in with Apple grants are revoked). What stays, without anything that names the person: the
    ledger and payment records (accounting and refunds) and match records (other players' history).
    """
    revoked = 0
    for ident in (await s.scalars(select(UserIdentity).where(UserIdentity.user_id == user.id))).all():
        if ident.provider == "apple" and ident.secret and apple_key is not None:
            revoked += await apple_revoke(apple_key, ident.secret)
    await s.execute(delete(UserIdentity).where(UserIdentity.user_id == user.id))
    await s.execute(delete(UserAvatar).where(UserAvatar.user_id == user.id))
    user.telegram_id = None
    user.username = None
    user.first_name = ""
    user.tg_photo_url = None
    user.avatar_kind = "auto"
    user.selected_title = None
    user.deleted_at = utcnow()
    user.banned = True  # existing session tokens stop working at once
    return {"ok": True, "apple_revoked": revoked}
