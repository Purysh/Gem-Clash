"""Live match orchestration: authoritative engine, timers, bot seat, PvP queue,
friendly duels, rematches, presence, crash recovery, persistence, rewards.
"""
from __future__ import annotations

import dataclasses
import asyncio
import logging
import secrets
import time
import uuid
from dataclasses import dataclass, field
from datetime import timedelta
from typing import Awaitable, Callable, Optional

from sqlalchemy import and_, func, or_, select, update

from engine import DEFAULT_RULES, Command, CommandError, Match
from engine.bot import choose_human, DIFFICULTIES, choose_command
from engine.heroes import HEROES
from engine.match import ENGINE_VERSION
from engine.rng import Rng
from engine.rules import Rules

from .db import Database, HeroOwnership, MatchRecord, User, utcnow
from .economy import (DAILY_WIN_BONUS_COUNT, DAILY_WIN_LAST_CRYSTALS, EARLY_FORFEIT_TURNS, NEWBIE_TROPHY_FLOOR,
                      RANKED_PAIR_LIMIT_24H, REWARDS, streak_bonus_percent)
from .kv import KV, MemoryKV
from .avatars import avatar_url
from .journey import BOSS_BY_ID, BOSS_BY_NAME, beaten, is_open
from . import ghosts, invites
from .ledger import apply_delta
from .matchmaking import Matchmaker, Ticket
from .progression import on_match_finished
from .rating import elo_delta

log = logging.getLogger("gem_clash.matches")

Sender = Callable[[dict], Awaitable[None]]

DIFF_NAMES = {"easy": "Легкий", "normal": "Звичайний", "hard": "Складний"}
def rounds_for_trophies(trophies: int) -> int:
    """Duels with real players: 3 short rounds for the very first games (below 100 trophies), then 5.
    Bosses and training always use the default 3."""
    return 3 if trophies < 100 else 5



# Animation allowance added to the turn deadline after every resolved action, so
# slow phones are not punished for watching cascades.
ANIM_SECONDS_PER_STEP = 0.35
ANIM_MAX_SECONDS = 4.0
REMATCH_WINDOW = 30.0
INVITE_TTL = 600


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
    flags: list = field(default_factory=list)
    rematch: set = field(default_factory=set)  # seats that asked for a rematch
    rematch_match_id: Optional[str] = None
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    avatars: list = field(default_factory=lambda: [None, None])  # url or None (hero portrait)
    custom_avatar: list = field(default_factory=lambda: [False, False])  # uploaded: can be reported
    countries: list = field(default_factory=lambda: ["", ""])
    trophies: list = field(default_factory=lambda: [0, 0])
    ghost: Optional[dict] = None  # an AI stand-in from the PvP queue: {skill, country, mmr, trophies}

    def seat_of(self, user_id: int) -> Optional[int]:
        for i, u in enumerate(self.seats):
            if u == user_id:
                return i
        return None


