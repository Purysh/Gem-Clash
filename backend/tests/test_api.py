"""Integration tests: HTTP auth, profile, and a full training match over WebSocket."""
import asyncio
import json
import os
import time

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.db import Base, Database
from app.main import create_app
from app.security import sign_init_data
from engine import DEFAULT_RULES, replay
from engine.rules import Rules

BOT = "123456:TEST-token"


def _db_url(tmp_path):
    """TEST_DATABASE_URL=postgresql+asyncpg://... runs the suite on PostgreSQL."""
    url = os.environ.get("TEST_DATABASE_URL")
    if not url:
        return f"sqlite+aiosqlite:///{tmp_path}/t.db"

    async def reset():
        db = Database(url)
        async with db.engine.begin() as conn:
            await conn.run_sync(Base.metadata.drop_all)
        await db.dispose()

    asyncio.run(reset())
    return url


@pytest.fixture
def client(tmp_path):
    s = Settings(env="test", bot_token=BOT, database_url=_db_url(tmp_path),
                 session_secret="t" * 40, dev_auth=True, bot_think_ms=0, init_data_max_reuse=3)
    with TestClient(create_app(s)) as c:
        yield c


def login(c, tg_id=1001):
    r = c.post("/api/auth/dev", json={"telegram_id": tg_id, "first_name": "Тест"})
    assert r.status_code == 200
    return r.json()["token"]


def H(tok):
    return {"Authorization": f"Bearer {tok}"}


def test_telegram_auth_and_profile(client):
    init = sign_init_data({"auth_date": str(int(time.time())),
                           "user": json.dumps({"id": 42, "first_name": "Ann"})}, BOT)
    r = client.post("/api/auth/telegram", json={"init_data": init})
    assert r.status_code == 200
    me = client.get("/api/me", headers=H(r.json()["token"])).json()
    assert me["first_name"] == "Ann" and me["coins"] == 200 and me["level"] == 1
    assert me["heroes"] == ["frost", "inferno", "volt"]
    # a second login must not grant the starting balance again
    r2 = client.post("/api/auth/telegram", json={"init_data": init})
    assert client.get("/api/me", headers=H(r2.json()["token"])).json()["coins"] == 200
    client.post("/api/auth/telegram", json={"init_data": init})
    assert client.post("/api/auth/telegram", json={"init_data": init}).status_code == 401  # reuse cap


def test_bad_auth(client):
    assert client.post("/api/auth/telegram", json={"init_data": "user=1&hash=00"}).status_code == 401
    assert client.get("/api/me").status_code == 401
    assert client.get("/api/me", headers=H("x.y")).status_code == 401


def test_prefs_require_owned_hero(client):
    tok = login(client)
    assert client.post("/api/me/prefs", json={"selected_hero": "king"}, headers=H(tok)).status_code == 400
    assert client.post("/api/me/prefs", json={"selected_hero": "volt"}, headers=H(tok)).status_code == 200
    assert client.get("/api/me", headers=H(tok)).json()["selected_hero"] == "volt"


def auth(ws, tok):
    """Authenticate a socket; answers the server's latency probe. Returns the hello message."""
    ws.send_json({"t": "auth", "token": tok})
    hello = ws.receive_json()
    assert hello["t"] == "hello"
    probe = ws.receive_json()
    assert probe["t"] == "rtt.probe"
    ws.send_json({"t": "rtt.echo", "ts": probe["ts"]})
    return hello


def recv_until(ws, pred, limit=400):
    for _ in range(limit):
        m = ws.receive_json()
        if pred(m):
            return m
    raise AssertionError("message not received")


def test_ws_rejects_bad_token(client):
    with client.websocket_connect("/ws") as ws:
        ws.send_json({"t": "auth", "token": "nope"})
        assert ws.receive_json()["t"] == "error"


