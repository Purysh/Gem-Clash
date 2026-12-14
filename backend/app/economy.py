"""Central economy configuration (see docs/ECONOMY_BALANCE.md). Versioned."""
from __future__ import annotations

ECONOMY_VERSION = "1.1.0"  # 1.1.0: win streak and first-wins-of-the-day bonuses

REWARDS = {
    # ranked PvP (stage 3)
    "ranked_win": {"coins": 80, "xp": 50, "trophies": 25},
    "ranked_loss": {"coins": 30, "xp": 20, "trophies": -15},
    "ranked_draw": {"coins": 45, "xp": 30, "trophies": 0},
    # quick match (unranked PvP): smaller rewards, no trophies
    "quick_win": {"coins": 40, "xp": 30},
    "quick_loss": {"coins": 15, "xp": 12},
    "quick_draw": {"coins": 25, "xp": 20},
    # friendly duel / rematch: XP only, cannot be farmed for currency
    "friendly_win": {"xp": 10},
    "friendly_loss": {"xp": 10},
    "friendly_draw": {"xp": 10},
    # training vs bot: XP only, so bots cannot be farmed for currency
    "training_win": {"xp": 15},
    "training_loss": {"xp": 5},
    "training_draw": {"xp": 8},
}

# Win streak (counted ranked/quick PvP wins in a row; a loss resets it, a draw keeps it).
# Bonus coins = base win coins x percent / 100. Thresholds are checked from the top.
STREAK_BONUS = [(10, 200), (5, 100), (3, 50)]
# First wins of the UTC day (counted PvP wins): each gives the base win coins again;
# the last one also gives crystals.
DAILY_WIN_BONUS_COUNT = 3
DAILY_WIN_LAST_CRYSTALS = 10


def streak_bonus_percent(streak: int) -> int:
    for need, pct in STREAK_BONUS:
        if streak >= need:
            return pct
    return 0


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


# Anti-abuse limits (see docs/SECURITY.md)
RANKED_PAIR_LIMIT_24H = 3  # rewarded ranked games vs the same opponent per day
EARLY_FORFEIT_TURNS = 2  # a forfeit before this turn gives the winner XP only

# One-time gift for beating a journey boss for the first time (the first-launch fight). Keyed per user and boss,
# so replaying the boss never pays again and bots cannot be farmed.
FIRST_BOSS_WIN = {"coins": 300, "crystals": 10, "xp": 100}

# Inviting friends (2026-12-14): both get a gift once the friend has played a whole match of their own.
INVITE_REWARD_FRIEND = {"coins": 200, "crystals": 10}
INVITE_REWARD_INVITER = {"coins": 300, "crystals": 20}
INVITE_REWARD_LIMIT = 30  # friends that pay the inviter; more can still join and get their own gift
