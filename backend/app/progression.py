"""Stage 4 progression: hero unlocks, hero mastery, account level rewards, daily and
weekly quests, achievements and permanent cosmetic titles.

All grants go through the ledger (idempotency keys) inside the caller's transaction.
Nothing here changes match strength: mastery and titles are cosmetic/prestige only.
"""
from __future__ import annotations

import hashlib
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from typing import Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from engine.heroes import HEROES

from .db import AchievementClaim, HeroOwnership, QuestProgress, User, UserItem
from .economy import level_from_xp
from .ledger import LedgerError, apply_delta
from .rating import league_for

PROGRESSION_VERSION = "1.0.0"

# ---------------------------------------------------------------- heroes
# Locked heroes open for free at an account level, or earlier for crystals.
# A guaranteed Stars purchase is added in stage 5. Owned heroes are permanent.
HERO_UNLOCKS = {
    "forest": {"level": 4, "crystals": 120},
    "cosmos": {"level": 7, "crystals": 160},
    "king": {"level": 10, "crystals": 200},
}

# mastery XP per match played with the hero (training gives half, friendly a third)
MASTERY_XP = {"win": 30, "draw": 18, "loss": 12}
MASTERY_MODE_FACTOR = {"ranked": 1.0, "quick": 1.0, "friendly": 1 / 3, "training": 0.5}
MASTERY_LEVELS = [0, 100, 250, 450, 700, 1000, 1400, 1900, 2500, 3200]  # cumulative XP for level 1..10


def mastery_level(xp: int) -> tuple[int, int, int]:
    """(level 1..10, xp into level, xp needed for next or 0 at max)."""
    lvl = 1
    for i, need in enumerate(MASTERY_LEVELS):
        if xp >= need:
            lvl = i + 1
    if lvl >= len(MASTERY_LEVELS):
        return lvl, 0, 0
    return lvl, xp - MASTERY_LEVELS[lvl - 1], MASTERY_LEVELS[lvl] - MASTERY_LEVELS[lvl - 1]


def mastery_reward(level: int) -> dict:
    r: dict = {"coins": 40 * level}
    if level == 5:
        r["title"] = "veteran"
    if level == 10:
        r["title"] = "master"
        r["crystals"] = 25
    return r


# ------------------------------------------------------------ account level
def level_reward(level: int) -> dict:
    """Reward for *reaching* `level` (2..100)."""
    r = {"coins": 50 + 10 * level}
    if level % 5 == 0:
        r["crystals"] = 15
    return r


# ------------------------------------------------------------------ titles
TITLES = {
    "newcomer": "Новачок арени",
    "first_blood": "Перша перемога",
    "gem_breaker": "Руйнівник самоцвітів",
    "tactician": "Тактик",
    "champion_path": "На шляху чемпіона",
    "collector": "Колекціонер скілів",
    "veteran": "Ветеран",  # per hero: "veteran:<hero>"
    "master": "Майстер",  # per hero: "master:<hero>"
    # Trophy Road
    "road_bronze": "Бронзовий боєць",
    "road_gold": "Золотий боєць",
    "road_platinum": "Платиновий боєць",
    "road_diamond": "Діамантовий боєць",
    "road_master": "Майстер арени",
    "road_legend": "Легенда арени",
    "road_champion": "Чемпіон арени",
    # title shop: coins
    "shop_regular": "Завсідник ярмарку",
    "shop_gourmet": "Фруктовий гурман",
    "shop_blade": "Майстер ножа",
    "shop_king": "Король ярмарку",
    # title shop: Telegram Stars (supporters)
    "star_founder": "Засновник",
    "star_gold_founder": "Золотий засновник",
    "star_legend": "Легенда ярмарку",
}


def title_name(item_id: str) -> str:
    base, _, hero = item_id.partition(":")
    name = TITLES.get(base, base)
    return f"{name} · {HEROES[hero].ability_name}" if hero in HEROES else name


# ------------------------------------------------------------------ quests
@dataclass(frozen=True)
class Quest:
    id: str
    text: str
    stat: str  # which match stat advances it
    target: int
    reward: dict
    pvp_only: bool = False


