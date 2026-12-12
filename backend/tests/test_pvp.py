"""Stage 3: matchmaking, PvP over WebSocket, friendly duels, rematch, anti-abuse, recovery."""
import asyncio
import time

from sqlalchemy import select

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.db import Database, MatchRecord, User, utcnow
from app.kv import MemoryKV, RedisKV
from app.main import create_app
from app.matches import MatchService
from app.matchmaking import Matchmaker, Ticket, compatible
from app.rating import elo_delta, league_for, league_progress
from engine import DEFAULT_RULES, Command, replay
from engine.board import Board
from engine.rules import Rules

from test_api import BOT, H, _db_url, auth, login, recv_until


# ------------------------------------------------------------- matchmaking
def T(uid, mmr, joined=0.0, mode="ranked", rtt=50, last=None):
    return Ticket(uid, mode, mmr, "inferno", f"p{uid}", joined, rtt, last)


def test_window_grows_with_wait():
    a, b = T(1, 1000), T(2, 1300)
    assert not compatible(a, b, now=1)
    assert compatible(a, b, now=12)  # 100 + 20*11 > 300


def test_modes_and_self_never_pair():
    assert not compatible(T(1, 1000), T(2, 1000, mode="quick"), 0)
    assert not compatible(T(1, 1000), T(1, 1000), 0)


def test_high_latency_waits_then_relaxes():
    a, b = T(1, 1000, rtt=50), T(2, 1000, rtt=900)
    assert not compatible(a, b, now=5)
    assert compatible(a, b, now=20)


def test_repeat_opponent_cooldown():
    a, b = T(1, 1000, last=2), T(2, 1000, last=1)
    assert not compatible(a, b, now=5)
    assert compatible(a, b, now=40)


def test_pairs_closest_rating_longest_waiting_first():
    mm = Matchmaker()
    for t in [T(1, 1000, 0), T(2, 1500, 1), T(3, 1050, 2), T(4, 1490, 3)]:
        mm.join(t)
    pairs = {frozenset((a.user_id, b.user_id)) for a, b in mm.find_pairs(now=4)}
    assert pairs == {frozenset((1, 3)), frozenset((2, 4))}
    assert mm.queue == {}


def test_elo_and_leagues():
    assert elo_delta(1000, 1000, 1, 0) == 20 and elo_delta(1000, 1000, 0, 50) == -12
    assert elo_delta(1400, 1000, 1, 50) < elo_delta(1000, 1400, 1, 50)
    assert league_for(0) == "Новачок" and league_for(650) == "Золото" and league_for(5000) == "Чемпіон"
    assert league_progress(650) == {"floor": 600, "next": 1000, "next_name": "Платина"}
    assert league_progress(0)["next"] == 100 and league_progress(5000)["next"] is None


@pytest.mark.parametrize("kind", ["memory", "redis"])
async def test_kv_backends(kind):
    if kind == "redis":
        kv = RedisKV("redis://127.0.0.1:6379/15", prefix=f"t{time.time_ns()}:")
        try:
            await kv.r.ping()
        except Exception:
            pytest.skip("redis not available")
    else:
        kv = MemoryKV()
    assert await kv.incr("a", 10) == 1 and await kv.incr("a", 10) == 2
    await kv.set("k", "v", 10)
    assert await kv.get("k") == "v"
    assert await kv.pop("k") == "v" and await kv.pop("k") is None
    await kv.close()


# --------------------------------------------------------- websocket PvP
@pytest.fixture
def client(tmp_path):
    s = Settings(env="test", bot_token=BOT, database_url=_db_url(tmp_path), session_secret="t" * 40,
                 dev_auth=True, bot_think_ms=0)
    with TestClient(create_app(s)) as c:
        yield c


def play_turns(ws_by_seat, view_by_seat, mid, seqs, max_cmds=200):
    """Both players make the first valid move whenever it is their turn, until the match ends."""
    last = view_by_seat
    for _ in range(max_cmds):
        st = last[0]["state"]
        if st["finished"]:
            return last
        p = st["turn_player"]
        b = Board.from_snapshot(DEFAULT_RULES, st["board"])
        a, c = b.valid_moves()[0]
        seqs[p] += 1
        ws_by_seat[p].send_json({"t": "match.swap", "match_id": mid, "a": list(a), "b": list(c), "seq": seqs[p]})
        last = {s: recv_until(ws_by_seat[s], lambda m: m["t"] == "match.event") for s in (0, 1)}
    raise AssertionError("match did not finish")


