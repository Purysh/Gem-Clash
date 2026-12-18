"""Training bot. It only sees the current board (never future spawns), so it
cannot exploit the RNG. Bots are always labelled as bots to players.
"""
from __future__ import annotations

from .board import Board, Step
from .match import Command, Match
from .rng import Rng

DIFFICULTIES = ("easy", "normal", "hard")


def _immediate_value(board: Board, a, b) -> float:
    """Value of the first clear only, no gravity, no RNG."""
    tmp = board.copy()
    pa, pb = tmp.at(a), tmp.at(b)
    if pa.special and pb.special:
        cells, conv = tmp.combo_area(a, b)
        for (r, c), p in conv:
            tmp.grid[r][c] = p
        cleared, trig = tmp.detonate(cells, consumed=[a, b])
        return len(cleared) + 3 * len(trig) + 10
    if "prism" in (pa.special, pb.special):
        other = pb if pa.special == "prism" else pa
        targets = [x for x in tmp.all_cells() if (p := tmp.at(x)) and p.color == other.color]
        cleared, trig = tmp.detonate(targets, consumed=[a if pa.special == "prism" else b])
        return len(cleared) + 3 * len(trig) + 6
    tmp.grid[a[0]][a[1]], tmp.grid[b[0]][b[1]] = pb, pa
    if tmp.rules.special_tap and (pa.special or pb.special):
        cleared, trig = tmp.detonate([b if pa.special else a])
        return len(cleared) + 3 * len(trig)
    clusters = tmp.find_clusters()
    step: Step = tmp._resolve_clusters(clusters, [b, a])
    bonus = sum(4 for _, _, p in step.created) + sum(2 for c in step.clusters if c >= 4)
    return len(step.cleared) + 3 * len(step.triggered) + bonus


def choose_command(match: Match, player: int, difficulty: str, bot_rng: Rng) -> Command:
    """bot_rng is separate from the match RNG so bot choices never shift spawns."""
    p = match.players[player]
    if not match.ability_used and p.energy >= match.rules.cost_for(p.hero) and difficulty != "easy":
        return Command("ability", player)
    if match.rules.perks and difficulty != "easy" and "hammer" not in p.perks_used:
        # the rolling pin is free: the bot spends it on the first special fruit it sees
        for cell in match.board.all_cells():
            if match.board.at(cell).special:
                return Command("hammer", player, cell)
    moves = match.board.valid_moves()
    if not moves:  # cannot happen: the engine shuffles dead boards
        return Command("timeout", player)
    if difficulty == "easy" or (difficulty == "normal" and bot_rng.randint(4) == 0):
        a, b = moves[bot_rng.randint(len(moves))]
        return Command("swap", player, a, b)
    scored = [(_immediate_value(match.board, a, b), i) for i, (a, b) in enumerate(moves)]
    best = max(s for s, _ in scored)
    top = [i for s, i in scored if s == best]
    a, b = moves[top[bot_rng.randint(len(top))]]
    return Command("swap", player, a, b)


def choose_human(match: Match, player: int, skill: float, bot_rng: Rng) -> Command:
    """An opponent that plays like a person of the given skill (0..1): it sees good moves, but not
    always the best one, sometimes holds its charged strike for a turn and rarely spends the rolling pin."""
    p = match.players[player]
    pct = lambda: bot_rng.randint(1000) / 1000  # noqa: E731
    if not match.ability_used and p.energy >= match.rules.cost_for(p.hero) and pct() < 0.35 + 0.6 * skill:
        return Command("ability", player)
    if match.rules.perks and "hammer" not in p.perks_used and pct() < 0.06 + 0.12 * skill:
        specials = [c for c in match.board.all_cells() if match.board.at(c).special]
        if specials:
            return Command("hammer", player, specials[bot_rng.randint(len(specials))])
    moves = match.board.valid_moves()
    if not moves:
        return Command("timeout", player)
    if pct() < 0.1 * (1 - skill):  # a plain miss: just some move that works
        a, b = moves[bot_rng.randint(len(moves))]
        return Command("swap", player, a, b)
    scored = sorted(((_immediate_value(match.board, a, b), bot_rng.randint(1 << 30), i)
                     for i, (a, b) in enumerate(moves)), reverse=True)
    if pct() < skill:
        pick = scored[0]
    else:  # a decent move, not the best: one of the good ones it noticed
        k = min(len(scored), 2 + int((1 - skill) * 8))
        pick = scored[bot_rng.randint(k)]
    a, b = moves[pick[2]]
    return Command("swap", player, a, b)
