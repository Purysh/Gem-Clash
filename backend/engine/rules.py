"""Versioned match rules. Every match stores the rules version + hash it ran with."""
from __future__ import annotations

import hashlib
import json
from dataclasses import asdict, dataclass, replace


@dataclass(frozen=True)
class Rules:
    version: str = "1.2.0"  # 1.1.0: gilded gems, final-round multiplier; 1.2.0: 2 moves a turn (+1 extra), skill 6
    board_size: int = 7
    num_colors: int = 5
    rounds: int = 3
    moves_per_turn: int = 2
    turn_seconds: int = 30
    points_per_piece: int = 10
    ability_cost: int = 6
    # Extra moves: granted when a single cluster of >= extra_move_min_cluster pieces
    # is matched. Only the player's own swap counts unless extra_move_on_cascade.
    extra_move_min_cluster: int = 4
    extra_move_on_cascade: bool = False
    max_extra_moves_per_turn: int = 1
    # Ties after the regular rounds are decided by up to N extra rounds; then draw.
    max_extra_rounds: int = 1
    # Safety cap: a resolution never runs more than this many cascade steps.
    max_cascade_steps: int = 40
    max_shuffle_attempts: int = 200
    # Gilded gems: each newly spawned gem is gilded with probability 1/gilded_one_in
    # (0 disables). A gilded gem is worth gilded_multiplier times the points.
    gilded_one_in: int = 30
    gilded_multiplier: int = 3
    # "Tempering" (Гарт): the last regular round and any extra round score x N.
    final_round_multiplier: int = 2

    def validate(self) -> None:
        assert 5 <= self.board_size <= 10, "board_size out of range"
        assert 3 <= self.num_colors <= 7, "num_colors out of range"
        assert self.rounds >= 1 and self.moves_per_turn >= 1
        assert self.turn_seconds >= 5
        assert self.ability_cost >= 1
        assert 0 <= self.max_extra_moves_per_turn <= 5
        assert self.max_cascade_steps >= 5
        assert self.extra_move_min_cluster >= 4
        assert self.gilded_one_in == 0 or self.gilded_one_in >= 5
        assert 1 <= self.gilded_multiplier <= 5 and 1 <= self.final_round_multiplier <= 3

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