def test_ranked_match_between_two_players(client):
    t1, t2 = login(client, 5001), login(client, 5002)
    with client.websocket_connect("/ws") as w1, client.websocket_connect("/ws") as w2:
        auth(w1, t1)
        auth(w2, t2)
        w1.send_json({"t": "queue.join", "mode": "ranked", "hero": "inferno"})
        assert recv_until(w1, lambda m: m["t"].startswith("queue"))["t"] == "queue.joined"
        w2.send_json({"t": "queue.join", "mode": "ranked", "hero": "frost"})
        s1 = recv_until(w1, lambda m: m["t"] == "match.state")
        s2 = recv_until(w2, lambda m: m["t"] == "match.state")
        assert s1["match_id"] == s2["match_id"] and s1["mode"] == "ranked"
        assert {s1["you"], s2["you"]} == {0, 1}
        assert not any(p["is_bot"] for p in s1["players"])
        mid = s1["match_id"]
        ws = {s1["you"]: w1, s2["you"]: w2}
        # wrong player cannot move
        other = 1 - s1["state"]["turn_player"]
        ws[other].send_json({"t": "match.swap", "match_id": mid, "a": [0, 0], "b": [0, 1], "seq": 1})
        assert recv_until(ws[other], lambda m: m["t"] == "error")["code"] in ("not_your_turn", "invalid_move")
        seqs = {0: 1, 1: 1}
        final = play_turns(ws, {s1["you"]: s1, s2["you"]: s2}, mid, seqs)
        r0, r1 = final[0]["rewards"], final[1]["rewards"]
        winner = final[0]["state"]["winner"]
        if winner is None:
            # a rare draw after the extra round (seeds are random): both sides see a draw, nobody gains trophies
            assert r0["outcome"] == r1["outcome"] == "draw"
            assert r0["granted"].get("trophies", 0) == 0 == r1["granted"].get("trophies", 0)
            return
        w, l = (r0, r1) if winner == 0 else (r1, r0)
        assert w["outcome"] == "win" and w["granted"] == {"coins": 160, "xp": 50, "trophies": 25}  # 80 + first-win-of-day 80
        assert w["bonus"]["streak"] == 1 and w["bonus"]["daily_wins"] == 1 and w["bonus"]["daily_coins"] == 80
        assert l["bonus"]["streak"] == 0
        assert l["outcome"] == "loss" and l["granted"] == {"coins": 30, "xp": 20}  # newcomer protection
        assert w["rating_delta"] > 0 > l["rating_delta"]
        assert final[0]["rematch"]["available"]
        # rematch: both must ask; it is a friendly game
        w1.send_json({"t": "match.rematch", "match_id": mid})
        assert recv_until(w1, lambda m: m["t"] == "rematch.requested")
        w2.send_json({"t": "match.rematch", "match_id": mid})
        n1 = recv_until(w1, lambda m: m["t"] == "match.state")
        assert n1["mode"] == "friendly" and n1["match_id"] != mid
    me1 = client.get("/api/me", headers=H(t1)).json()
    assert me1["ranked_played"] == 1 and me1["league"] in ("Новачок",)
    rep = client.get(f"/api/matches/{mid}/replay", headers=H(t1)).json()
    m = replay(Rules(**rep["rules"]), int(rep["seed"]), rep["heroes"], rep["commands"])
    assert m.state_hash() == rep["final_hash"]


def test_queue_leave_and_busy_rules(client):
    t1 = login(client, 5101)
    with client.websocket_connect("/ws") as w1:
        auth(w1, t1)
        w1.send_json({"t": "queue.join", "mode": "nonsense", "hero": "inferno"})
        assert recv_until(w1, lambda m: m["t"] == "error")["code"] == "bad_mode"
        w1.send_json({"t": "queue.join", "mode": "quick", "hero": "king"})
        assert recv_until(w1, lambda m: m["t"] == "error")["code"] == "hero_not_owned"
        w1.send_json({"t": "queue.join", "mode": "quick", "hero": "volt"})
        recv_until(w1, lambda m: m["t"] == "queue.joined")
        w1.send_json({"t": "queue.leave"})
        assert recv_until(w1, lambda m: m["t"] == "queue.left")["was_queued"] is True
        w1.send_json({"t": "training.start", "hero": "volt"})
        mid = recv_until(w1, lambda m: m["t"] == "match.state")["match_id"]
        w1.send_json({"t": "queue.join", "mode": "quick", "hero": "volt"})
        assert recv_until(w1, lambda m: m["t"] == "error")["code"] == "already_in_match"
        w1.send_json({"t": "match.rematch", "match_id": mid})
        assert recv_until(w1, lambda m: m["t"] == "error")["code"] == "rematch_not_available"


