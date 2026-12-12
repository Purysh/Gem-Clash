"""Live match orchestration: authoritative engine, timers, bot seat, persistence, rewards."""
from __future__ import annotations

import asyncio
import logging
import secrets
import time
import uuid
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable, Optional

from sqlalchemy import select, update

from engine import DEFAULT_RULES, Command, CommandError, Match
from engine.bot import DIFFICULTIES, choose_command
from engine.heroes import HEROES
from engine.match import ENGINE_VERSION
from engine.rng import Rng

from .db import Database, HeroOwnership, MatchRecord, User, utcnow
from .economy import NEWBIE_TROPHY_FLOOR, REWARDS
from .ledger import apply_delta

log = logging.getLogger("match_arena.matches")

Sender = Callable[[dict], Awaitable[None]]

DIFF_NAMES = {"easy": "Легкий", "normal": "Звичайний", "hard": "Складний"}

# Animation allowance added to the turn deadline after every resolved action, so
# slow phones are not punished for watching cascades.
ANIM_SECONDS_PER_STEP = 0.35
ANIM_MAX_SECONDS = 4.0


@dataclass
class LiveMatch:
    id: str
    mode: str
    match: Match
    seats: list  # user_id or None (bot)
    names: list
    bot_difficulty: Optional[str]
    bot_rng: Rng
    deadline: float = 0.0  # time.time() based, sent to clients as epoch ms
    turn_seen: int = 0
    last_seq: dict = field(default_factory=dict)  # seat -> last client seq applied
    bot_ready_at: float = 0.0
    finished_at: float = 0.0
    rewards: dict = field(default_factory=dict)
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)

    def seat_of(self, user_id: int) -> Optional[int]:
        for i, u in enumerate(self.seats):
            if u == user_id:
                return i
        return None