DAILY_POOL = [
    Quest("d_play3", "Зіграйте 3 матчі", "played", 3, {"coins": 60, "xp": 30}),
    Quest("d_win2", "Перемóжіть у 2 PvP-матчах", "pvp_win", 2, {"coins": 100, "xp": 40}, pvp_only=True),
    Quest("d_destroy150", "Знищіть 150 фруктів", "destroyed", 150, {"coins": 70, "xp": 30}),
    Quest("d_specials6", "Створіть 6 спецфруктів", "specials", 6, {"coins": 70, "xp": 30}),
    Quest("d_ability3", "Застосуйте суперудар 3 рази", "abilities", 3, {"coins": 60, "xp": 30}),
    Quest("d_ranked2", "Зіграйте 2 рейтингові бої", "ranked_played", 2, {"coins": 80, "xp": 40}, pvp_only=True),
]
WEEKLY_POOL = [
    Quest("w_win10", "Перемóжіть у 10 PvP-матчах", "pvp_win", 10, {"coins": 300, "crystals": 25}, pvp_only=True),
    Quest("w_play25", "Зіграйте 25 матчів", "played", 25, {"coins": 250, "crystals": 15}),
    Quest("w_destroy1500", "Знищіть 1500 фруктів", "destroyed", 1500, {"coins": 250, "crystals": 15}),
    Quest("w_specials40", "Створіть 40 спецфруктів", "specials", 40, {"coins": 250, "crystals": 20}),
]
QUESTS = {q.id: q for q in DAILY_POOL + WEEKLY_POOL}
DAILY_COUNT, WEEKLY_COUNT = 3, 2


def periods(now: Optional[datetime] = None) -> tuple[str, str]:
    d = (now or datetime.now(timezone.utc)).date()
    y, w, _ = d.isocalendar()
    return f"d:{d.isoformat()}", f"w:{y}-W{w:02d}"


def _pick(pool: list[Quest], n: int, seed: str) -> list[Quest]:
    ranked = sorted(pool, key=lambda q: hashlib.sha256(f"{seed}:{q.id}".encode()).hexdigest())
    return ranked[:n]


def quests_for(user_id: int, now: Optional[datetime] = None) -> list[tuple[str, Quest]]:
    """Deterministic per user and period, so every device shows the same quests."""
    dp, wp = periods(now)
    return [(dp, q) for q in _pick(DAILY_POOL, DAILY_COUNT, f"{user_id}:{dp}")] + \
           [(wp, q) for q in _pick(WEEKLY_POOL, WEEKLY_COUNT, f"{user_id}:{wp}")]


# ------------------------------------------------------------ achievements
@dataclass(frozen=True)
class Achievement:
    id: str
    text: str
    stat: str
    target: int
    reward: dict


ACHIEVEMENTS = [
    Achievement("first_win", "Перша перемога в PvP", "pvp_wins", 1, {"crystals": 10, "title": "first_blood"}),
    Achievement("wins_10", "10 перемог у PvP", "pvp_wins", 10, {"crystals": 20}),
    Achievement("wins_100", "100 перемог у PvP", "pvp_wins", 100, {"crystals": 60, "title": "champion_path"}),
    Achievement("matches_50", "Зіграти 50 матчів", "matches_played", 50, {"crystals": 20}),
    Achievement("destroy_5000", "Знищити 5000 фруктів", "pieces_destroyed", 5000, {"crystals": 30, "title": "gem_breaker"}),
    Achievement("specials_100", "Створити 100 спецфруктів", "specials_made", 100, {"crystals": 25, "title": "tactician"}),
    Achievement("gold_league", "Дійти до Золотої ліги", "trophies", 600, {"crystals": 40}),
    Achievement("all_heroes", "Відкрити всі удари", "heroes_owned", len(HEROES), {"crystals": 50, "title": "collector"}),
]
ACH = {a.id: a for a in ACHIEVEMENTS}


