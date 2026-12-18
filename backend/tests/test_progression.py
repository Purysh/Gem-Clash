"""Stage 4: heroes unlock, mastery, level rewards, quests, achievements, titles."""
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app import progression as prog
from app.config import Settings
from app.db import Database, HeroOwnership, LedgerEntry, User
from app.economy import level_from_xp
from app.ledger import LedgerError
from app.main import create_app
from app.matches import MatchService
from app.matchmaking import Ticket

from test_api import BOT, H, _db_url, auth, login, recv_until

NOW = datetime(2026, 12, 12, 10, tzinfo=timezone.utc)


def test_mastery_levels():
    assert prog.mastery_level(0) == (1, 0, 100)
    assert prog.mastery_level(100) == (2, 0, 150)
    assert prog.mastery_level(3200)[0] == 10 and prog.mastery_level(99999) == (10, 0, 0)


def test_quests_deterministic_and_rotate():
    a = prog.quests_for(7, NOW)
    assert a == prog.quests_for(7, NOW)
    assert len([q for p, q in a if p.startswith("d:")]) == 3 and len(a) == 5
    days = {tuple(q.id for _, q in prog.quests_for(7, datetime(2026, 12, d, tzinfo=timezone.utc))) for d in range(1, 15)}
    assert len(days) > 1
    assert prog.periods(NOW) == ("d:2026-12-12", "w:2026-W50")


@pytest.fixture
async def db(tmp_path):
    d = Database(f"sqlite+aiosqlite:///{tmp_path}/p.db")
    await d.create_all()
    async with d.sessions() as s:
        async with s.begin():
            s.add(User(id=1, telegram_id=1, first_name="A", coins=0, crystals=500, xp=0, trophies=0))
            for h in ("inferno", "frost", "volt"):
                s.add(HeroOwnership(user_id=1, hero_id=h, source="starter"))
    yield d
    await d.dispose()


async def test_unlock_with_crystals_is_idempotent_and_checked(db):
    async with db.sessions() as s:
        async with s.begin():
            u = await s.get(User, 1)
            await prog.unlock_with_crystals(s, u, "king")
            assert u.crystals == 300
            with pytest.raises(LedgerError):
                await prog.unlock_with_crystals(s, u, "king")
            with pytest.raises(LedgerError):
                await prog.unlock_with_crystals(s, u, "inferno")  # starter, not unlockable
            u.crystals = 10
            with pytest.raises(LedgerError):
                await prog.unlock_with_crystals(s, u, "cosmos")


async def test_level_rewards_and_auto_unlock(db):
    async with db.sessions() as s:
        async with s.begin():
            u = await s.get(User, 1)
            u.xp = 1800  # level 10
            levels, unlocked, granted = await prog.apply_level_ups(s, u)
            assert levels == list(range(2, 11))
            assert set(unlocked) == {"forest", "cosmos", "king"}
            assert granted["crystals"] == 30  # levels 5 and 10
            assert granted["coins"] == sum(50 + 10 * l for l in range(2, 11))
            again = await prog.apply_level_ups(s, u)
            assert again[0] == [] and again[1] == []


async def test_match_progress_quests_mastery_and_claims(db):
    async with db.sessions() as s:
        async with s.begin():
            u = await s.get(User, 1)
            for _ in range(4):
                summary = await prog.on_match_finished(
                    s, u, match_id="m", mode="ranked", hero="volt", outcome="win",
                    stats={"destroyed": 60, "specials": 3, "abilities": 1}, counts=True, now=NOW)
            assert summary["mastery"]["hero"] == "volt" and summary["mastery"]["level"] == 2
            assert u.matches_played == 4 and u.pvp_wins == 4 and u.pieces_destroyed == 240
            flagged = await prog.on_match_finished(s, u, match_id="m", mode="ranked", hero="volt", outcome="win",
                                                   stats={"destroyed": 60}, counts=False, now=NOW)
            assert flagged["mastery"] is None and u.matches_played == 4
            view = await prog.progress_view(s, u, now=NOW)
            done = [q for q in view["quests"] if q["progress"] >= q["target"]]
            assert done, view["quests"]
            q = done[0]
            r = await prog.claim_quest(s, u, q["period"], q["id"], now=NOW)
            assert r["granted"]
            with pytest.raises(LedgerError):
                await prog.claim_quest(s, u, q["period"], q["id"], now=NOW)
            with pytest.raises(LedgerError):
                await prog.claim_quest(s, u, "d:2001-01-01", q["id"], now=NOW)
            res = await prog.claim_achievement(s, u, "first_win")
            assert res["granted"]["crystals"] == 10 and res["granted"]["title"] == "Перша перемога"
            with pytest.raises(LedgerError):
                await prog.claim_achievement(s, u, "first_win")
            with pytest.raises(LedgerError):
                await prog.claim_achievement(s, u, "wins_100")
        n = await s.scalar(select(func.count()).select_from(LedgerEntry))
        assert n > 0