class MatchService:
    def __init__(self, db: Database, bot_think_ms: int = 900, clock: Callable[[], float] = time.time,
                 kv: KV | None = None) -> None:
        self.db = db
        self.bot_think = bot_think_ms / 1000
        self.ghost_pace = 1.0 if bot_think_ms else 0.0  # tests run stand-ins without pauses
        self.recent: dict[int, list[str]] = {}  # user_id -> last PvP outcomes (stand-in strength)
        self.clock = clock
        self.kv = kv or MemoryKV()
        self.live: dict[str, LiveMatch] = {}
        self.by_user: dict[int, str] = {}
        self.listeners: dict[int, set] = {}  # user_id -> set of send callables
        self.rtt: dict[int, int] = {}
        self.mm = Matchmaker()
        self.last_opponent: dict[int, int] = {}
        self._task: Optional[asyncio.Task] = None

    # ------------------------------------------------------------ lifecycle
    async def start(self, run_loop: bool = True) -> None:
        await self.recover()
        if run_loop:
            self._task = asyncio.create_task(self._loop())

    async def recover(self) -> None:
        """Rebuild live matches from the database after a restart (deterministic replay)."""
        async with self.db.sessions() as s:
            recs = (await s.scalars(select(MatchRecord).where(MatchRecord.status == "active"))).all()
        for rec in recs:
            try:
                rules = Rules(**rec.rules)
                m = Match(rules, int(rec.seed), list(rec.heroes))
                for c in rec.commands:
                    m.apply(Command.from_json(c))
                bot_rng = Rng((int(rec.bot_seed or 0) + len(rec.commands)) & ((1 << 63) - 1))
                lm = LiveMatch(id=rec.id, mode=rec.mode, match=m, seats=list(rec.player_user_ids),
                               names=list(rec.names or ["Гравець 1", "Гравець 2"]),
                               bot_difficulty=rec.bot_difficulty, bot_rng=bot_rng,
                               last_seq={int(k): v for k, v in (rec.client_seqs or {}).items()})
                if (rec.bot_difficulty or "").startswith("g") and rec.mode in ("ranked", "quick"):
                    lm.ghost = {"skill": int(rec.bot_difficulty[1:3]) / 100, "country": rec.bot_difficulty[3:5],
                                "mmr": 1000, "trophies": 0}
                await self._load_avatars(lm)
                self.live[lm.id] = lm
                if m.finished:  # crashed between the last command and _finish
                    await self._finish(lm)
                    continue
                self._new_turn(lm, delay=3.0)  # full turn time after a restart
                for uid in lm.seats:
                    if uid is not None:
                        self.by_user[uid] = lm.id
                log.info("recovered match %s at command %d", rec.id, len(rec.commands))
            except Exception:
                log.exception("cannot recover match %s", rec.id)
                self.live.pop(rec.id, None)
                async with self.db.sessions() as s:
                    await s.execute(update(MatchRecord).where(MatchRecord.id == rec.id).values(
                        status="aborted", end_reason="recovery_failed", finished_at=utcnow()))
                    await s.commit()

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
        for a, b in self.mm.find_pairs(now):
            try:
                await self._start_pvp([a, b], a.mode)
            except Exception:  # pragma: no cover
                log.exception("could not start matched game")
        for t in list(self.mm.queue.values()):
            if t.wait(now) >= t.meta.get("ghost_after", 1e9):
                self.mm.leave(t.user_id)
                try:
                    await self._start_ghost(t)
                except Exception:  # pragma: no cover
                    log.exception("could not start a stand-in game")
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
        first = not self.listeners.get(user_id)
        self.listeners.setdefault(user_id, set()).add(send)
        if first:
            asyncio.get_running_loop().create_task(self._presence(user_id, True))

    def unsubscribe(self, user_id: int, send: Sender) -> None:
        conns = self.listeners.get(user_id, set())
        conns.discard(send)
        if not conns:
            self.mm.leave(user_id)  # leaving the app leaves the queue
            asyncio.get_running_loop().create_task(self._presence(user_id, False))

    def online(self, user_id: Optional[int]) -> bool:
        return user_id is None or bool(self.listeners.get(user_id))

    async def _presence(self, user_id: int, online: bool) -> None:
        lm = self.active_match_for(user_id)
        if lm is None:
            return
        seat = lm.seat_of(user_id)
        for uid in lm.seats:
            if uid is not None and uid != user_id:
                await self._send_user(uid, {"t": "match.presence", "match_id": lm.id, "seat": seat,
                                            "online": online})

    async def _send_user(self, user_id: int, msg: dict) -> None:
        for send in list(self.listeners.get(user_id, ())):
            try:
                await send(msg)
            except Exception:
                self.listeners.get(user_id, set()).discard(send)

    async def _emit(self, lm: LiveMatch, msg_for_seat: Callable[[int], dict]) -> None:
        for seat, uid in enumerate(lm.seats):
            if uid is not None:
                await self._send_user(uid, msg_for_seat(seat))

    async def _load_avatars(self, lm: LiveMatch) -> None:
        """Avatars are fixed for the match (a later change shows from the next one)."""
        async with self.db.sessions() as s:
            for i, uid in enumerate(lm.seats):
                u = await s.get(User, uid) if uid is not None else None
                if u is None and lm.ghost is not None:
                    lm.countries[i], lm.trophies[i] = lm.ghost["country"], lm.ghost["trophies"]
                if u is not None:
                    lm.countries[i], lm.trophies[i] = u.country or "", u.trophies
                    lm.avatars[i] = avatar_url(u)
                    lm.custom_avatar[i] = u.avatar_kind == "upload" and lm.avatars[i] is not None

    # -------------------------------------------------------------- views
    def view(self, lm: LiveMatch, seat: int) -> dict:
        st = lm.match.public_state()
        return {
            "match_id": lm.id,
            "mode": lm.mode,
            "you": seat,
            "players": [
                {**p, "name": lm.names[i], "is_bot": lm.seats[i] is None and lm.ghost is None,
                 "country": lm.countries[i], "trophies": lm.trophies[i],
                 "user_id": lm.seats[i] if lm.seats[i] is not None and i != seat else None,
                 "avatar": lm.avatars[i], "avatar_custom": lm.custom_avatar[i],
                 "hero_color": HEROES[p["hero"]].color,
                 "online": self.online(lm.seats[i]) or (lm.seats[i] is None and lm.ghost is not None)}
                for i, p in enumerate(st.pop("players"))
            ],
            "state": st,
            "deadline_ms": int(lm.deadline * 1000),
            "server_time_ms": int(self.clock() * 1000),
            "last_seq": lm.last_seq.get(seat, 0),
            "rewards": lm.rewards.get(seat),
            "rematch": {
                "requested": sorted(lm.rematch), "match_id": lm.rematch_match_id,
                "available": bool(lm.match.finished and lm.mode != "training" and lm.ghost is None
                                  and lm.rematch_match_id is None
                                  and self.clock() - lm.finished_at <= REMATCH_WINDOW),
            },
        }

    def active_match_for(self, user_id: int) -> Optional[LiveMatch]:
        mid = self.by_user.get(user_id)
        lm = self.live.get(mid) if mid else None
        if lm and not lm.match.finished:
            return lm
        return None

    # ------------------------------------------------------------ creation
    async def _check_hero(self, user_id: int, hero: str) -> None:
        if hero not in HEROES:
            raise CommandError("hero_not_owned")
        async with self.db.sessions() as s:
            owned = await s.scalar(select(HeroOwnership).where(
                HeroOwnership.user_id == user_id, HeroOwnership.hero_id == hero))
        if owned is None:
            raise CommandError("hero_not_owned")

    def _ensure_free(self, user_id: int) -> None:
        if self.active_match_for(user_id):
            raise CommandError("already_in_match")

    async def _create(self, mode: str, seats: list, names: list, heroes: list,
                      bot_difficulty: Optional[str] = None, ghost: Optional[dict] = None) -> LiveMatch:
        seed = secrets.randbits(63)
        bot_seed = secrets.randbits(63)
        rules = DEFAULT_RULES
        if mode in ("ranked", "quick", "friendly"):
            # the match grows with the ladder: short duels for newcomers, longer ones higher up
            async with self.db.sessions() as s:
                trophies = [(await s.get(User, uid)).trophies for uid in seats if uid is not None]
            rules = dataclasses.replace(DEFAULT_RULES, rounds=rounds_for_trophies(min(trophies or [0])))
        m = Match(rules, seed, heroes)
        lm = LiveMatch(id=str(uuid.uuid4()), mode=mode, match=m, seats=seats, names=names,
                       bot_difficulty=bot_difficulty, bot_rng=Rng(bot_seed), ghost=ghost)
        self._new_turn(lm, delay=2.0)
        async with self.db.sessions() as s:
            s.add(MatchRecord(
                id=lm.id, mode=mode, engine_version=ENGINE_VERSION, rules_version=rules.version,
                rules_digest=rules.digest(), rules=rules.to_dict(), seed=str(seed), heroes=m.heroes,
                player_user_ids=seats, p0_user_id=seats[0], p1_user_id=seats[1], names=names,
                bot_difficulty=bot_difficulty, bot_seed=str(bot_seed), commands=[], scores=[0, 0],
                client_seqs={},
            ))
            await s.commit()
        await self._load_avatars(lm)
        self.live[lm.id] = lm
        for uid in seats:
            if uid is not None:
                self.by_user[uid] = lm.id
                self.mm.leave(uid)
        return lm

    async def start_training(self, user: User, hero: str, difficulty: str, boss: str | None = None) -> LiveMatch:
        existing = self.active_match_for(user.id)
        if existing:
            return existing
        if difficulty not in DIFFICULTIES:
            raise CommandError("bad_difficulty")
        if boss is not None and boss not in BOSS_BY_ID:
            raise CommandError("bad_boss")
        await self._check_hero(user.id, hero)
        if boss is not None:
            # a journey boss: opens after the previous one is beaten, and brings its own strike and difficulty
            async with self.db.sessions() as s:
                if not is_open(boss, await beaten(s, user.id)):
                    raise CommandError("boss_locked")
            b = BOSS_BY_ID[boss]
            bot_name, bot_hero, difficulty = b["name"], b["hero"], b["difficulty"]
        else:
            bot_name = f"Бот · {DIFF_NAMES[difficulty]}"
            bot_hero = sorted(HEROES)[secrets.randbelow(len(HEROES))]
        return await self._create("training", [user.id, None],
                                  [user.first_name or "Гравець", bot_name],
                                  [hero, bot_hero], bot_difficulty=difficulty)

    async def _start_pvp(self, tickets: list[Ticket], mode: str) -> LiveMatch:
        # seat order is random so nobody can choose to be first
        if secrets.randbelow(2):
            tickets = [tickets[1], tickets[0]]
        lm = await self._create(mode, [t.user_id for t in tickets], [t.name for t in tickets],
                                [t.hero for t in tickets])
        a, b = lm.seats
        self.last_opponent[a], self.last_opponent[b] = b, a
        await self._emit(lm, lambda seat: {"t": "match.state", **self.view(lm, seat)})
        return lm

    async def _start_ghost(self, t: Ticket) -> LiveMatch:
        """Nobody fits in time: an AI stand-in that plays like a person takes the other seat."""
        async with self.db.sessions() as s:
            u = await s.get(User, t.user_id)
        g = ghosts.make(u.language if u else "", u.mmr if u else 1000, u.trophies if u else 0,
                        sorted(HEROES), self.recent.get(t.user_id, []))
        seats, names, heroes = [t.user_id, None], [t.name, g.name], [t.hero, g.hero]
        if secrets.randbelow(2):
            seats, names, heroes = seats[::-1], names[::-1], heroes[::-1]
        info = {"skill": g.skill, "country": g.country, "mmr": g.mmr, "trophies": g.trophies}
        lm = await self._create(t.mode, seats, names, heroes,
                                bot_difficulty=f"g{min(99, int(g.skill * 100)):02d}{g.country}", ghost=info)
        await self._emit(lm, lambda seat: {"t": "match.state", **self.view(lm, seat)})
        return lm

    def _think(self, lm: LiveMatch, first_in_turn: bool) -> float:
        if lm.ghost is None:
            return self.bot_think
        seat = lm.match.turn_player
        p = lm.match.players[seat]
        can = not lm.match.ability_used and p.energy >= lm.match.rules.cost_for(p.hero)
        return self.ghost_pace * ghosts.think_seconds(lm.bot_rng, first_in_turn, can, lm.match.rules.turn_seconds)

    # ------------------------------------------------------------ queue
    async def queue_join(self, user: User, mode: str, hero: str) -> dict:
        self._ensure_free(user.id)
        if mode not in ("ranked", "quick"):
            raise CommandError("bad_mode")
        await self._check_hero(user.id, hero)
        self.mm.join(Ticket(user_id=user.id, mode=mode, mmr=user.mmr, hero=hero,
                            name=user.first_name or "Гравець", joined_at=self.clock(),
                            rtt_ms=self.rtt.get(user.id, 0), last_opponent=self.last_opponent.get(user.id),
                            meta={"ghost_after": ghosts.wait_seconds(len(self.mm.queue) + 1)}))
        return {"t": "queue.joined", "mode": mode}

    def queue_leave(self, user_id: int) -> dict:
        left = self.mm.leave(user_id) is not None
        return {"t": "queue.left", "was_queued": left}

    # ------------------------------------------------------------ friendly duel
    async def invite_create(self, user: User, hero: str) -> dict:
        self._ensure_free(user.id)
        await self._check_hero(user.id, hero)
        code = secrets.token_hex(5)
        await self.kv.set(f"invite:{code}", f"{user.id}|{hero}|{(user.first_name or 'Гравець')[:64]}", INVITE_TTL)
        return {"t": "invite.created", "code": code, "expires_in": INVITE_TTL}

    async def invite_accept(self, user: User, code: str, hero: str) -> LiveMatch:
        if not code or len(code) > 32 or not code.isalnum():
            raise CommandError("bad_invite")
        raw = await self.kv.get(f"invite:{code}")
        if raw is None:
            raise CommandError("invite_expired")
        host_id_s, host_hero, host_name = raw.split("|", 2)
        host_id = int(host_id_s)
        if host_id == user.id:
            raise CommandError("own_invite")
        self._ensure_free(user.id)
        if self.active_match_for(host_id):
            raise CommandError("host_busy")
        if not self.online(host_id):
            raise CommandError("host_offline")
        await self._check_hero(user.id, hero)
        if await self.kv.pop(f"invite:{code}") is None:  # single use, race-safe
            raise CommandError("invite_expired")
        host = Ticket(host_id, "friendly", 0, host_hero, host_name, self.clock())
        guest = Ticket(user.id, "friendly", 0, hero, user.first_name or "Гравець", self.clock())
        return await self._start_pvp([host, guest], "friendly")

    # ------------------------------------------------------------ rematch
    async def request_rematch(self, user_id: int, match_id: str) -> dict:
        lm = self.live.get(match_id)
        if lm is None:
            raise CommandError("no_such_match")
        seat = lm.seat_of(user_id)
        if seat is None:
            raise CommandError("not_a_player")
        if lm.mode == "training":
            raise CommandError("rematch_not_available")  # client simply starts a new training
        async with lm.lock:
            if not lm.match.finished or lm.rematch_match_id or self.clock() - lm.finished_at > REMATCH_WINDOW:
                raise CommandError("rematch_not_available")
            other = lm.seats[1 - seat]
            if not self.online(other):
                raise CommandError("opponent_offline")
            lm.rematch.add(seat)
            if len(lm.rematch) < 2:
                await self._emit(lm, lambda s: {"t": "match.rematch", **self.view(lm, s)})
                return {"t": "rematch.requested"}
            for uid in lm.seats:
                self._ensure_free(uid)
            # rematches are friendly: ranked rematches would allow trophy farming between friends
            tickets = [Ticket(uid, "friendly", 0, lm.match.heroes[i], lm.names[i], self.clock())
                       for i, uid in enumerate(lm.seats)]
            new = await self._start_pvp(tickets, "friendly")
            lm.rematch_match_id = new.id
        return {"t": "rematch.started", "match_id": new.id}

    def _new_turn(self, lm: LiveMatch, delay: float = 0.0) -> None:
        now = self.clock()
        lm.turn_seen = lm.match.turn_number
        lm.deadline = now + delay + lm.match.rules.turn_seconds
        lm.bot_ready_at = now + delay + self._think(lm, True)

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
        if not isinstance(seq, int) or isinstance(seq, bool) or seq < 1 or seq > 10**9:
            raise CommandError("bad_seq")
        async with lm.lock:
            if seq <= lm.last_seq.get(seat, 0):
                return {"t": "ack", "seq": seq, "duplicate": True}
            t = msg.get("t")
            if t == "match.swap":
                a, b = msg.get("a"), msg.get("b")
                if not (isinstance(a, list) and isinstance(b, list) and len(a) == 2 and len(b) == 2
                        and all(isinstance(v, int) and not isinstance(v, bool) for v in a + b)):
                    raise CommandError("bad_cells")
                cmd = Command("swap", seat, tuple(a), tuple(b))
            elif t == "match.tap":
                a = msg.get("a")
                if not (isinstance(a, list) and len(a) == 2 and all(isinstance(v, int) and not isinstance(v, bool) for v in a)):
                    raise CommandError("bad_cells")
                cmd = Command("tap", seat, tuple(a))
            elif t == "match.hammer":
                a = msg.get("a")
                if not (isinstance(a, list) and len(a) == 2 and all(isinstance(v, int) and not isinstance(v, bool) for v in a)):
                    raise CommandError("bad_cells")
                cmd = Command("hammer", seat, tuple(a))
            elif t == "match.shuffle":
                cmd = Command("shuffle", seat)
            elif t == "match.ability":
                cmd = Command("ability", seat)
            elif t == "match.forfeit":
                cmd = Command("forfeit", seat)
            else:
                raise CommandError("bad_command")
            prev = lm.last_seq.get(seat, 0)
            lm.last_seq[seat] = seq  # set first so the persisted row carries it
            try:
                await self._apply_locked(lm, cmd)
            except CommandError:
                lm.last_seq[seat] = prev
                raise
        return {"t": "ack", "seq": seq}

    async def _bot_act(self, lm: LiveMatch) -> None:
        async with lm.lock:
            if lm.match.finished or lm.seats[lm.match.turn_player] is not None:
                return
            if lm.ghost is not None:
                cmd = choose_human(lm.match, lm.match.turn_player, lm.ghost["skill"], lm.bot_rng)
            else:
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
            lm.bot_ready_at = self.clock() + anim + self._think(lm, False)
        async with self.db.sessions() as s:
            await s.execute(update(MatchRecord).where(MatchRecord.id == lm.id).values(
                commands=[c.to_json() for c in lm.match.commands],
                scores=[p.score for p in lm.match.players],
                client_seqs={str(k): v for k, v in lm.last_seq.items()}))
            await s.commit()
        if lm.match.finished:
            await self._finish(lm)
        await self._emit(lm, lambda seat: {"t": "match.event", "event": event, **self.view(lm, seat)})

    # ------------------------------------------------------------- results
    async def _pair_games_24h(self, s, a: int, b: int, exclude: str) -> int:
        since = utcnow() - timedelta(hours=24)
        q = select(func.count()).select_from(MatchRecord).where(
            MatchRecord.mode == "ranked", MatchRecord.status == "finished", MatchRecord.id != exclude,
            MatchRecord.created_at >= since,
            or_(and_(MatchRecord.p0_user_id == a, MatchRecord.p1_user_id == b),
                and_(MatchRecord.p0_user_id == b, MatchRecord.p1_user_id == a)))
        return int(await s.scalar(q) or 0)

    async def _win_bonuses(self, s, user: User, lm: LiveMatch, seat: int, outcome: str, table: dict,
                           counts: bool, granted: dict) -> dict:
        """Win streak and first-wins-of-the-day bonuses. Only counted ranked/quick PvP results
        move them, so bots, friends and handed wins cannot be farmed. Coins go through the ledger
        with their own idempotency keys; `granted` gets the totals."""
        if lm.mode not in ("ranked", "quick") or not counts:
            return {"streak": user.win_streak, "daily_wins": self._daily_wins(user)}
        if outcome == "loss":
            user.win_streak = 0
            return {"streak": 0, "daily_wins": self._daily_wins(user)}
        if outcome != "win":
            return {"streak": user.win_streak, "daily_wins": self._daily_wins(user)}
        user.win_streak += 1
        user.best_streak = max(user.best_streak, user.win_streak)
        today = utcnow().strftime("%Y-%m-%d")
        if user.daily_wins_day != today:
            user.daily_wins_day, user.daily_wins = today, 0
        user.daily_wins += 1
        base = int(table.get("coins", 0))
        out = {"streak": user.win_streak, "daily_wins": user.daily_wins}

        async def add(cur: str, amount: int, reason: str, key: str) -> None:
            if amount <= 0:
                return
            e = await apply_delta(s, user, cur, amount, reason, lm.id, f"match:{lm.id}:{seat}:{key}", floor=0)
            if e is not None:
                granted[cur] = granted.get(cur, 0) + e.delta
                out[key] = out.get(key, 0) + e.delta

        pct = streak_bonus_percent(user.win_streak)
        if pct:
            out["streak_percent"] = pct
            await add("coins", base * pct // 100, "win_streak", "streak_coins")
        if user.daily_wins <= DAILY_WIN_BONUS_COUNT:
            await add("coins", base, "daily_win", "daily_coins")
            if user.daily_wins == DAILY_WIN_BONUS_COUNT:
                await add("crystals", DAILY_WIN_LAST_CRYSTALS, "daily_win", "daily_crystals")
        return out

    @staticmethod
    def _daily_wins(user: User) -> int:
        return user.daily_wins if user.daily_wins_day == utcnow().strftime("%Y-%m-%d") else 0

    async def _finish(self, lm: LiveMatch) -> None:
        m = lm.match
        lm.finished_at = self.clock()
        flags: list[str] = []
        rating_delta = [0, 0]
        async with self.db.sessions() as s:
            async with s.begin():
                rec = await s.get(MatchRecord, lm.id, with_for_update=True)
                if rec.status != "active":  # already finished (idempotent)
                    return
                users = {uid: await s.get(User, uid, with_for_update=True)
                         for uid in sorted(u for u in lm.seats if u is not None)}
                early_forfeit = (m.end_reason == "forfeit" and m.turn_number <= EARLY_FORFEIT_TURNS
                                 and lm.mode in ("ranked", "quick"))
                if early_forfeit:
                    flags.append("early_forfeit")
                pair_limited = False
                if lm.mode in ("ranked", "quick") and not any(c.type in ("swap", "tap", "ability") for c in m.commands):
                    flags.append("no_moves")
                if lm.mode == "ranked" and lm.ghost is not None:
                    if "no_moves" not in flags and not early_forfeit:
                        seat = lm.seats.index(next(u for u in lm.seats if u is not None))
                        u = users[lm.seats[seat]]
                        sc = 0.5 if m.winner is None else (1.0 if m.winner == seat else 0.0)
                        rating_delta[seat] = elo_delta(u.mmr, lm.ghost["mmr"], sc, u.ranked_played)
                        u.mmr = max(0, u.mmr + rating_delta[seat])
                        u.ranked_played += 1
                        u.ranked_won += int(m.winner == seat)
                elif lm.mode == "ranked":
                    if await self._pair_games_24h(s, lm.seats[0], lm.seats[1], lm.id) >= RANKED_PAIR_LIMIT_24H:
                        pair_limited = True
                        flags.append("pair_limit")
                    if not pair_limited and "no_moves" not in flags and not early_forfeit:
                        u0, u1 = users[lm.seats[0]], users[lm.seats[1]]
                        sc = 0.5 if m.winner is None else (1.0 if m.winner == 0 else 0.0)
                        rating_delta = [elo_delta(u0.mmr, u1.mmr, sc, u0.ranked_played),
                                        elo_delta(u1.mmr, u0.mmr, 1 - sc, u1.ranked_played)]
                        for i, u in enumerate((u0, u1)):
                            u.mmr = max(0, u.mmr + rating_delta[i])
                            u.ranked_played += 1
                            u.ranked_won += int(m.winner == i)
                for seat, uid in enumerate(lm.seats):
                    if uid is None:
                        continue
                    outcome = "draw" if m.winner is None else ("win" if m.winner == seat else "loss")
                    if lm.mode in ("ranked", "quick"):
                        self.recent[uid] = (self.recent.get(uid, []) + [outcome])[-5:]
                    table = dict(REWARDS[f"{lm.mode}_{outcome}"])
                    if pair_limited:
                        table = {}  # no rewards: protects against win trading
                    elif "no_moves" in flags:
                        table = {}
                    elif early_forfeit and outcome == "win":
                        table = {"xp": table.get("xp", 0)}  # no currency/trophies for a handed win
                    user = users[uid]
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
                    if lm.mode == "training" and outcome == "win" and "no_moves" not in flags and not early_forfeit:
                        boss = BOSS_BY_NAME.get(lm.names[1 - seat])
                        if boss is not None:
                            for cur, amount in boss["reward"].items():
                                e = await apply_delta(s, user, cur, amount, "first_boss_win", lm.id,
                                                      f"first_boss:{uid}:{boss['id']}:{cur}", floor=0)
                                if e is not None:
                                    granted[cur] = granted.get(cur, 0) + e.delta
                    p = m.players[seat]
                    counts = not (pair_limited or "no_moves" in flags or (early_forfeit and outcome == "win"))
                    # a friend who came through an invite link: both get their gift after the friend's first real match
                    if counts and user.referrer_id is not None and any(
                            c.type in ("swap", "tap", "ability") and c.player == seat for c in m.commands):
                        for cur, amount in (await invites.reward_after_match(s, user, lm.id)).items():
                            granted[cur] = granted.get(cur, 0) + amount
                    user.best_trophies = max(user.best_trophies, user.trophies)
                    bonus = await self._win_bonuses(s, user, lm, seat, outcome, table, counts, granted)
                    progress = await on_match_finished(
                        s, user, match_id=lm.id, mode=lm.mode, hero=m.heroes[seat], outcome=outcome,
                        stats={"destroyed": p.destroyed, "specials": p.specials_made, "abilities": p.abilities},
                        counts=counts)
                    lm.rewards[seat] = {"outcome": outcome, "granted": granted, "bonus": bonus,
                                        "rating_delta": rating_delta[seat] if lm.mode == "ranked" else None,
                                        "flags": flags, "progress": progress}
                rec.status = "finished"
                rec.winner_seat = m.winner
                rec.end_reason = m.end_reason
                rec.final_hash = m.state_hash()
                rec.finished_at = utcnow()
                rec.flags = flags
                rec.rating_delta = rating_delta
        lm.flags = flags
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