# ----------------------------------------------------------------- helpers
async def grant(s: AsyncSession, user: User, reward: dict, reason: str, key: str, hero: str = "") -> dict:
    """Apply a reward dict {coins, crystals, xp, title}. Idempotent on `key`."""
    out: dict = {}
    for cur in ("coins", "crystals", "xp"):
        amount = reward.get(cur, 0)
        if amount:
            e = await apply_delta(s, user, cur, amount, reason, key, f"{key}:{cur}")
            if e is not None:
                out[cur] = amount
    if "title" in reward:
        item = reward["title"] + (f":{hero}" if hero and reward["title"] in ("veteran", "master") else "")
        if await give_item(s, user.id, item, "title", reason):
            out["title"] = title_name(item)
    return out


async def give_item(s: AsyncSession, user_id: int, item_id: str, kind: str, source: str) -> bool:
    exists = await s.scalar(select(UserItem).where(UserItem.user_id == user_id, UserItem.item_id == item_id))
    if exists:
        return False
    s.add(UserItem(user_id=user_id, item_id=item_id, kind=kind, source=source))
    return True


async def owned_heroes(s: AsyncSession, user_id: int) -> dict[str, HeroOwnership]:
    rows = (await s.scalars(select(HeroOwnership).where(HeroOwnership.user_id == user_id))).all()
    return {r.hero_id: r for r in rows}


async def apply_level_ups(s: AsyncSession, user: User) -> tuple[list[int], list[str], dict]:
    """Grant rewards for every level reached since last time; auto-unlock heroes by level."""
    levels: list[int] = []
    granted: dict = {}
    # level rewards can raise XP? no: they only give coins/crystals, so this loop terminates
    level, _, _ = level_from_xp(user.xp)
    while user.level_rewarded < level:
        nxt = user.level_rewarded + 1
        for k, v in (await grant(s, user, level_reward(nxt), "level_up", f"level:{user.id}:{nxt}")).items():
            if isinstance(v, int):
                granted[k] = granted.get(k, 0) + v
        user.level_rewarded = nxt
        levels.append(nxt)
    unlocked = []
    owned = await owned_heroes(s, user.id)
    for hero, rule in HERO_UNLOCKS.items():
        if hero not in owned and level >= rule["level"]:
            s.add(HeroOwnership(user_id=user.id, hero_id=hero, source="progress"))
            unlocked.append(hero)
    return levels, unlocked, granted


async def unlock_with_crystals(s: AsyncSession, user: User, hero: str) -> None:
    rule = HERO_UNLOCKS.get(hero)
    if rule is None:
        raise LedgerError("not_unlockable")
    owned = await owned_heroes(s, user.id)
    if hero in owned:
        raise LedgerError("already_owned")
    await apply_delta(s, user, "crystals", -rule["crystals"], "hero_unlock", hero, f"unlock:{user.id}:{hero}")
    s.add(HeroOwnership(user_id=user.id, hero_id=hero, source="crystals"))