class MatchService:
    def __init__(self, db: Database, bot_think_ms: int = 900, clock: Callable[[], float] = time.time) -> None:
        self.db = db
        self.bot_think = bot_think_ms / 1000
        self.clock = clock
        self.live: dict[str, LiveMatch] = {}
        self.by_user: dict[int, str] = {}
        self.listeners: dict[int, set] = {}  # user_id -> set of send callables
        self._task: Optional[asyncio.Task] = None

    # ------------------------------------------------------------ lifecycle
    async def start(self) -> None:
        # matches that were live when the process died cannot be resumed honestly
        async with self.db.sessions() as s:
            await s.execute(update(MatchRecord).where(MatchRecord.status == "active")
                            .values(status="aborted", end_reason="server_restart", finished_at=utcnow()))
            await s.commit()
        self._task = asyncio.create_task(self._loop())

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass

    async def _loop(self) -> None:
        while True:
            try:
                await self.tick()
            except Exception:  # pragma: no cover - keep the loop alive
                log.exception("tick failed")
            await asyncio.sleep(0.2)

    async def tick(self) -> None:
        now = self.clock()
        for lm in list(self.live.values()):
            if lm.match.finished:
                if now - lm.finished_at > 120:
                    self.live.pop(lm.id, None)
                continue
            seat = lm.match.turn_player
            if lm.seats[seat] is None and now >= lm.bot_ready_at:
                await self._bot_act(lm)
            elif now >= lm.deadline:
                await self._apply(lm, Command("timeout", seat))

    # ---------------------------------------------------------- listeners
    def subscribe(self, user_id: int, send: Sender) -> None:
        self.listeners.setdefault(user_id, set()).add(send)

    def unsubscribe(self, user_id: int, send: Sender) -> None:
        self.listeners.get(user_id, set()).discard(send)

    async def _emit(self, lm: LiveMatch, msg_for_seat: Callable[[int], dict]) -> None:
        for seat, uid in enumerate(lm.seats):
            if uid is None:
                continue
            for send in list(self.listeners.get(uid, ())):
                try:
                    await send(msg_for_seat(seat))
                except Exception:
                    self.listeners.get(uid, set()).discard(send)

    # -------------------------------------------------------------- views
    def view(self, lm: LiveMatch, seat: int) -> dict:
        st = lm.match.public_state()
        return {
            "match_id": lm.id,
            "mode": lm.mode,
            "you": seat,
            "players": [
                {**p, "name": lm.names[i], "is_bot": lm.seats[i] is None,
                 "hero_color": HEROES[p["hero"]].color}
                for i, p in enumerate(st.pop("players"))
            ],
            "state": st,
            "deadline_ms": int(lm.deadline * 1000),
            "server_time_ms": int(self.clock() * 1000),
            "last_seq": lm.last_seq.get(seat, 0),
            "rewards": lm.rewards.get(seat),
        }

    def active_match_for(self, user_id: int) -> Optional[LiveMatch]:
        mid = self.by_user.get(user_id)
        lm = self.live.get(mid) if mid else None
        if lm and not lm.match.finished:
            return lm
        return None

    # ------------------------------------------------------------ creation
    async def start_training(self, user: User, hero: str, difficulty: str) -> LiveMatch:
        existing = self.active_match_for(user.id)
        if existing:
            return existing
        if difficulty not in DIFFICULTIES:
            raise CommandError("bad_difficulty")
        async with self.db.sessions() as s:
            owned = await s.scalar(select(HeroOwnership).where(
                HeroOwnership.user_id == user.id, HeroOwnership.hero_id == hero))
        if hero not in HEROES or owned is None:
            raise CommandError("hero_not_owned")
        seed = secrets.randbits(63)
        bot_rng = Rng(secrets.randbits(63))
        bot_hero = sorted(HEROES)[bot_rng.randint(len(HEROES))]
        rules = DEFAULT_RULES
        m = Match(rules, seed, [hero, bot_hero])
        lm = LiveMatch(
            id=str(uuid.uuid4()), mode="training", match=m, seats=[user.id, None],
            names=[user.first_name or "Гравець", f"Бот · {DIFF_NAMES[difficulty]}"], bot_difficulty=difficulty,
            bot_rng=bot_rng,
        )
        self._new_turn(lm, delay=1.5)
        async with self.db.sessions() as s:
            s.add(MatchRecord(
                id=lm.id, mode=lm.mode, engine_version=ENGINE_VERSION, rules_version=rules.version,
                rules_digest=rules.digest(), rules=rules.to_dict(), seed=str(seed), heroes=m.heroes,
                player_user_ids=lm.seats, bot_difficulty=difficulty, commands=[], scores=[0, 0],
            ))
            await s.commit()
        self.live[lm.id] = lm
        self.by_user[user.id] = lm.id
        return lm

    def _new_turn(self, lm: LiveMatch, delay: float = 0.0) -> None:
        now = self.clock()
        lm.turn_seen = lm.match.turn_number
        lm.deadline = now + delay + lm.match.rules.turn_seconds
        lm.bot_ready_at = now + delay + self.bot_think

    # ------------------------------------------------------------- commands
    async def client_command(self, user_id: int, msg: dict) -> dict:
        """Handle a player command. Returns an ack dict. Idempotent on `seq`."""
        lm = self.live.get(str(msg.get("match_id", "")))
        if lm is None:
            raise CommandError("no_such_match")
        seat = lm.seat_of(user_id)
        if seat is None:
            raise CommandError("not_a_player")
        seq = msg.get("seq")
        if not isinstance(seq, int) or seq < 1:
            raise CommandError("bad_seq")
        async with lm.lock:
            if seq <= lm.last_seq.get(seat, 0):
                return {"t": "ack", "seq": seq, "duplicate": True}
            t = msg.get("t")
            if t == "match.swap":
                a, b = msg.get("a"), msg.get("b")
                if not (isinstance(a, list) and isinstance(b, list) and len(a) == 2 and len(b) == 2
                        and all(isinstance(v, int) for v in a + b)):
                    raise CommandError("bad_cells")
                cmd = Command("swap", seat, tuple(a), tuple(b))
            elif t == "match.ability":
                cmd = Command("ability", seat)
            elif t == "match.forfeit":
                cmd = Command("forfeit", seat)
            else:
                raise CommandError("bad_command")
            await self._apply_locked(lm, cmd)
            lm.last_seq[seat] = seq
        return {"t": "ack", "seq": seq}

    async def _bot_act(self, lm: LiveMatch) -> None:
        async with lm.lock:
            if lm.match.finished or lm.seats[lm.match.turn_player] is not None:
                return
            cmd = choose_command(lm.match, lm.match.turn_player, lm.bot_difficulty or "normal", lm.bot_rng)
            await self._apply_locked(lm, cmd)

    async def _apply(self, lm: LiveMatch, cmd: Command) -> None:
        async with lm.lock:
            if lm.match.finished or cmd.player != lm.match.turn_player:
                return
            await self._apply_locked(lm, cmd)

    async def _apply_locked(self, lm: LiveMatch, cmd: Command) -> None:
        event = lm.match.apply(cmd)  # raises CommandError with no side effects
        anim = min(ANIM_MAX_SECONDS, ANIM_SECONDS_PER_STEP * len(event.get("steps", [])))
        if lm.match.turn_number != lm.turn_seen:
            self._new_turn(lm, delay=anim + 0.6)
        else:
            lm.deadline += anim
            lm.bot_ready_at = self.clock() + anim + self.bot_think
        async with self.db.sessions() as s:
            await s.execute(update(MatchRecord).where(MatchRecord.id == lm.id).values(
                commands=[c.to_json() for c in lm.match.commands],
                scores=[p.score for p in lm.match.players]))
            await s.commit()
        if lm.match.finished:
            await self._finish(lm)
        await self._emit(lm, lambda seat: {"t": "match.event", "event": event, **self.view(lm, seat)})

    async def _finish(self, lm: LiveMatch) -> None:
        m = lm.match
        lm.finished_at = self.clock()
        async with self.db.sessions() as s:
            async with s.begin():
                rec = await s.get(MatchRecord, lm.id)
                rec.status = "finished"
                rec.winner_seat = m.winner
                rec.end_reason = m.end_reason
                rec.final_hash = m.state_hash()
                rec.finished_at = utcnow()
                for seat, uid in enumerate(lm.seats):
                    if uid is None:
                        continue
                    outcome = "draw" if m.winner is None else ("win" if m.winner == seat else "loss")
                    if lm.mode == "training" and m.end_reason == "forfeit" and m.winner != seat:
                        outcome = "loss"
                    table = REWARDS[f"{lm.mode}_{outcome}"]
                    user = await s.get(User, uid, with_for_update=True)
                    granted = {}
                    for cur, amount in table.items():
                        if cur == "trophies" and amount < 0 and user.trophies < NEWBIE_TROPHY_FLOOR:
                            amount = 0  # newcomer protection
                        if amount == 0:
                            continue
                        e = await apply_delta(s, user, cur, amount, f"match_{outcome}", lm.id,
                                              f"match:{lm.id}:{seat}:{cur}", floor=0)
                        if e is not None:
                            granted[cur] = e.delta
                    lm.rewards[seat] = {"outcome": outcome, "granted": granted}
        for uid in lm.seats:
            if uid is not None and self.by_user.get(uid) == lm.id:
                self.by_user.pop(uid, None)

    # --------------------------------------------------------------- queries
    def snapshot_for(self, user_id: int, match_id: str) -> dict:
        lm = self.live.get(match_id)
        if lm is None:
            raise CommandError("no_such_match")
        seat = lm.seat_of(user_id)
        if seat is None:
            raise CommandError("not_a_player")
        return {"t": "match.state", **self.view(lm, seat)}


def describe(lm: LiveMatch) -> dict[str, Any]:
    return {"id": lm.id, "mode": lm.mode, "finished": lm.match.finished}
