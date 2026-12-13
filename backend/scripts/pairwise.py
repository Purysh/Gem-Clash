"""Pairwise strike balance: every strike against every other, both seat orders.

Usage: python -m scripts.pairwise --games 100 --difficulty hard
Prints the win-rate matrix (row beats column), per-strike totals, how many points
one strike brings on average and how often it is charged at all.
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
    hs = sorted(HEROES)
    w = {a: {b: 0.0 for b in hs} for a in hs}
    n = {a: {b: 0 for b in hs} for a in hs}
    gain = {h: [] for h in hs}
    used = {h: 0 for h in hs}
    seats = {h: 0 for h in hs}
    first_wins = decided = 0
    seed = 1
    for h0, h1 in itertools.product(hs, hs):
        for _ in range(games):
            m = Match(rules, seed, [h0, h1])
            bots = [Rng(seed * 7 + 1), Rng(seed * 7 + 2)]
            seed += 1
            while not m.finished:
                p = m.turn_player
                cmd = choose_command(m, p, difficulty, bots[p])
                before = m.players[p].score
                m.apply(cmd)
                if cmd.type == "ability":
                    gain[m.heroes[p]].append(m.players[p].score - before)
                    used[m.heroes[p]] += 1
            seats[h0] += 1
            seats[h1] += 1
            n[h0][h1] += 1
            n[h1][h0] += 1
            if m.winner is None:
                w[h0][h1] += 0.5
                w[h1][h0] += 0.5
            else:
                a, b = m.heroes[m.winner], m.heroes[1 - m.winner]
                w[a][b] += 1
                decided += 1
                first_wins += m.winner == m.first_player
    return {
        "rules_version": rules.version, "difficulty": difficulty, "games_per_ordered_pair": games,
        "matrix_row_beats_col": {a: {b: round(w[a][b] / n[a][b], 3) for b in hs if b != a} for a in hs},
        "total_win_rate": {a: round(sum(w[a][b] for b in hs if b != a) / sum(n[a][b] for b in hs if b != a), 3) for a in hs},
        "avg_points_per_strike": {h: round(statistics.mean(gain[h]), 1) if gain[h] else None for h in hs},
        "strikes_per_match_seat": {h: round(used[h] / seats[h], 2) for h in hs},
        "first_player_win_rate": round(first_wins / max(1, decided), 3),
    }


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--games", type=int, default=50)
    ap.add_argument("--difficulty", default="hard")
    a = ap.parse_args()
    print(json.dumps(run(a.games, a.difficulty), indent=1, ensure_ascii=False))