async def test_training_and_friendly_do_not_count_as_pvp_wins(db):
    async with db.sessions() as s:
        async with s.begin():
            u = await s.get(User, 1)
            for mode in ("training", "friendly"):
                await prog.on_match_finished(s, u, match_id="m", mode=mode, hero="volt", outcome="win",
                                             stats={}, counts=True, now=NOW)
            assert u.pvp_wins == 0 and u.matches_played == 2
            row = (await prog.owned_heroes(s, 1))["volt"]
            assert row.mastery_xp == 15 + 10


async def test_mastery_rewards_give_hero_titles(db):
    async with db.sessions() as s:
        async with s.begin():
            u = await s.get(User, 1)
            row = (await prog.owned_heroes(s, 1))["frost"]
            row.mastery_xp = 3190
            summary = await prog.on_match_finished(s, u, match_id="m", mode="ranked", hero="frost",
                                                   outcome="win", stats={}, counts=True, now=NOW)
            assert summary["mastery"]["level"] == 10
            assert summary["mastery_rewards"]["crystals"] == 25
            view = await prog.progress_view(s, u, now=NOW)
            names = {i["name"] for i in view["inventory"]}
            assert "Майстер · Мороз" in names and "Ветеран · Мороз" in names


# ------------------------------------------------------------- HTTP + match
@pytest.fixture
def client(tmp_path):
    s = Settings(env="test", bot_token=BOT, database_url=_db_url(tmp_path), session_secret="t" * 40,
                 dev_auth=True, bot_think_ms=0)
    with TestClient(create_app(s)) as c:
        yield c


def test_progress_api_titles_and_unlock(client):
    tok = login(client, 6001)
    p = client.get("/api/progress", headers=H(tok)).json()
    assert {h["id"] for h in p["heroes"] if h["owned"]} == {"inferno", "frost", "volt"}
    assert [i["id"] for i in p["inventory"]] == ["newcomer"]
    assert client.post("/api/me/prefs", json={"selected_title": "master:frost"}, headers=H(tok)).status_code == 400
    assert client.post("/api/me/prefs", json={"selected_title": "newcomer"}, headers=H(tok)).status_code == 200
    assert client.get("/api/me", headers=H(tok)).json()["title_name"] == "Новачок арени"
    # 10 starting crystals are not enough for King (200)
    r = client.post("/api/heroes/king/unlock", headers=H(tok))
    assert r.status_code == 400 and r.json()["detail"] == "insufficient_funds"
    assert client.post("/api/heroes/nope/unlock", headers=H(tok)).status_code == 400
    q = p["quests"][0]
    r = client.post("/api/quests/claim", json={"period": q["period"], "quest_id": q["id"]}, headers=H(tok))
    assert r.status_code == 400 and r.json()["detail"] == "quest_not_done"


def test_training_match_reports_progress(client):
    tok = login(client, 6002)
    with client.websocket_connect("/ws") as ws:
        auth(ws, tok)
        ws.send_json({"t": "training.start", "hero": "inferno"})
        mid = recv_until(ws, lambda m: m["t"] == "match.state")["match_id"]
        from engine.board import Board
        from engine import DEFAULT_RULES
        st = recv_until(ws, lambda m: m["t"] == "match.state" or True)
        ws.send_json({"t": "match.resync", "match_id": mid})
        st = recv_until(ws, lambda m: m["t"] == "match.state")
        seq = 0
        last = st
        while not last["state"]["finished"]:
            if last["state"]["turn_player"] == last["you"]:
                b = Board.from_snapshot(DEFAULT_RULES, last["state"]["board"])
                a, c = b.valid_moves()[0]
                seq += 1
                ws.send_json({"t": "match.swap", "match_id": mid, "a": list(a), "b": list(c), "seq": seq})
            last = recv_until(ws, lambda m: m["t"] == "match.event")
        prog_summary = last["rewards"]["progress"]
        assert prog_summary["mastery"]["hero"] == "inferno" and prog_summary["mastery"]["gain"] > 0
    p = client.get("/api/progress", headers=H(tok)).json()
    assert p["stats"]["matches_played"] == 1 and p["stats"]["pieces_destroyed"] > 0
    inferno = next(h for h in p["heroes"] if h["id"] == "inferno")
    assert inferno["mastery"]["total"] > 0