def test_friendly_invite_presence_and_forfeit(client):
    t1, t2, t3 = login(client, 5201), login(client, 5202), login(client, 5203)
    with client.websocket_connect("/ws") as w1, client.websocket_connect("/ws") as w2:
        auth(w1, t1)
        auth(w2, t2)
        w1.send_json({"t": "invite.create", "hero": "volt"})
        code = recv_until(w1, lambda m: m["t"] == "invite.created")["code"]
        w1.send_json({"t": "invite.accept", "code": code})
        assert recv_until(w1, lambda m: m["t"] == "error")["code"] == "own_invite"
        w2.send_json({"t": "invite.accept", "code": "nope"})
        assert recv_until(w2, lambda m: m["t"] == "error")["code"] == "invite_expired"
        w2.send_json({"t": "invite.accept", "code": code, "hero": "frost"})
        s2 = recv_until(w2, lambda m: m["t"] == "match.state")
        s1 = recv_until(w1, lambda m: m["t"] == "match.state")
        assert s1["mode"] == s2["mode"] == "friendly"
        mid = s1["match_id"]
        # invite is single-use
        with client.websocket_connect("/ws") as w3:
            auth(w3, t3)
            w3.send_json({"t": "invite.accept", "code": code})
            assert recv_until(w3, lambda m: m["t"] == "error")["code"] == "invite_expired"
        # opponent drops: presence is reported, match keeps running
        with client.websocket_connect("/ws") as w2b:
            auth(w2b, t2)
        w2.close()
        p = recv_until(w1, lambda m: m["t"] == "match.presence" and m["online"] is False)
        assert p["seat"] == s2["you"]
        w1.send_json({"t": "match.forfeit", "match_id": mid, "seq": 1})
        end = recv_until(w1, lambda m: m["t"] == "match.event" and m["state"]["finished"])
        assert end["rewards"]["outcome"] == "loss" and end["rewards"]["granted"] == {"xp": 10}


# ---------------------------------------------------- service-level rules
@pytest.fixture
async def svc(tmp_path):
    db = Database(f"sqlite+aiosqlite:///{tmp_path}/s.db")
    await db.create_all()
    clock = [1000.0]
    service = MatchService(db, bot_think_ms=0, clock=lambda: clock[0])
    async with db.sessions() as s:
        async with s.begin():
            for uid in (1, 2):
                s.add(User(id=uid, telegram_id=uid, first_name=f"U{uid}", coins=0, crystals=0, xp=0, trophies=500))
    yield service, db, clock
    await db.dispose()


async def ranked_game(service, forfeit_at_turn=None, mode="ranked"):
    a = Ticket(1, mode, 1000, "inferno", "U1", 0)
    b = Ticket(2, mode, 1000, "frost", "U2", 0)
    lm = await service._start_pvp([a, b], mode)
    seq = {0: 0, 1: 0}
    while not lm.match.finished:
        p = lm.match.turn_player
        seq[p] += 1
        if forfeit_at_turn is not None and lm.match.turn_number >= forfeit_at_turn:
            await service.client_command(lm.seats[p], {"t": "match.forfeit", "match_id": lm.id, "seq": seq[p]})
            break
        a_, b_ = lm.match.board.valid_moves()[0]
        await service.client_command(lm.seats[p], {"t": "match.swap", "match_id": lm.id,
                                                    "a": list(a_), "b": list(b_), "seq": seq[p]})
    return lm


async def test_pair_limit_stops_rewards(svc):
    service, db, _ = svc
    for _ in range(3):
        lm = await ranked_game(service)
        assert "pair_limit" not in lm.flags
    lm = await ranked_game(service)
    assert "pair_limit" in lm.flags
    assert all(r["granted"] == {} for r in lm.rewards.values())


