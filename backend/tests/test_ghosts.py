"""AI stand-ins in the PvP queue: they appear after a wait, look like players and play like people."""
import pytest

from app import ghosts
from app.db import Database, HeroOwnership, User
from app.matches import MatchService
from engine import DEFAULT_RULES, Match
from engine.bot import choose_human
from engine.rng import Rng


@pytest.fixture
async def svc(tmp_path):
    db = Database(f"sqlite+aiosqlite:///{tmp_path}/g.db")
    await db.create_all()
    clock = [1000.0]
    service = MatchService(db, bot_think_ms=0, clock=lambda: clock[0])
    async with db.sessions() as s:
        async with s.begin():
            s.add(User(id=1, telegram_id=1, first_name="U1", coins=0, crystals=0, xp=0, trophies=300,
                       language="uk", country="UA"))
            s.add(HeroOwnership(user_id=1, hero_id="inferno", source="starter"))
    yield service, db, clock
    await db.dispose()


async def test_stand_in_after_wait_and_plays_to_the_end(svc):
    service, db, clock = svc
    async with db.sessions() as s:
        u = await s.get(User, 1)
    await service.queue_join(u, "ranked", "inferno")
    await service.tick()
    assert service.active_match_for(1) is None  # not instantly
    clock[0] += 20
    await service.tick()
    lm = service.active_match_for(1)
    assert lm is not None and lm.ghost is not None
    me = lm.seat_of(1)
    view = service.view(lm, me)
    op = view["players"][1 - me]
    assert op["is_bot"] is False and op["online"] is True and len(op["country"]) == 2
    assert view["players"][me]["country"] == "UA"
    assert view["rematch"]["available"] is False
    seq = 0
    for _ in range(400):
        if lm.match.finished:
            break
        if lm.match.turn_player == me:
            a, b = lm.match.board.valid_moves()[0]
            seq += 1
            await service.client_command(1, {"t": "match.swap", "match_id": lm.id, "a": list(a), "b": list(b), "seq": seq})
        else:
            clock[0] += 30
            await service.tick()
    assert lm.match.finished
    r = lm.rewards[me]
    assert r["outcome"] in ("win", "loss", "draw") and r["granted"]
    async with db.sessions() as s:
        assert (await s.get(User, 1)).ranked_played == 1
    assert service.recent[1] == [r["outcome"]]


def test_human_bot_strength_and_pauses():
    rng = Rng(7)
    t = [ghosts.think_seconds(rng, True, False, 20) for _ in range(300)]
    assert 1.5 < sorted(t)[150] < 4.5 and max(t) <= 17.5 and min(t) >= 1.6
    assert ghosts.skill_for(0, []) < 0.4 and ghosts.skill_for(3000, ["win"] * 3) > 0.6
    assert ghosts.skill_for(500, ["loss"] * 3) < ghosts.skill_for(500, ["win"] * 3)
    g = ghosts.make("pt", 1000, 200, ["volt", "frost"], [])
    assert g.country in ("BR", "PT", "AO") and g.name and g.hero in ("volt", "frost")
    # a weak stand-in loses more points per move than a strong one on the same boards
    def total(skill):
        score = 0
        for seed in range(12):
            m = Match(DEFAULT_RULES, seed, ["volt", "frost"])
            r = Rng(seed)
            while not m.finished and m.turn_number < 8:
                m.apply(choose_human(m, m.turn_player, skill if m.turn_player == 0 else 0.5, r))
            score += m.players[0].score
        return score
    assert total(0.9) > total(0.1)
