"""Match state machine: rounds, turns, moves, extra moves, energy, timeouts, result.

The engine knows nothing about wall-clock time. The server enforces the turn
timer and submits a `timeout` command, which is recorded like any other
command, so replays stay exact.
"""
from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field
from typing import Any, Optional

from .board import Board, Step
from .heroes import HEROES, apply_ability, energy_gain
from .rng import Rng
from .rules import Rules

ENGINE_VERSION = "1.5.0"  # 1.5: free perks shuffle and hammer; 1.4: specials fire by tap or drag; 1.1: Inferno rebalance, stats; 1.2: gilded gems, Tempering round; 1.3: per-strike cost and charge rules


class CommandError(Exception):
    def __init__(self, code: str, message: str = "") -> None:
        super().__init__(message or code)
        self.code = code


PERKS = ("shuffle", "hammer")


@dataclass
class Command:
    type: str  # "swap" | "tap" | "ability" | "shuffle" | "hammer" | "timeout" | "forfeit"
    player: int
    a: Optional[tuple] = None
    b: Optional[tuple] = None

    def to_json(self) -> dict:
        d: dict[str, Any] = {"type": self.type, "player": self.player}
        if self.a is not None:
            d["a"] = list(self.a)
        if self.b is not None:
            d["b"] = list(self.b)
        return d

    @staticmethod
    def from_json(d: dict) -> "Command":
        return Command(
            d["type"], int(d["player"]),
            tuple(d["a"]) if d.get("a") is not None else None,
            tuple(d["b"]) if d.get("b") is not None else None,
        )


@dataclass
class PlayerState:
    hero: str
    score: int = 0
    energy: int = 0
    # statistics for quests/achievements (not part of the state hash)
    destroyed: int = 0
    specials_made: int = 0
    abilities: int = 0
    best_cascade: int = 0
    perks_used: list = field(default_factory=list)  # "shuffle" / "hammer", once per match each

    def record(self, res) -> None:
        self.destroyed += res.destroyed
        self.specials_made += sum(len(s.created) for s in res.steps)
        self.best_cascade = max(self.best_cascade, len([s for s in res.steps if s.kind == "match"]))


