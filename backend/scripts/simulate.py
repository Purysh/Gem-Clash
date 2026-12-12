"""Balance simulation: bot vs bot for every hero pair, both seat orders.

Usage: python -m scripts.simulate --games 40 --difficulty hard
Reports hero win rates, first-player advantage, average score and match length.
"""
from __future__ import annotations

import argparse
import itertools
import json
import statistics

from engine import DEFAULT_RULES, Match
from engine.bot import choose_command
from engine.heroes import HEROES
from engine.rng import Rng


def run(games: int, difficulty: str, rules=DEFAULT_RULES) -> dict:
    wins = {h: 0 for h in HEROES}
    played = {h: 0 for h in HEROES}
    first_wins = draws = total = 0
    scores, swaps, abilities, extra_rounds, shuffles = [], [], [], 0, 0
    seed = 1
    for h0, h1 in itertools.permutations(HEROES, 2):
        for _ in range(games):
            m = Match(rules, seed, [h0, h1])
            bots = [Rng(seed * 7 + 1), Rng(seed * 7 + 2)]
            seed += 1
            while not m.finished:
                p = m.turn_player
                ev = m.apply(choose_command(m, p, difficulty, bots[p]))
                shuffles += bool(ev.get("shuffled"))
            total += 1
            played[h0] += 1
            played[h1] += 1
            if m.winner is None:
                draws += 1
            else:
                wins[m.heroes[m.winner]] += 1
                first_wins += m.winner == m.first_player
            extra_rounds += m.extra_rounds_played
            scores += [p.score for p in m.players]
            swaps.append(sum(1 for c in m.commands if c.type == "swap"))
            abilities.append(sum(1 for c in m.commands if c.type == "ability"))
    return {
        "rules_version": rules.version, "rules_digest": rules.digest(), "difficulty": difficulty,
        "matches": total,
        "hero_win_rate": {h: round(wins[h] / played[h], 3) for h in HEROES},
        "first_player_win_rate": round(first_wins / max(1, total - draws), 3),
        "draw_rate": round(draws / total, 4),
        "extra_round_rate": round(extra_rounds / total, 4),
        "avg_score": round(statistics.mean(scores), 1),
        "avg_swaps_per_match": round(statistics.mean(swaps), 2),
        "avg_abilities_per_match": round(statistics.mean(abilities), 2),
        "shuffles_per_match": round(shuffles / total, 3),
    }


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--games", type=int, default=20)
    ap.add_argument("--difficulty", default="hard")
    a = ap.parse_args()
    print(json.dumps(run(a.games, a.difficulty), indent=2, ensure_ascii=False))