async def on_match_finished(s: AsyncSession, user: User, *, match_id: str, mode: str, hero: str,
                            outcome: str, stats: dict, counts: bool, now: Optional[datetime] = None) -> dict:
    """Progress after a finished match. `counts` is False for flagged (anti-abuse) matches."""
    summary: dict = {"mastery": None, "quests_completed": [], "level_ups": [], "unlocked": [],
                     "level_rewards": {}, "mastery_rewards": {}}
    if not counts:
        return summary
    pvp = mode in ("ranked", "quick", "friendly")
    win = outcome == "win"
    user.matches_played += 1
    user.pvp_wins += int(pvp and win and mode != "friendly")
    user.pieces_destroyed += stats.get("destroyed", 0)
    user.specials_made += stats.get("specials", 0)
    user.abilities_used += stats.get("abilities", 0)

    # hero mastery
    owned = await owned_heroes(s, user.id)
    row = owned.get(hero)
    if row is not None:
        gain = int(MASTERY_XP[outcome] * MASTERY_MODE_FACTOR.get(mode, 0))
        before, _, _ = mastery_level(row.mastery_xp)
        row.mastery_xp += gain
        after, into, need = mastery_level(row.mastery_xp)
        rewards: dict = {}
        while row.mastery_rewarded < after:
            lvl = row.mastery_rewarded + 1
            for k, v in (await grant(s, user, mastery_reward(lvl), "mastery",
                                     f"mastery:{user.id}:{hero}:{lvl}", hero=hero)).items():
                rewards[k] = rewards.get(k, 0) + v if isinstance(v, int) else v
            row.mastery_rewarded = lvl
        summary["mastery"] = {"hero": hero, "gain": gain, "level": after, "level_up": after > before,
                              "xp": into, "need": need}
        summary["mastery_rewards"] = rewards

    # quests
    deltas = {
        "played": 1,
        "pvp_win": int(pvp and win and mode != "friendly"),
        "destroyed": stats.get("destroyed", 0),
        "specials": stats.get("specials", 0),
        "abilities": stats.get("abilities", 0),
        "ranked_played": int(mode == "ranked"),
    }
    for period, q in quests_for(user.id, now):
        d = deltas.get(q.stat, 0)
        if not d or (q.pvp_only and not pvp):
            continue
        row = await s.scalar(select(QuestProgress).where(
            QuestProgress.user_id == user.id, QuestProgress.period == period, QuestProgress.quest_id == q.id))
        if row is None:
            row = QuestProgress(user_id=user.id, period=period, quest_id=q.id, progress=0, claimed=False)
            s.add(row)
        was_done = row.progress >= q.target
        row.progress = min(q.target, row.progress + d)
        if not was_done and row.progress >= q.target:
            summary["quests_completed"].append(q.text)

    levels, unlocked, granted = await apply_level_ups(s, user)
    summary["level_ups"], summary["unlocked"], summary["level_rewards"] = levels, unlocked, granted
    return summary


async def claim_quest(s: AsyncSession, user: User, period: str, quest_id: str, now: Optional[datetime] = None) -> dict:
    active = {(p, q.id): q for p, q in quests_for(user.id, now)}
    q = active.get((period, quest_id))
    if q is None:
        raise LedgerError("quest_not_active")
    row = await s.scalar(select(QuestProgress).where(
        QuestProgress.user_id == user.id, QuestProgress.period == period, QuestProgress.quest_id == quest_id))
    if row is None or row.progress < q.target:
        raise LedgerError("quest_not_done")
    if row.claimed:
        raise LedgerError("already_claimed")
    row.claimed = True
    out = await grant(s, user, q.reward, "quest", f"quest:{user.id}:{period}:{quest_id}")
    levels, unlocked, _ = await apply_level_ups(s, user)
    return {"granted": out, "level_ups": levels, "unlocked": unlocked}


# ---------------------------------------------------------- weekly chest
# Fills with every quest claimed during the ISO week (daily or weekly). Fixed reward, never random.
CHEST_ID = "w_chest"
CHEST_TARGET = 12
CHEST_REWARD = {"coins": 400, "crystals": 30, "xp": 100}


def _week_periods(now: Optional[datetime] = None) -> tuple[str, list[str]]:
    d = (now or datetime.now(timezone.utc)).date()
    monday = d - timedelta(days=d.weekday())
    wp = periods(now)[1]
    return wp, [wp] + [f"d:{(monday + timedelta(days=i)).isoformat()}" for i in range(7)]


async def chest_view(s: AsyncSession, user: User, now: Optional[datetime] = None) -> dict:
    wp, all_periods = _week_periods(now)
    rows = (await s.scalars(select(QuestProgress).where(
        QuestProgress.user_id == user.id, QuestProgress.period.in_(all_periods), QuestProgress.claimed.is_(True)))).all()
    done = sum(1 for r in rows if r.quest_id != CHEST_ID)
    return {"progress": min(done, CHEST_TARGET), "target": CHEST_TARGET, "reward": CHEST_REWARD,
            "claimed": any(r.quest_id == CHEST_ID for r in rows), "period": wp}