def test_full_training_match_over_websocket(client):
    tok = login(client)
    with client.websocket_connect("/ws") as ws:
        auth(ws, tok)
        ws.send_json({"t": "training.start", "hero": "king", "difficulty": "easy", "req": 1})
        assert ws.receive_json()["code"] == "hero_not_owned"
        ws.send_json({"t": "training.start", "hero": "inferno", "difficulty": "easy", "req": 2})
        st = recv_until(ws, lambda m: m["t"] == "match.state")
        mid, me = st["match_id"], st["you"]
        assert st["players"][1]["is_bot"] is True
        seq = 0
        last = st
        bad_tested = dup_tested = False
        while not last["state"]["finished"]:
            if last["state"]["turn_player"] == me:
                from engine.board import Board
                b = Board.from_snapshot(DEFAULT_RULES, last["state"]["board"])
                if not bad_tested:
                    seq += 1
                    ws.send_json({"t": "match.swap", "match_id": mid, "a": [0, 0], "b": [5, 5], "seq": seq})
                    assert recv_until(ws, lambda m: m["t"] == "error")["code"] == "invalid_move"
                    bad_tested = True
                a, c = b.valid_moves()[0]
                seq += 1
                ws.send_json({"t": "match.swap", "match_id": mid, "a": list(a), "b": list(c), "seq": seq})
                last = recv_until(ws, lambda m: m["t"] == "match.event")
                recv_until(ws, lambda m: m["t"] == "ack")
                if not dup_tested:
                    ws.send_json({"t": "match.swap", "match_id": mid, "a": list(a), "b": list(c), "seq": seq})
                    assert recv_until(ws, lambda m: m["t"] == "ack")["duplicate"] is True
                    dup_tested = True
            else:
                last = recv_until(ws, lambda m: m["t"] == "match.event")
        rewards = last["rewards"]
        assert rewards["outcome"] in ("win", "loss", "draw")
        assert rewards["granted"]["xp"] > 0
    me_json = client.get("/api/me", headers=H(tok)).json()
    assert me_json["xp"] == rewards["granted"]["xp"]
    assert me_json["coins"] == 200  # training gives no currency
    assert me_json["active_match_id"] is None
    rep = client.get(f"/api/matches/{mid}/replay", headers=H(tok)).json()
    m = replay(Rules(**rep["rules"]), int(rep["seed"]), rep["heroes"], rep["commands"])
    assert m.state_hash() == rep["final_hash"]
    assert [p.score for p in m.players] == rep["scores"]
    # another user cannot read this replay
    other = login(client, 2002)
    assert client.get(f"/api/matches/{mid}/replay", headers=H(other)).status_code == 404


def test_reconnect_and_forfeit(client):
    tok = login(client)
    with client.websocket_connect("/ws") as ws:
        auth(ws, tok)
        ws.send_json({"t": "training.start", "hero": "frost", "difficulty": "normal"})
        mid = recv_until(ws, lambda m: m["t"] == "match.state")["match_id"]
    # connection lost; the match keeps running on the server
    assert client.get("/api/me", headers=H(tok)).json()["active_match_id"] == mid
    with client.websocket_connect("/ws") as ws:
        hello = auth(ws, tok)
        assert hello["active_match_id"] == mid
        ws.send_json({"t": "match.resync", "match_id": mid})
        st = recv_until(ws, lambda m: m["t"] == "match.state")
        assert st["match_id"] == mid
        ws.send_json({"t": "match.forfeit", "match_id": mid, "seq": st["last_seq"] + 1})
        end = recv_until(ws, lambda m: m["t"] == "match.event" and m["state"]["finished"])
        assert end["state"]["end_reason"] == "forfeit" and end["rewards"]["outcome"] == "loss"


