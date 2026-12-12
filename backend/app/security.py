"""Telegram initData validation and short-lived session tokens.

initData check follows https://core.telegram.org/bots/webapps
("Validating data received via the Mini App"):
  data_check_string = "\n".join(sorted(f"{k}={v}") for every field except hash)
  secret_key = HMAC_SHA256(key=b"WebAppData", msg=bot_token)
  valid      = hex(HMAC_SHA256(key=secret_key, msg=data_check_string)) == hash
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
from dataclasses import dataclass
from urllib.parse import parse_qsl


class AuthError(Exception):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def validate_init_data(init_data: str, bot_token: str, max_age: int, now: float | None = None) -> dict:
    if not init_data or not bot_token:
        raise AuthError("missing")
    if len(init_data) > 8192:
        raise AuthError("too_long")
    try:
        pairs = parse_qsl(init_data, keep_blank_values=True, strict_parsing=True)
    except ValueError:
        raise AuthError("malformed")
    data = dict(pairs)
    if len(data) != len(pairs):
        raise AuthError("duplicate_keys")
    received = data.pop("hash", None)
    if not received:
        raise AuthError("no_hash")
    check = "\n".join(f"{k}={v}" for k, v in sorted(data.items()))
    secret = hmac.new(b"WebAppData", bot_token.encode(), hashlib.sha256).digest()
    expected = hmac.new(secret, check.encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, received):
        raise AuthError("bad_signature")
    try:
        auth_date = int(data.get("auth_date", "0"))
    except ValueError:
        raise AuthError("bad_auth_date")
    now = time.time() if now is None else now
    if auth_date <= 0 or now - auth_date > max_age or auth_date - now > 60:
        raise AuthError("expired")
    try:
        user = json.loads(data.get("user", ""))
        int(user["id"])
    except (ValueError, KeyError, TypeError):
        raise AuthError("no_user")
    return {"user": user, "auth_date": auth_date, "start_param": data.get("start_param"), "hash": received}


def sign_init_data(fields: dict, bot_token: str) -> str:
    """Test helper: produce initData exactly like Telegram does."""
    from urllib.parse import urlencode

    check = "\n".join(f"{k}={v}" for k, v in sorted(fields.items()))
    secret = hmac.new(b"WebAppData", bot_token.encode(), hashlib.sha256).digest()
    h = hmac.new(secret, check.encode(), hashlib.sha256).hexdigest()
    return urlencode({**fields, "hash": h})


class ReplayGuard:
    """Limits how many sessions one initData can create inside its validity window.

    In-memory implementation; the Redis-backed one for multi-instance deploys is
    planned in DEVELOPMENT_ROADMAP.md (stage 3).
    """

    def __init__(self, max_reuse: int, ttl: int) -> None:
        self.max_reuse = max_reuse
        self.ttl = ttl
        self._seen: dict[str, tuple[int, float]] = {}

    def check(self, key: str, now: float | None = None) -> None:
        now = time.time() if now is None else now
        if len(self._seen) > 50_000:
            self._seen = {k: v for k, v in self._seen.items() if v[1] > now}
        count, exp = self._seen.get(key, (0, now + self.ttl))
        if exp < now:
            count, exp = 0, now + self.ttl
        if count >= self.max_reuse:
            raise AuthError("init_data_reused")
        self._seen[key] = (count + 1, exp)


def _b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def _unb64(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


@dataclass
class Session:
    user_id: int
    exp: int


def issue_token(user_id: int, secret: str, ttl: int, now: float | None = None) -> tuple[str, int]:
    now = time.time() if now is None else now
    exp = int(now) + ttl
    body = _b64(json.dumps({"u": user_id, "e": exp}, separators=(",", ":")).encode())
    sig = _b64(hmac.new(secret.encode(), body.encode(), hashlib.sha256).digest())
    return f"{body}.{sig}", exp


def read_token(token: str, secret: str, now: float | None = None) -> Session:
    try:
        body, sig = token.split(".")
        good = _b64(hmac.new(secret.encode(), body.encode(), hashlib.sha256).digest())
        if not hmac.compare_digest(good, sig):
            raise AuthError("bad_token")
        d = json.loads(_unb64(body))
        s = Session(int(d["u"]), int(d["e"]))
    except AuthError:
        raise
    except Exception:
        raise AuthError("bad_token")
    if s.exp < (time.time() if now is None else now):
        raise AuthError("token_expired")
    return s


class TokenBucket:
    def __init__(self, rate: float, burst: int) -> None:
        self.rate, self.burst = rate, burst
        self.tokens = float(burst)
        self.t = time.monotonic()

    def take(self) -> bool:
        now = time.monotonic()
        self.tokens = min(self.burst, self.tokens + (now - self.t) * self.rate)
        self.t = now
        if self.tokens >= 1:
            self.tokens -= 1
            return True
        return False