@dataclass
class Match:
    rules: Rules
    seed: int
    heroes: list
    rng: Rng = field(init=False)
    board: Board = field(init=False)
    players: list = field(init=False)
    round: int = 1
    turn_in_round: int = 0  # 0 = first turn of the round, 1 = second
    first_player: int = 0
    turn_player: int = 0
    moves_left: int = 0
    extra_moves_used: int = 0
    ability_used: bool = False
    turn_number: int = 1
    extra_rounds_played: int = 0
    finished: bool = False
    winner: Optional[int] = None  # None + finished = draw
    end_reason: str = ""
    commands: list = field(default_factory=list)

    def __post_init__(self) -> None:
        self.rules.validate()
        if len(self.heroes) != 2 or any(h not in HEROES for h in self.heroes):
            raise CommandError("bad_heroes")
        self.rng = Rng(self.seed)
        self.board = Board.generate(self.rules, self.rng)
        self.players = [PlayerState(h) for h in self.heroes]
        self.first_player = self.rng.randint(2)
        self.turn_player = self.first_player
        self.moves_left = self.rules.moves_per_turn

    # ---------------------------------------------------------------- queries
    def state_hash(self) -> str:
        blob = json.dumps(
            {"b": self.board.snapshot(), "p": [[p.score, p.energy] for p in self.players],
             "t": [self.round, self.turn_player, self.moves_left, self.turn_number], "r": self.rng.state,
             **({"k": [sorted(p.perks_used) for p in self.players]} if self.rules.perks else {})},
            sort_keys=True,
        )
        return hashlib.sha256(blob.encode()).hexdigest()[:16]

    def public_state(self) -> dict:
        return {
            "engine_version": ENGINE_VERSION,
            "rules_version": self.rules.version,
            "board": self.board.snapshot(),
            "players": [{"hero": p.hero, "score": p.score, "energy": p.energy,
                         **({"perks": [k for k in PERKS if k not in p.perks_used]} if self.rules.perks else {})}
                        for p in self.players],
            "round": self.round,
            "rounds": self.rules.rounds,
            "extra_round": self.round > self.rules.rounds,
            "turn_player": self.turn_player,
            "turn_number": self.turn_number,
            "moves_left": self.moves_left,
            "moves_per_turn": self.rules.moves_per_turn,
            "turn_seconds": self.rules.turn_seconds,
            "multiplier": self.multiplier,
            "gilded_multiplier": self.rules.gilded_multiplier,
            "ability_cost": self.rules.ability_cost,
            "ability_costs": [self.rules.cost_for(h) for h in self.heroes],
            "ability_used": self.ability_used,
            "finished": self.finished,
            "winner": self.winner,
            "end_reason": self.end_reason,
            "hash": self.state_hash(),
        }

    @property
    def multiplier(self) -> int:
        """Tempering: the last regular round and extra rounds score more."""
        return self.rules.final_round_multiplier if self.round >= self.rules.rounds else 1

    def points_for(self, res) -> int:
        base = res.destroyed + res.gilded_destroyed * (self.rules.gilded_multiplier - 1)
        return base * self.rules.points_per_piece * self.multiplier

    # --------------------------------------------------------------- commands
    def apply(self, cmd: Command) -> dict:
        """Validate and apply a command. Raises CommandError without side effects."""
        if self.finished:
            raise CommandError("match_finished")
        if cmd.player not in (0, 1):
            raise CommandError("bad_player")
        if cmd.type == "forfeit":
            self.commands.append(cmd)
            self._finish(1 - cmd.player, "forfeit")
            return {"type": "forfeit", "player": cmd.player}
        if cmd.player != self.turn_player:
            raise CommandError("not_your_turn")
        if cmd.type == "swap":
            return self._swap(cmd)
        if cmd.type == "tap":
            return self._tap(cmd)
        if cmd.type == "ability":
            return self._ability(cmd)
        if cmd.type in PERKS:
            return self._perk(cmd)
        if cmd.type == "timeout":
            self.commands.append(cmd)
            self._end_turn()
            return {"type": "timeout", "player": cmd.player}
        raise CommandError("bad_command")

    def _swap(self, cmd: Command) -> dict:
        try:
            a = (int(cmd.a[0]), int(cmd.a[1]))
            b = (int(cmd.b[0]), int(cmd.b[1]))
        except (TypeError, ValueError, IndexError):
            raise CommandError("bad_cells")
        if not self.board.is_valid_swap(a, b):
            raise CommandError("invalid_move")
        self.commands.append(Command("swap", cmd.player, a, b))
        res = self.board.apply_swap(a, b, self.rng)
        return self._after_move(cmd.player, res, {"type": "swap", "player": cmd.player, "a": list(a), "b": list(b)})

    def _tap(self, cmd: Command) -> dict:
        """Fire a special fruit where it stands (double tap). Costs a move like a swap."""
        try:
            a = (int(cmd.a[0]), int(cmd.a[1]))
        except (TypeError, ValueError, IndexError):
            raise CommandError("bad_cells")
        if not self.board.can_tap(a):
            raise CommandError("invalid_move")
        self.commands.append(Command("tap", cmd.player, a))
        res = self.board.apply_tap(a, self.rng)
        return self._after_move(cmd.player, res, {"type": "tap", "player": cmd.player, "a": list(a)})

    def _perk(self, cmd: Command) -> dict:
        """A free perk: once per match each, on your own turn, without spending a move."""
        p = self.players[cmd.player]
        if not self.rules.perks:
            raise CommandError("bad_command")
        if cmd.type in p.perks_used:
            raise CommandError("perk_used")
        if cmd.type == "shuffle":
            self.commands.append(Command("shuffle", cmd.player))
            p.perks_used.append("shuffle")
            self.board.shuffle(self.rng)
            return {"type": "shuffle", "player": cmd.player, "points": 0, "extra_move": False, "shuffled": True,
                    "steps": [Step("shuffle", board=self.board.snapshot()).to_json()]}
        try:
            a = (int(cmd.a[0]), int(cmd.a[1]))
        except (TypeError, ValueError, IndexError):
            raise CommandError("bad_cells")
        if not self.board.inb(*a) or self.board.at(a) is None:
            raise CommandError("bad_cells")
        self.commands.append(Command("hammer", cmd.player, a))
        p.perks_used.append("hammer")
        step = Step("hammer")
        step.cleared, step.triggered = self.board.detonate([a])
        res = self.board.resolve(self.rng, step, [a])
        return self._after_move(cmd.player, res, {"type": "hammer", "player": cmd.player, "a": list(a)}, free=True)

    def _after_move(self, player: int, res, event: dict, free: bool = False) -> dict:
        p = self.players[player]
        p.record(res)
        gained = self.points_for(res)
        p.score += gained
        p.energy = min(self.rules.cost_for(p.hero), p.energy + energy_gain(HEROES[p.hero], res, self.rules))
        if free:  # a perk: no move spent, no extra move earned
            event.update({"steps": [s.to_json() for s in res.steps], "points": gained,
                          "extra_move": False, "shuffled": res.shuffled})
            return event
        self.moves_left -= 1
        cluster = res.any_max_cluster if self.rules.extra_move_on_cascade else res.initial_max_cluster
        extra = False
        if cluster >= self.rules.extra_move_min_cluster and self.extra_moves_used < self.rules.max_extra_moves_per_turn:
            self.extra_moves_used += 1
            self.moves_left += 1
            extra = True
        event.update({"steps": [s.to_json() for s in res.steps], "points": gained,
                      "extra_move": extra, "shuffled": res.shuffled})
        if self.moves_left <= 0:
            self._end_turn()
        return event

    def _ability(self, cmd: Command) -> dict:
        p = self.players[cmd.player]
        if self.ability_used:
            raise CommandError("ability_already_used")
        if p.energy < self.rules.cost_for(p.hero):
            raise CommandError("not_enough_energy")
        self.commands.append(Command("ability", cmd.player))
        hero = HEROES[p.hero]
        p.energy = 0
        self.ability_used = True
        res, extra_moves = apply_ability(hero, self.board, self.rng, self.rules)
        p.record(res)
        p.abilities += 1
        gained = self.points_for(res)
        p.score += gained
        self.moves_left += extra_moves
        return {"type": "ability", "player": cmd.player, "ability": hero.ability,
                "steps": [s.to_json() for s in res.steps], "points": gained,
                "extra_moves": extra_moves, "shuffled": res.shuffled}

    # ------------------------------------------------------------ turn logic
    def _end_turn(self) -> None:
        self.turn_number += 1
        self.extra_moves_used = 0
        self.ability_used = False
        if self.turn_in_round == 0:
            self.turn_in_round = 1
            self.turn_player = 1 - self.turn_player
            self.moves_left = self.rules.moves_per_turn
            return
        # round over
        s0, s1 = self.players[0].score, self.players[1].score
        if self.round >= self.rules.rounds:
            if s0 != s1:
                self._finish(0 if s0 > s1 else 1, "score")
                return
            if self.extra_rounds_played >= self.rules.max_extra_rounds:
                self._finish(None, "draw")
                return
            self.extra_rounds_played += 1
        self.round += 1
        self.turn_in_round = 0
        # who starts alternates every round so nobody always moves last
        self.turn_player = (self.first_player + self.round - 1) % 2
        self.moves_left = self.rules.moves_per_turn

    def _finish(self, winner: Optional[int], reason: str) -> None:
        self.finished = True
        self.winner = winner
        self.end_reason = reason
        self.moves_left = 0


def replay(rules: Rules, seed: int, heroes: list, commands: list[dict]) -> Match:
    m = Match(rules, seed, list(heroes))
    for c in commands:
        m.apply(Command.from_json(c))
    return m