def test_other_user_cannot_command_match(client):
    tok = login(client)
    with client.websocket_connect("/ws") as ws:
        auth(ws, tok)
        ws.send_json({"t": "training.start", "hero": "frost"})
        mid = recv_until(ws, lambda m: m["t"] == "match.state")["match_id"]
    other = login(client, 3003)
    with client.websocket_connect("/ws") as ws:
        auth(ws, other)
        ws.send_json({"t": "match.forfeit", "match_id": mid, "seq": 1})
        assert recv_until(ws, lambda m: m["t"] == "error")["code"] == "not_a_player"


def test_ws_rate_limit_and_size(client):
    tok = login(client)
    with client.websocket_connect("/ws") as ws:
        auth(ws, tok)
        ws.send_text("x" * 5000)
        assert ws.receive_json()["code"] == "too_large"
        codes = set()
        for _ in range(60):
            ws.send_json({"t": "ping"})
        for _ in range(60):
            m = ws.receive_json()
            codes.add(m.get("code") or m["t"])
        assert "rate_limited" in codes


def test_training_against_named_boss(client):
    tok = login(client)
    with client.websocket_connect("/ws") as ws:
        auth(ws, tok)
        ws.send_json({"t": "training.start", "hero": "volt", "difficulty": "easy", "boss": "nobody", "req": 1})
        assert recv_until(ws, lambda m: m["t"] == "error")["code"] == "bad_boss"
        ws.send_json({"t": "training.start", "hero": "volt", "difficulty": "easy", "boss": "panda", "req": 2})
        st = recv_until(ws, lambda m: m["t"] == "match.state")
        bot = st["players"][1 - st["you"]]
        assert bot["is_bot"] is True and bot["name"] == "Панда Жарко" and bot["hero"] == "inferno"


def test_first_boss_win_bonus_paid_once(client, monkeypatch):
    from app import matches as mm
    from app.economy import FIRST_BOSS_WIN
    from engine.match import Command

    monkeypatch.setattr(mm, "choose_command", lambda match, player, diff, rng: Command("forfeit", player))
    tok = login(client)

    def beat_boss(boss):
        with client.websocket_connect("/ws") as ws:
            auth(ws, tok)
            msg = {"t": "training.start", "hero": "volt", "difficulty": "easy", "req": 1}
            if boss:
                msg["boss"] = boss
            ws.send_json(msg)
            last = recv_until(ws, lambda m: m["t"] == "match.state")
            mid, me, seq = last["match_id"], last["you"], 0
            while not last["state"]["finished"]:
                if last["state"]["turn_player"] == me:
                    from engine.board import Board
                    a, c = Board.from_snapshot(DEFAULT_RULES, last["state"]["board"]).valid_moves()[0]
                    seq += 1
                    ws.send_json({"t": "match.swap", "match_id": mid, "a": list(a), "b": list(c), "seq": seq})
                last = recv_until(ws, lambda m: m["t"] == "match.event")
            return last["rewards"]

    before = client.get("/api/me", headers=H(tok)).json()
    first = beat_boss("panda")
    assert first["outcome"] == "win"
    assert first["granted"]["coins"] == FIRST_BOSS_WIN["coins"]
    assert first["granted"]["crystals"] == FIRST_BOSS_WIN["crystals"]
    after = client.get("/api/me", headers=H(tok)).json()
    assert after["coins"] >= before["coins"] + 300 and after["crystals"] >= before["crystals"] + 10  # level-ups may add more
    second = beat_boss("panda")
    assert second["outcome"] == "win" and "coins" not in second["granted"]
    plain = beat_boss(None)
    assert "coins" not in plain["granted"]