async def test_win_streak_and_daily_wins(svc):
    from app.db import LedgerEntry
    service, db, _ = svc
    streak, daily, crystals = {1: 0, 2: 0}, {1: 0, 2: 0}, {1: 0, 2: 0}
    for _ in range(8):
        lm = await ranked_game(service, mode="quick")
        for seat, uid in enumerate(lm.seats):
            r = lm.rewards[seat]
            if r["outcome"] == "win":
                streak[uid] += 1
                daily[uid] += 1
                base = 40  # quick win coins
                pct = 200 if streak[uid] >= 10 else 100 if streak[uid] >= 5 else 50 if streak[uid] >= 3 else 0
                exp = base + base * pct // 100 + (base if daily[uid] <= 3 else 0)
                assert r["granted"]["coins"] == exp, (r, streak[uid], daily[uid])
                if daily[uid] == 3:
                    assert r["granted"]["crystals"] == 10
                    crystals[uid] += 10
                else:
                    assert "crystals" not in r["granted"]
            elif r["outcome"] == "loss":
                streak[uid] = 0
            assert r["bonus"]["streak"] == streak[uid]
    async with db.sessions() as s:
        for uid in (1, 2):
            u = await s.get(User, uid)
            assert u.win_streak == streak[uid] and u.crystals == crystals[uid]
            assert u.best_streak >= u.win_streak
        rows = (await s.execute(select(LedgerEntry).where(LedgerEntry.reason == "daily_win"))).scalars().all()
        assert len({r.idempotency_key for r in rows}) == len(rows)


async def test_friendly_and_training_do_not_move_streak(svc):
    service, db, _ = svc
    lm = await ranked_game(service, mode="friendly")
    for r in lm.rewards.values():
        assert "daily_coins" not in r["bonus"] and r["bonus"]["streak"] == 0


async def test_early_forfeit_gives_winner_xp_only(svc):
    service, db, _ = svc
    lm = await ranked_game(service, forfeit_at_turn=2)
    assert "early_forfeit" in lm.flags
    winner = lm.match.winner
    assert lm.rewards[winner]["granted"] == {"xp": 50}
    assert lm.rewards[winner]["rating_delta"] == 0
    lm2 = await ranked_game(service, forfeit_at_turn=4)
    assert "early_forfeit" not in lm2.flags


async def test_timeout_and_no_moves_flag(svc):
    service, db, clock = svc
    lm = await service._start_pvp([Ticket(1, "quick", 1000, "inferno", "U1", 0),
                                   Ticket(2, "quick", 1000, "frost", "U2", 0)], "quick")
    for _ in range(20):
        if lm.match.finished:
            break
        clock[0] += 40  # nobody moves; the server times out every turn
        await service.tick()
    assert lm.match.finished and lm.match.end_reason == "draw"
    assert "no_moves" in lm.flags and all(r["granted"] == {} for r in lm.rewards.values())


async def test_recovery_after_restart(svc):
    service, db, clock = svc
    lm = await service._start_pvp([Ticket(1, "ranked", 1000, "inferno", "U1", 0),
                                   Ticket(2, "ranked", 1000, "frost", "U2", 0)], "ranked")
    for i in range(4):
        p = lm.match.turn_player
        a, b = lm.match.board.valid_moves()[0]
        await service.client_command(lm.seats[p], {"t": "match.swap", "match_id": lm.id,
                                                   "a": list(a), "b": list(b), "seq": 10 + i})
    before = lm.match.state_hash()
    # "restart": a brand-new service over the same database
    fresh = MatchService(db, bot_think_ms=0, clock=lambda: clock[0])
    await fresh.start(run_loop=False)
    rec = fresh.live[lm.id]
    assert rec.match.state_hash() == before
    assert fresh.active_match_for(1) is rec and fresh.active_match_for(2) is rec
    # a command replayed from before the restart is still recognised as a duplicate
    seat = rec.match.turn_player
    last = rec.last_seq.get(seat, 0)
    if last:
        ack = await fresh.client_command(rec.seats[seat], {"t": "match.forfeit", "match_id": lm.id, "seq": last})
        assert ack.get("duplicate") is True
    async with db.sessions() as s:
        assert (await s.get(MatchRecord, lm.id)).status == "active"


def test_rounds_grow_with_trophies():
    from app.matches import rounds_for_trophies
    assert [rounds_for_trophies(t) for t in (0, 99, 100, 1000, 3600)] == [3, 3, 5, 5, 5]


async def test_ranked_match_rounds_follow_ladder(svc):
    service, db, _ = svc
    async with db.sessions() as s:
        for u in (await s.execute(select(User))).scalars():
            u.trophies = 1200
        await s.commit()
    lm = await ranked_game(service)
    assert lm.match.rules.rounds == 5