async def claim_chest(s: AsyncSession, user: User, now: Optional[datetime] = None) -> dict:
    v = await chest_view(s, user, now)
    if v["claimed"]:
        raise LedgerError("already_claimed")
    if v["progress"] < CHEST_TARGET:
        raise LedgerError("chest_not_ready")
    s.add(QuestProgress(user_id=user.id, period=v["period"], quest_id=CHEST_ID, progress=CHEST_TARGET, claimed=True))
    out = await grant(s, user, CHEST_REWARD, "weekly_chest", f"chest:{user.id}:{v['period']}")
    levels, unlocked, _ = await apply_level_ups(s, user)
    return {"granted": out, "level_ups": levels, "unlocked": unlocked}


def achievement_value(user: User, owned_count: int, a: Achievement) -> int:
    if a.stat == "heroes_owned":
        return owned_count
    return int(getattr(user, a.stat))


async def claim_achievement(s: AsyncSession, user: User, ach_id: str) -> dict:
    a = ACH.get(ach_id)
    if a is None:
        raise LedgerError("no_such_achievement")
    owned = await owned_heroes(s, user.id)
    if achievement_value(user, len(owned), a) < a.target:
        raise LedgerError("achievement_not_done")
    if await s.scalar(select(AchievementClaim).where(
            AchievementClaim.user_id == user.id, AchievementClaim.achievement_id == ach_id)):
        raise LedgerError("already_claimed")
    s.add(AchievementClaim(user_id=user.id, achievement_id=ach_id))
    return {"granted": await grant(s, user, a.reward, "achievement", f"ach:{user.id}:{ach_id}")}


# -------------------------------------------------------------- trophy road
# Milestones by the highest trophies ever reached. Each is claimed once, for free;
# nothing here is for sale and nothing changes match strength (heroes are sidegrades).
# A hero the player already owns is replaced by its crystal unlock price.
TROPHY_ROAD: list[tuple[int, dict]] = [
    (20, {"coins": 100}),
    (50, {"crystals": 10}),
    (100, {"coins": 200, "title": "road_bronze"}),
    (175, {"coins": 250}),
    (250, {"hero": "forest"}),
    (300, {"crystals": 20}),
    (400, {"coins": 400}),
    (500, {"crystals": 30}),
    (600, {"coins": 500, "title": "road_gold"}),
    (700, {"hero": "cosmos"}),
    (850, {"coins": 600}),
    (1000, {"crystals": 50, "title": "road_platinum"}),
    (1200, {"hero": "king"}),
    (1350, {"coins": 900}),
    (1500, {"crystals": 80, "title": "road_diamond"}),
    (1800, {"coins": 1200}),
    (2100, {"crystals": 100, "title": "road_master"}),
    (2450, {"coins": 1600}),
    (2800, {"crystals": 150, "title": "road_legend"}),
    (3200, {"coins": 2000}),
    (3600, {"crystals": 250, "title": "road_champion"}),
]
ROAD = dict(TROPHY_ROAD)


def road_claim_id(trophies: int) -> str:
    return f"road:{trophies}"


async def road_claimed(s: AsyncSession, user_id: int) -> set[int]:
    ids = (await s.scalars(select(AchievementClaim.achievement_id).where(
        AchievementClaim.user_id == user_id, AchievementClaim.achievement_id.like("road:%")))).all()
    return {int(i.split(":", 1)[1]) for i in ids}


def road_reward_view(reward: dict) -> dict:
    return {k: (title_name(v) if k == "title" else v) for k, v in reward.items()}


async def trophy_road_view(s: AsyncSession, user: User) -> dict:
    claimed = await road_claimed(s, user.id)
    best = max(user.best_trophies, user.trophies)
    items = [{"trophies": n, "reward": road_reward_view(r), "reached": best >= n, "claimed": n in claimed}
             for n, r in TROPHY_ROAD]
    return {"best": best, "trophies": user.trophies, "items": items,
            "claimable": sum(1 for i in items if i["reached"] and not i["claimed"])}


async def road_claimable(s: AsyncSession, user: User) -> int:
    best = max(user.best_trophies, user.trophies)
    claimed = await road_claimed(s, user.id)
    return sum(1 for n, _ in TROPHY_ROAD if n <= best and n not in claimed)


