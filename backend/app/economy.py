"""Central economy configuration (see docs/ECONOMY_BALANCE.md). Versioned."""
from __future__ import annotations

ECONOMY_VERSION = "1.0.0"

REWARDS = {
    # ranked PvP (stage 3)
    "ranked_win": {"coins": 80, "xp": 50, "trophies": 25},
    "ranked_loss": {"coins": 30, "xp": 20, "trophies": -15},
    "ranked_draw": {"coins": 45, "xp": 30, "trophies": 0},
    # training vs bot: XP only, so bots cannot be farmed for currency
    "training_win": {"xp": 15},
    "training_loss": {"xp": 5},
    "training_draw": {"xp": 8},
}

# Newcomer protection: no trophy loss below this many trophies
NEWBIE_TROPHY_FLOOR = 100

STARTING_BALANCE = {"coins": 200, "crystals": 10}
STARTER_HEROES = ["inferno", "frost", "volt"]


def xp_for_level(level: int) -> int:
    """XP needed to go from `level` to `level + 1` (levels 1..100)."""
    return 100 + 25 * (level - 1)


def level_from_xp(total_xp: int) -> tuple[int, int, int]:
    """Returns (level, xp_into_level, xp_needed_for_next)."""
    level = 1
    xp = total_xp
    while level < 100 and xp >= xp_for_level(level):
        xp -= xp_for_level(level)
        level += 1
    return level, xp, (xp_for_level(level) if level < 100 else 0)
