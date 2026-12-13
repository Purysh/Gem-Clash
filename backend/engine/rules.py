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
    # Per-strike tuning (1.3.0). The defaults here are the 1.2.0 values, so matches stored
    # without these fields replay exactly as they were played; DEFAULT_RULES sets the new ones.
    king_ability_cost: int = 0  # 0: same as ability_cost
    cosmos_energy_num: int = 2  # Cosmos gains num energy per den plums
    cosmos_energy_den: int = 3
    bloom_count: int = 7  # fruits Forest repaints
    # 1.4.0: a special fruit fires on demand: tap it twice (command "tap") or drag it onto any neighbour.
    # Off by default so matches stored under older rules replay exactly.
    special_tap: bool = False
    # 1.5.0: two free perks per player per match, no move cost: "shuffle" (reshuffle the board)
    # and "hammer" (the rolling pin: smash one fruit; a special fruit goes off).
    perks: bool = False
    firestorm_detonate: int = 1  # how many of Inferno's two bombs go off at once (1.5.0: both)
    king_special_energy: int = 2  # King's charge per special fruit that goes off (1.5.0: 1, taps made it too cheap)

    def cost_for(self, hero_id: str) -> int:
        if hero_id == "king" and self.king_ability_cost:
            return self.king_ability_cost
        return self.ability_cost

    def validate(self) -> None:
        assert 5 <= self.board_size <= 10, "board_size out of range"
        assert 3 <= self.num_colors <= 7, "num_colors out of range"
        assert self.rounds >= 1 and self.moves_per_turn >= 1
        assert self.turn_seconds >= 5
        assert self.ability_cost >= 1 and self.king_ability_cost >= 0
        assert self.cosmos_energy_num >= 1 and self.cosmos_energy_den >= 1 and 1 <= self.bloom_count <= 12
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


# 1.3.0 (pairwise simulation, scripts/pairwise.py): Золотий дощ costs 9, Чорна діра charges 1 per plum, Листопад repaints 8. Turn timer 20 s (was 30).
# 1.4.0: specials fire by double tap or by dragging onto any neighbour (special_tap).
# 1.5.0: perks Перемішати and Качалка, once per match each, free (perks).
# Rebalanced for taps and perks (scripts/pairwise.py, 150 games per ordered pair, strikes 47.9-51.9%):
# Золотий дощ costs 8 and gets 1 charge per special, both of Полум'я's bombs go off.
DEFAULT_RULES = Rules(version="1.5.0", special_tap=True, perks=True, king_special_energy=1, firestorm_detonate=2,
                      turn_seconds=20, king_ability_cost=8, cosmos_energy_num=1, cosmos_energy_den=1, bloom_count=8)
DEFAULT_RULES.validate()