async def test_trophy_road_claims(db):
    async with db.sessions() as s:
        async with s.begin():
            u = await s.get(User, 1)
            u.trophies, u.best_trophies = 120, 300  # fell back after reaching 300
            v = await prog.trophy_road_view(s, u)
            assert v["best"] == 300 and v["claimable"] == 6
            with pytest.raises(LedgerError):
                await prog.claim_road(s, u, 400)  # not reached
            with pytest.raises(LedgerError):
                await prog.claim_road(s, u, 33)  # not a milestone
            r = await prog.claim_road(s, u, 100)
            assert r["granted"] == {"coins": 200, "title": "Бронзовий боєць"}
            with pytest.raises(LedgerError):
                await prog.claim_road(s, u, 100)
            assert (await prog.claim_road(s, u, 250))["granted"] == {"hero": "forest"}
            assert "forest" in await prog.owned_heroes(s, u.id)
            assert await prog.road_claimable(s, u) == 4
            assert u.coins == 200


async def test_trophy_road_owned_hero_becomes_crystals(db):
    async with db.sessions() as s:
        async with s.begin():
            u = await s.get(User, 1)
            s.add(HeroOwnership(user_id=1, hero_id="forest", source="crystals"))
            u.best_trophies = 260
            c0 = u.crystals
            assert (await prog.claim_road(s, u, 250))["granted"] == {"crystals": 120}
            assert u.crystals == c0 + 120


def test_trophy_road_api(client):
    tok = login(client, 6101)
    v = client.get("/api/trophy-road", headers=H(tok)).json()
    assert v["claimable"] == 0 and v["items"][0] == {"trophies": 20, "reward": {"coins": 100}, "reached": False, "claimed": False}
    assert client.get("/api/me", headers=H(tok)).json()["trophy_road_claimable"] == 0
    r = client.post("/api/trophy-road/20/claim", headers=H(tok))
    assert r.status_code == 400 and r.json()["detail"] == "milestone_not_reached"


def test_weekly_chest_fills_with_claimed_quests_and_pays_once():
    import asyncio
    from datetime import datetime, timezone
    from app import progression as prog
    from app.db import Database, QuestProgress, User
    from app.ledger import LedgerError

    async def run():
        db = Database("sqlite+aiosqlite:///:memory:")
        await db.create_all()
        now = datetime(2026, 12, 16, 12, tzinfo=timezone.utc)  # a Wednesday
        async with db.sessions() as s:
            async with s.begin():
                u = User(telegram_id=5, coins=0, crystals=0, xp=0, trophies=0)
                s.add(u)
                await s.flush()
                assert (await prog.chest_view(s, u, now))["progress"] == 0
                with pytest.raises(LedgerError):
                    await prog.claim_chest(s, u, now)
                # 11 claimed quests this week, one last week, one unclaimed: only 11 count
                for i in range(11):
                    s.add(QuestProgress(user_id=u.id, period=f"d:2026-12-{14 + i % 7}", quest_id=f"q{i}", progress=1, claimed=True))
                s.add(QuestProgress(user_id=u.id, period="d:2026-12-13", quest_id="old", progress=1, claimed=True))
                s.add(QuestProgress(user_id=u.id, period="d:2026-12-16", quest_id="open", progress=1, claimed=False))
                await s.flush()
                assert (await prog.chest_view(s, u, now))["progress"] == 11
                with pytest.raises(LedgerError):
                    await prog.claim_chest(s, u, now)
                s.add(QuestProgress(user_id=u.id, period="w:2026-W51", quest_id="w_win10", progress=10, claimed=True))
                await s.flush()
                out = await prog.claim_chest(s, u, now)
                assert out["granted"]["coins"] == 400 and out["granted"]["crystals"] == 30 and u.coins >= 400
                v = await prog.chest_view(s, u, now)
                assert v["claimed"] and v["progress"] == 12
                with pytest.raises(LedgerError):
                    await prog.claim_chest(s, u, now)
        await db.dispose()
    asyncio.run(run())