def test_shop_coin_title(client):
    tok = login(client)
    view = client.get("/api/shop", headers=H(tok)).json()
    assert view["stars_enabled"] is False
    assert [i["currency"] for i in view["items"]] == ["coins"] * 4  # Stars items are not listed when off
    assert client.post("/api/shop/coins/shop_regular", headers=H(tok)).json()["detail"] == "insufficient_funds"
    assert client.post("/api/shop/coins/star_founder", headers=H(tok)).json()["detail"] == "bad_item"
    assert client.post("/api/shop/stars/star_founder/invoice", headers=H(tok)).status_code == 404
    assert client.post("/internal/stars/paid", json={"telegram_id": 1001, "payload": "x", "currency": "XTR",
                                                     "amount": 49, "charge_id": "c"}).status_code == 404

    async def gift():
        db = client.app.state.db
        async with db.sessions() as s:
            async with s.begin():
                from sqlalchemy import select
                from app.db import User
                from app.ledger import apply_delta
                u = await s.scalar(select(User).where(User.telegram_id == 1001))
                await apply_delta(s, u, "coins", 1400, "test", "", "test:gift")
    client.portal.call(gift)
    r = client.post("/api/shop/coins/shop_regular", headers=H(tok)).json()
    assert r["ok"] and r["coins"] == 100 and r["title"] == "Завсідник ярмарку"
    assert client.post("/api/shop/coins/shop_regular", headers=H(tok)).json()["detail"] == "already_owned"
    assert client.get("/api/me", headers=H(tok)).json()["coins"] == 100
    assert client.post("/api/me/prefs", json={"selected_title": "shop_regular"}, headers=H(tok)).status_code == 200
    assert client.get("/api/me", headers=H(tok)).json()["title_name"] == "Завсідник ярмарку"


def test_stars_payment_flow(tmp_path):
    secret = "s" * 32
    s = Settings(env="test", bot_token=BOT, database_url=_db_url(tmp_path), session_secret="t" * 40, dev_auth=True,
                 bot_think_ms=0, stars_enabled=True, internal_secret=secret)
    with TestClient(create_app(s)) as c:
        tok = login(c)
        assert [i["id"] for i in c.get("/api/shop", headers=H(tok)).json()["items"]][-3:] == \
            ["star_founder", "star_gold_founder", "star_legend"]
        hs = {"X-Internal-Secret": secret}
        ev = {"telegram_id": 1001, "payload": "shop:1001:star_founder:abcd1234", "currency": "XTR", "amount": 49}
        assert c.post("/internal/stars/precheck", json=ev).status_code == 404  # no secret
        assert c.post("/internal/stars/precheck", json=ev, headers=hs).json() == {"ok": True}
        assert c.post("/internal/stars/precheck", json={**ev, "amount": 1}, headers=hs).json()["ok"] is False
        assert c.post("/internal/stars/precheck", json={**ev, "telegram_id": 7}, headers=hs).json()["ok"] is False
        paid = {**ev, "charge_id": "tg-charge-1"}
        assert c.post("/internal/stars/paid", json=paid, headers=hs).json()["title"] == "Засновник"
        assert c.post("/internal/stars/paid", json=paid, headers=hs).json().get("duplicate") is True
        inv = c.get("/api/progress", headers=H(tok)).json()["inventory"]
        assert sum(1 for i in inv if i["id"] == "star_founder") == 1
        assert c.post("/internal/stars/precheck", json=ev, headers=hs).json() == {"ok": False, "error": "already_owned"}


