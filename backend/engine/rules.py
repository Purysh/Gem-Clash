"""Versioned match rules. Every match stores the rules version + hash it ran with."""
from __future__ import annotations

import hashlib
import json
from dataclasses import asdict, dataclass, replace


@dataclass(frozen=True)
class Rules:
    version: str = "1.0.0"
    board_size: int = 7
    num_colors: int = 5
    rounds: int = 3
    moves_per_turn: int = 3
    turn_seconds: int = 30
    points_per_piece: int = 10
    ability_cost: int = 7
    # Extra moves: granted when a single cluster of >= extra_move_min_cluster pieces
    # is matched. Only the player's own swap counts unless extra_move_on_cascade.
    extra_move_min_cluster: int = 4
    extra_move_on_cascade: bool = False
    max_extra_moves_per_turn: int = 2
    # Ties after the regular rounds are decided by up to N extra rounds; then draw.
    max_extra_rounds: int = 1
    # Safety cap: a resolution never runs more than this many cascade steps.
    max_cascade_steps: int = 40
    max_shuffle_attempts: int = 200

    def validate(self) -> None:
        assert 5 <= self.board_size <= 10, "board_size out of range"
        assert 3 <= self.num_colors <= 7, "num_colors out of range"
        assert self.rounds >= 1 and self.moves_per_turn >= 1
        assert self.turn_seconds >= 5
        assert self.ability_cost >= 1
        assert 0 <= self.max_extra_moves_per_turn <= 5
        assert self.max_cascade_steps >= 5
        assert self.extra_move_min_cluster >= 4

    def to_dict(self) -> dict:
        return asdict(self)

    def digest(self) -> str:
        return hashlib.sha256(json.dumps(self.to_dict(), sort_keys=True).encode()).hexdigest()[:16]

    def with_overrides(self, **kw) -> "Rules":
        r = replace(self, **kw)
        r.validate()
        return r


DEFAULT_RULES = Rules()
DEFAULT_RULES.validate()