async def claim_road(s: AsyncSession, user: User, trophies: int) -> dict:
    reward = ROAD.get(trophies)
    if reward is None:
        raise LedgerError("no_such_milestone")
    if max(user.best_trophies, user.trophies) < trophies:
        raise LedgerError("milestone_not_reached")
    cid = road_claim_id(trophies)
    if await s.scalar(select(AchievementClaim).where(
            AchievementClaim.user_id == user.id, AchievementClaim.achievement_id == cid)):
        raise LedgerError("already_claimed")
    s.add(AchievementClaim(user_id=user.id, achievement_id=cid))
    reward = dict(reward)
    out: dict = {}
    hero = reward.pop("hero", None)
    if hero:
        owned = await owned_heroes(s, user.id)
        if hero in owned:
            reward["crystals"] = reward.get("crystals", 0) + HERO_UNLOCKS[hero]["crystals"]
        else:
            s.add(HeroOwnership(user_id=user.id, hero_id=hero, source="trophy_road"))
            out["hero"] = hero
    out.update(await grant(s, user, reward, "trophy_road", f"road:{user.id}:{trophies}"))
    return {"granted": out}


async def progress_view(s: AsyncSession, user: User, now: Optional[datetime] = None) -> dict:
    owned = await owned_heroes(s, user.id)
    heroes = []
    for hid, h in HEROES.items():
        row = owned.get(hid)
        lvl, into, need = mastery_level(row.mastery_xp if row else 0)
        rule = HERO_UNLOCKS.get(hid)
        heroes.append({
            "id": hid, "owned": row is not None, "source": row.source if row else None,
            "mastery": {"level": lvl, "xp": into, "need": need, "total": row.mastery_xp if row else 0},
            "unlock": rule,
            "next_mastery_reward": mastery_reward(lvl + 1) if lvl < 10 else None,
        })
    quests = []
    for period, q in quests_for(user.id, now):
        row = await s.scalar(select(QuestProgress).where(
            QuestProgress.user_id == user.id, QuestProgress.period == period, QuestProgress.quest_id == q.id))
        quests.append({"period": period, "id": q.id, "kind": "daily" if period.startswith("d:") else "weekly",
                       "text": q.text, "progress": row.progress if row else 0, "target": q.target,
                       "claimed": bool(row and row.claimed), "reward": q.reward, "pvp_only": q.pvp_only})
    claimed = set((await s.scalars(select(AchievementClaim.achievement_id).where(
        AchievementClaim.user_id == user.id))).all())
    achievements = [{"id": a.id, "text": a.text, "progress": min(a.target, achievement_value(user, len(owned), a)),
                     "target": a.target, "claimed": a.id in claimed,
                     "reward": {k: (title_name(v) if k == "title" else v) for k, v in a.reward.items()}}
                    for a in ACHIEVEMENTS]
    items = (await s.scalars(select(UserItem).where(UserItem.user_id == user.id))).all()
    level, into, need = level_from_xp(user.xp)
    return {
        "version": PROGRESSION_VERSION,
        "level": level, "next_level_reward": level_reward(level + 1) if level < 100 else None,
        "heroes": heroes, "quests": quests, "achievements": achievements,
        "chest": await chest_view(s, user, now),
        "inventory": [{"id": i.item_id, "kind": i.kind, "name": title_name(i.item_id)} for i in items],
        "selected_title": user.selected_title,
        "stats": {"matches_played": user.matches_played, "pvp_wins": user.pvp_wins,
                  "ranked_played": user.ranked_played, "ranked_won": user.ranked_won,
                  "pieces_destroyed": user.pieces_destroyed, "specials_made": user.specials_made,
                  "abilities_used": user.abilities_used, "trophies": user.trophies,
                  "league": league_for(user.trophies)},
        "period_ends": _period_ends(now),
    }


def _period_ends(now: Optional[datetime]) -> dict:
    n = now or datetime.now(timezone.utc)
    d = n.date()
    tomorrow = datetime.combine(date.fromordinal(d.toordinal() + 1), datetime.min.time(), timezone.utc)
    monday = datetime.combine(date.fromordinal(d.toordinal() + 7 - d.weekday()), datetime.min.time(), timezone.utc)
    return {"daily": int(tomorrow.timestamp()), "weekly": int(monday.timestamp())}