def test_journey_opens_bosses_in_order(client, monkeypatch):
    from app import matches as mm
    from app.journey import JOURNEY
    from engine.match import Command

    monkeypatch.setattr(mm, "choose_command", lambda match, player, diff, rng: Command("forfeit", player))
    tok = login(client)
    j = client.get("/api/journey", headers=H(tok)).json()
    assert [b["state"] for b in j["bosses"]] == ["open"] + ["locked"] * 9 and j["current"] == "panda"
    assert len(JOURNEY) == 10 and j["bosses"][1]["reward"] == {"coins": 400, "crystals": 15, "xp": 120}

    def start(boss):
        with client.websocket_connect("/ws") as ws:
            auth(ws, tok)
            ws.send_json({"t": "training.start", "hero": "volt", "difficulty": "hard", "boss": boss, "req": 1})
            last = recv_until(ws, lambda m: m["t"] in ("match.state", "error"))
            if last["t"] == "error":
                return last
            mid, me, seq = last["match_id"], last["you"], 0
            bot = last["players"][1 - me]
            while not last["state"]["finished"]:
                if last["state"]["turn_player"] == me:
                    from engine.board import Board
                    a, c = Board.from_snapshot(DEFAULT_RULES, last["state"]["board"]).valid_moves()[0]
                    seq += 1
                    ws.send_json({"t": "match.swap", "match_id": mid, "a": list(a), "b": list(c), "seq": seq})
                last = recv_until(ws, lambda m: m["t"] == "match.event")
            return {"rewards": last["rewards"], "bot": bot}

    locked = start("raccoon")
    assert locked["t"] == "error" and locked["code"] == "boss_locked"
    assert start("panda")["rewards"]["outcome"] == "win"
    j = client.get("/api/journey", headers=H(tok)).json()
    assert [b["state"] for b in j["bosses"]][:3] == ["done", "open", "locked"] and j["current"] == "raccoon"
    won = start("raccoon")
    assert won["bot"]["name"] == "Єнот Хапко" and won["bot"]["hero"] == "volt"
    assert won["rewards"]["granted"]["coins"] == 400 and won["rewards"]["granted"]["crystals"] == 15
    assert client.get("/api/journey", headers=H(tok)).json()["done"] == 2


def test_invite_link_rewards_both_once(client, monkeypatch):
    from app import matches as mm
    from app.invites import code_for, parse
    from engine.match import Command

    real = mm.choose_command

    def bot(match, player, diff, rng):  # the bot gives up only after the friend has really moved
        if any(c.player != player and c.type == "swap" for c in match.commands):
            return Command("forfeit", player)
        return real(match, player, diff, rng)

    monkeypatch.setattr(mm, "choose_command", bot)
    inviter = login(client, 2001)
    info = client.get("/api/invites", headers=H(inviter)).json()
    assert parse(info["code"]) is not None and info["joined"] == 0 and parse(code_for(12345)) == 12345
    coins0 = client.get("/api/me", headers=H(inviter)).json()["coins"]

    def join(tg_id, param):
        r = client.post("/api/auth/dev", json={"telegram_id": tg_id, "start_param": param})
        return r.json()["token"]

    friend = join(2002, info["code"])
    stranger = join(2003, "ref_zzzzzzzz")  # unknown inviter: ignored
    assert client.get("/api/invites", headers=H(inviter)).json()["joined"] == 1

    def play(tok):
        with client.websocket_connect("/ws") as ws:
            auth(ws, tok)
            ws.send_json({"t": "training.start", "hero": "volt", "difficulty": "easy", "req": 1})
            last = recv_until(ws, lambda m: m["t"] == "match.state")
            mid, me, seq = last["match_id"], last["you"], 0
            while not last["state"]["finished"]:
                if last["state"]["turn_player"] == me:
                    from engine.board import Board
                    a, c = Board.from_snapshot(DEFAULT_RULES, last["state"]["board"]).valid_moves()[0]
                    seq += 1
                    ws.send_json({"t": "match.swap", "match_id": mid, "a": list(a), "b": list(c), "seq": seq})
                last = recv_until(ws, lambda m: m["t"] == "match.event")
            return last["rewards"]

    first = play(friend)
    assert first["granted"]["crystals"] >= 10
    me = client.get("/api/me", headers=H(inviter)).json()
    assert me["coins"] == coins0 + 300
    play(friend)  # a second match pays nobody again
    assert client.get("/api/me", headers=H(inviter)).json()["coins"] == coins0 + 300
    assert client.get("/api/invites", headers=H(inviter)).json()["rewarded"] == 1
    play(stranger)
    assert client.get("/api/me", headers=H(inviter)).json()["coins"] == coins0 + 300
