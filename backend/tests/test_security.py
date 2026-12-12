import json
import time

import pytest

from app.kv import MemoryKV

from app.security import (AuthError, ReplayGuard, issue_token, read_token, sign_init_data,
                          validate_init_data)

TOKEN = "123456:TEST-token"


def fields(**kw):
    base = {"auth_date": str(int(time.time())), "query_id": "AAH",
            "user": json.dumps({"id": 777, "first_name": "Оля"}, ensure_ascii=False),
            "signature": "abc"}
    base.update(kw)
    return base


def test_valid_init_data():
    d = validate_init_data(sign_init_data(fields(), TOKEN), TOKEN, 3600)
    assert d["user"]["id"] == 777


def test_tampered_init_data_rejected():
    raw = sign_init_data(fields(), TOKEN).replace("777", "778")
    with pytest.raises(AuthError) as e:
        validate_init_data(raw, TOKEN, 3600)
    assert e.value.code == "bad_signature"


def test_wrong_bot_token_rejected():
    with pytest.raises(AuthError):
        validate_init_data(sign_init_data(fields(), TOKEN), "999:other", 3600)


def test_expired_and_future_auth_date():
    old = sign_init_data(fields(auth_date=str(int(time.time()) - 7200)), TOKEN)
    with pytest.raises(AuthError) as e:
        validate_init_data(old, TOKEN, 3600)
    assert e.value.code == "expired"
    future = sign_init_data(fields(auth_date=str(int(time.time()) + 3600)), TOKEN)
    with pytest.raises(AuthError):
        validate_init_data(future, TOKEN, 3600)


@pytest.mark.parametrize("raw", ["", "garbage", "hash=abc", "a=1&a=2&hash=x"])
def test_malformed(raw):
    with pytest.raises(AuthError):
        validate_init_data(raw, TOKEN, 3600)


async def test_replay_guard_limits_reuse():
    g = ReplayGuard(MemoryKV(), max_reuse=2, ttl=10)
    await g.check("h")
    await g.check("h")
    with pytest.raises(AuthError):
        await g.check("h")
    await g.check("other")


def test_session_token_roundtrip_and_tamper():
    tok, exp = issue_token(5, "s" * 32, 60)
    assert read_token(tok, "s" * 32).user_id == 5
    with pytest.raises(AuthError):
        read_token(tok, "x" * 32)
    body, sig = tok.split(".")
    with pytest.raises(AuthError):
        read_token(body[:-1] + ("A" if body[-1] != "A" else "B") + "." + sig, "s" * 32)
    with pytest.raises(AuthError) as e:
        read_token(tok, "s" * 32, now=exp + 1)
    assert e.value.code == "token_expired"
