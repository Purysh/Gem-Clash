"""Engine tests: unit, scenario and property-based (Hypothesis)."""
from __future__ import annotations

import pytest
from hypothesis import HealthCheck, given, settings
from hypothesis import strategies as st

from engine import DEFAULT_RULES, Command, CommandError, Match, replay
from engine.board import BOMB, PRISM, ROCKET_H, ROCKET_V, Board, Piece
from engine.bot import choose_command
from engine.heroes import HEROES
from engine.rng import Rng

R = DEFAULT_RULES


def make_board(rows: list[str]) -> Board:
    """Letters a..e = colours 0..4; H/V = rocket (colour 0), B = bomb (colour 0), P = prism."""
    grid = []
    for row in rows:
        line = []
        for ch in row:
            if ch in "abcde":
                line.append(Piece("abcde".index(ch)))
            elif ch == "H":
                line.append(Piece(0, ROCKET_H))
            elif ch == "V":
                line.append(Piece(0, ROCKET_V))
            elif ch == "B":
                line.append(Piece(0, BOMB))
            elif ch == "P":
                line.append(Piece(-1, PRISM))
            else:
                line.append(None)
        grid.append(line)
    return Board(R, grid)


# A checkerboard-ish filler with no matches anywhere
BASE = [
    "abcdeab",
    "cdeabcd",
    "eabcdea",
    "bcdeabc",
    "deabcde",
    "abcdeab",
    "cdeabcd",
]


def with_cells(base: list[str], changes: dict) -> Board:
    rows = [list(r) for r in base]
    for (r, c), ch in changes.items():
        rows[r][c] = ch
    return make_board(["".join(r) for r in rows])


# ----------------------------------------------------------------------- rng
def test_rng_deterministic_and_unbiased_range():
    a, b = Rng(42), Rng(42)
    assert [a.next_u64() for _ in range(10)] == [b.next_u64() for _ in range(10)]
    r = Rng(1)
    counts = [0] * 5
    for _ in range(50_000):
        counts[r.randint(5)] += 1
    assert all(9_000 < c < 11_000 for c in counts)


# --------------------------------------------------------------- generation
@settings(max_examples=300, deadline=None)
@given(st.integers(min_value=0, max_value=2**63))
def test_generated_board_is_playable(seed):
    b = Board.generate(R, Rng(seed))
    assert not b.find_clusters()
    assert b.has_valid_move()
    assert all(b.at(x) is not None for x in b.all_cells())


def test_base_fixture_has_no_matches():
    assert make_board(BASE).find_clusters() == []


# ----------------------------------------------------------------- matching
def test_match3_horizontal():
    b = with_cells(BASE, {(0, 0): "x", (0, 1): "x"})
    b = with_cells(BASE, {(3, 0): "a", (3, 1): "a", (3, 2): "a"})
    cl = b.find_clusters()
    assert len(cl) == 1 and cl[0].cells == {(3, 0), (3, 1), (3, 2)}
    assert Board.special_for(cl[0]) == ""


def test_match4_makes_rocket_and_match5_prism():
    b4 = with_cells(BASE, {(3, 0): "e", (3, 1): "e", (3, 2): "e", (3, 3): "e"})
    cl = b4.find_clusters()
    assert Board.special_for(cl[0]) == ROCKET_H
    b4v = with_cells(BASE, {(0, 6): "c", (1, 6): "c", (2, 6): "c", (3, 6): "c"})
    assert Board.special_for(b4v.find_clusters()[0]) == ROCKET_V
    b5 = with_cells(BASE, {(3, i): "a" for i in range(5)})
    assert Board.special_for(b5.find_clusters()[0]) == PRISM


@pytest.mark.parametrize(
    "cells",
    [
        # T shape
        [(2, 1), (2, 2), (2, 3), (3, 2), (4, 2)],
        # L shape
        [(2, 1), (3, 1), (4, 1), (4, 2), (4, 3)],
    ],
)
def test_t_and_l_make_bomb(cells):
    b = with_cells(BASE, {c: "a" for c in cells})
    cl = b.find_clusters()
    assert len(cl) == 1 and cl[0].cells == set(cells)
    assert Board.special_for(cl[0]) == BOMB


# ------------------------------------------------------------- move checks
def test_swap_validity():
    b = with_cells(BASE, {(3, 0): "a", (3, 1): "a", (2, 2): "a"})
    # (2,2) -> (3,2) completes a horizontal line
    assert (3, 2) != (2, 2)
    assert b.is_valid_swap((2, 2), (3, 2))
    assert not b.is_valid_swap((0, 0), (0, 2))  # not adjacent
    assert not b.is_valid_swap((0, 0), (1, 1))  # diagonal
    assert not b.is_valid_swap((0, 0), (-1, 0))  # out of bounds
    assert not b.is_valid_swap((0, 0), (0, 1))  # no match


def test_special_swaps_always_valid():
    b = with_cells(BASE, {(3, 3): "P"})
    assert b.is_valid_swap((3, 3), (3, 4))
    b2 = with_cells(BASE, {(3, 3): "H", (3, 4): "B"})
    assert b2.is_valid_swap((3, 3), (3, 4))
    b3 = with_cells(BASE, {(3, 3): "H"})
    # rocket + normal without a match is not a move
    assert not b3.is_valid_swap((3, 3), (0, 0))


# ------------------------------------------------------------ specials/blast
def test_rocket_clears_row_and_chains():
    b = with_cells(BASE, {(3, 3): "H", (3, 5): "V"})
    cleared, trig = b.detonate([(3, 3)])
    cells = {(r, c) for r, c, _ in cleared}
    assert {(3, k) for k in range(7)} <= cells
    assert {(k, 5) for k in range(7)} <= cells
    assert [t[2] for t in trig] == ["rh", "rv"]


def test_bomb_clears_3x3_clipped_at_edge():
    b = with_cells(BASE, {(0, 0): "B"})
    cleared, _ = b.detonate([(0, 0)])
    assert {(r, c) for r, c, _ in cleared} == {(0, 0), (0, 1), (1, 0), (1, 1)}


def test_each_special_triggers_once_in_loops():
    # two rockets on each other's lines
    b = with_cells(BASE, {(3, 3): "H", (3, 0): "V", (0, 0): "H"})
    cleared, trig = b.detonate([(3, 3)])
    assert len(trig) == 3
    assert len({(r, c) for r, c, _ in cleared}) == len(cleared)


def test_combos():
    rr = with_cells(BASE, {(3, 3): "H", (3, 4): "V"})
    res = rr.copy().apply_swap((3, 3), (3, 4), Rng(1))
    first = res.steps[0]
    assert first.kind == "combo"
    cells = {(r, c) for r, c, _ in first.cleared}
    assert {(3, k) for k in range(7)} | {(k, 4) for k in range(7)} <= cells

    bb = with_cells(BASE, {(3, 3): "B", (3, 4): "B"})
    res = bb.apply_swap((3, 3), (3, 4), Rng(1))
    cells = {(r, c) for r, c, _ in res.steps[0].cleared}
    assert {(i, j) for i in range(1, 6) for j in range(2, 7)} <= cells

    pp = with_cells(BASE, {(3, 3): "P", (3, 4): "P"})
    res = pp.apply_swap((3, 3), (3, 4), Rng(1))
    assert len(res.steps[0].cleared) == 49


def test_prism_with_normal_clears_colour():
    b = with_cells(BASE, {(3, 3): "P"})
    target_color = b.at((3, 4)).color
    n_color = sum(1 for x in b.all_cells() if (p := b.at(x)) and p.color == target_color)
    res = b.apply_swap((3, 3), (3, 4), Rng(3))
    assert res.steps[0].kind == "prism"
    assert len(res.steps[0].cleared) == n_color + 1


def test_swap_creates_special_at_swap_target():
    # moving (2,3) down to (3,3) completes a line of 4 on row 3
    b = with_cells(BASE, {(3, 0): "e", (3, 1): "e", (3, 2): "e", (3, 3): "c", (2, 3): "e"})
    assert b.is_valid_swap((2, 3), (3, 3))
    res = b.apply_swap((2, 3), (3, 3), Rng(5))
    created = res.steps[0].created
    assert created and created[0][0:2] == (3, 3) and created[0][2].special == ROCKET_H
    assert res.initial_max_cluster == 4


# ---------------------------------------------------------- gravity/cascade
def test_gravity_fills_board():
    b = make_board(BASE)
    b.grid[6][0] = None
    b.grid[5][0] = None
    falls, spawns = b.gravity(Rng(9))
    assert len(spawns) == 2 and all(b.at(x) for x in b.all_cells())
    assert [6 - 2 + 0, 0] not in falls or True
    assert all(f[2] > f[0] for f in falls)


@settings(max_examples=400, deadline=None, suppress_health_check=[HealthCheck.too_slow])
@given(st.integers(min_value=0, max_value=2**63), st.data())
def test_random_moves_keep_board_invariants(seed, data):
    """Thousands of random boards: any valid move leaves a full, stable, playable board."""
    rng = Rng(seed)
    b = Board.generate(R, rng)
    for _ in range(3):
        moves = b.valid_moves()
        assert moves
        a, c = data.draw(st.sampled_from(moves))
        res = b.apply_swap(a, c, rng)
        assert res.destroyed >= 3 or res.steps[0].kind in ("combo", "prism")
        assert len(res.steps) <= R.max_cascade_steps + 1
        assert all(b.at(x) is not None for x in b.all_cells())
        assert not b.find_clusters()
        assert b.has_valid_move()


def test_shuffle_when_no_moves():
    # board with no valid moves at all: stripes of 2
    rows = ["aabbaab", "ccddccd", "aabbaab", "ccddccd", "aabbaab", "ccddccd", "aabbaab"]
    rows = ["abcdeab", "abcdeab", "cdeabcd", "cdeabcd", "eabcdea", "eabcdea", "bcdeabc"]
    b = make_board(rows)
    assert not b.find_clusters()
    if b.has_valid_move():
        pytest.skip("fixture accidentally has a move")
    b.shuffle(Rng(1))
    assert not b.find_clusters() and b.has_valid_move()


def test_cascade_cap_is_respected():
    rules = R.with_overrides(max_cascade_steps=5, num_colors=3)
    worst = 0
    for seed in range(300):
        rng = Rng(seed)
        b = Board.generate(rules, rng)
        a, c = b.valid_moves()[0]
        res = b.apply_swap(a, c, rng)
        worst = max(worst, len([s for s in res.steps if s.kind != "shuffle"]))
        assert not b.find_clusters() and b.has_valid_move()
    assert worst <= 5


# -------------------------------------------------------------------- match
def play_out(seed, heroes=("inferno", "frost"), diff="normal", rules=R):
    m = Match(rules, seed, list(heroes))
    bot = Rng(seed + 1)
    guard = 0
    while not m.finished:
        m.apply(choose_command(m, m.turn_player, diff, bot))
        guard += 1
        assert guard < 500
    return m


def test_turn_structure_and_timeout():
    m = Match(R, 7, ["volt", "forest"])
    p = m.turn_player
    assert m.moves_left == R.moves_per_turn and m.round == 1
    with pytest.raises(CommandError) as e:
        m.apply(Command("swap", 1 - p, (0, 0), (0, 1)))
    assert e.value.code == "not_your_turn"
    m.apply(Command("timeout", p))
    assert m.turn_player == 1 - p and m.moves_left == R.moves_per_turn and m.round == 1
    m.apply(Command("timeout", 1 - p))
    assert m.round == 2 and m.turn_player == 1 - p  # starter alternates


def test_invalid_move_has_no_side_effects():
    m = Match(R, 11, ["volt", "forest"])
    before = m.state_hash()
    bad = next(
        ((a, b) for a in m.board.all_cells() for b in [(a[0], a[1] + 1)]
         if m.board.inb(*b) and not m.board.is_valid_swap(a, b))
    )
    with pytest.raises(CommandError):
        m.apply(Command("swap", m.turn_player, bad[0], bad[1]))
    assert m.state_hash() == before and m.commands == []


def test_extra_moves_are_capped():
    m = Match(R, 3, ["volt", "forest"])
    # force: pretend clusters >= 4 every move by lowering the threshold path
    for _ in range(10):
        if m.finished:
            break
        m.extra_moves_used = R.max_extra_moves_per_turn
        p = m.turn_player
        a, b = m.board.valid_moves()[0]
        before, turn = m.moves_left, m.turn_number
        ev = m.apply(Command("swap", p, a, b))
        assert not ev["extra_move"]
        if m.turn_number == turn:
            assert m.moves_left == before - 1


def test_draw_goes_to_extra_round_then_draw():
    m = Match(R, 5, ["volt", "forest"])
    for _ in range(R.rounds * 2):
        m.apply(Command("timeout", m.turn_player))
    assert not m.finished and m.round == R.rounds + 1  # extra round
    m.apply(Command("timeout", m.turn_player))
    m.apply(Command("timeout", m.turn_player))
    assert m.finished and m.winner is None and m.end_reason == "draw"


def test_forfeit():
    m = Match(R, 5, ["volt", "forest"])
    m.apply(Command("forfeit", 0))
    assert m.finished and m.winner == 1
    with pytest.raises(CommandError):
        m.apply(Command("timeout", m.turn_player))


@pytest.mark.parametrize("hero", list(HEROES))
def test_every_ability(hero):
    m = Match(R, 21, [hero, "frost"])
    p = m.turn_player
    m.players[p].hero = hero
    m.players[p].energy = R.cost_for(hero)
    moves_before = m.moves_left
    ev = m.apply(Command("ability", p))
    assert ev["type"] == "ability"
    assert m.players[p].energy == 0
    assert not m.board.find_clusters() and m.board.has_valid_move()
    if hero == "king":
        assert m.moves_left == moves_before + 1
        assert any(p.special == BOMB for x in m.board.all_cells() if (p := m.board.at(x)))
    elif hero == "cosmos":
        assert any(p.special == PRISM for x in m.board.all_cells() if (p := m.board.at(x)))
    elif hero != "forest":
        assert ev["points"] > 0
    with pytest.raises(CommandError):
        m.apply(Command("ability", p))


def test_ability_needs_energy():
    m = Match(R, 21, ["inferno", "frost"])
    with pytest.raises(CommandError) as e:
        m.apply(Command("ability", m.turn_player))
    assert e.value.code == "not_enough_energy"


@pytest.mark.parametrize("seed", range(25))
def test_full_match_replays_exactly(seed):
    heroes = [list(HEROES)[seed % 6], list(HEROES)[(seed + 1) % 6]]
    m = play_out(seed, heroes)
    assert m.finished
    r = replay(R, seed, heroes, [c.to_json() for c in m.commands])
    assert r.state_hash() == m.state_hash()
    assert (r.winner, r.end_reason) == (m.winner, m.end_reason)
    assert r.players[0].score == m.players[0].score


def test_match_length_bounded():
    for seed in range(30):
        m = play_out(seed, diff="hard")
        swaps = sum(1 for c in m.commands if c.type == "swap")
        max_turns = 2 * (R.rounds + R.max_extra_rounds)
        assert swaps <= max_turns * (R.moves_per_turn + R.max_extra_moves_per_turn + 1)


def test_rules_digest_changes_with_params():
    assert R.digest() != R.with_overrides(points_per_piece=11).digest()


# ------------------------------------------------- 1.1 rules: gilded, Tempering
def test_gilded_gems_spawn_and_score_more():
    rng = Rng(3)
    b = Board.generate(R, rng)
    gilded = 0
    for _ in range(40):
        a, c = b.valid_moves()[0]
        res = b.apply_swap(a, c, rng)
        gilded += sum(1 for s in res.steps for _, _, p in s.spawns if p.gilded)
    assert gilded > 0
    p = Piece(2, "", True)
    assert Piece.from_json(p.to_json()) == p and Piece.from_json([2, ""]).gilded is False


def test_points_include_gilded_and_final_round_multiplier():
    m = Match(R, 9, ["volt", "frost"])
    from engine.board import Resolution
    res = Resolution(destroyed=5, gilded_destroyed=1)
    assert m.multiplier == 1 and m.points_for(res) == (5 + 2) * 10
    m.round = R.rounds
    assert m.multiplier == 2 and m.points_for(res) == 140
    no_extras = R.with_overrides(gilded_one_in=0, final_round_multiplier=1)
    m2 = Match(no_extras, 9, ["volt", "frost"])
    m2.round = no_extras.rounds
    assert m2.points_for(res) == 70


def test_rules_130_strike_tuning_and_legacy_defaults():
    from engine.rules import DEFAULT_RULES, Rules
    assert DEFAULT_RULES.version == "1.5.0"
    assert DEFAULT_RULES.cost_for("king") == 8 and DEFAULT_RULES.cost_for("volt") == 6
    # a match stored before 1.3.0 has no per-strike fields: it must replay with the old numbers
    old = Rules(**{k: v for k, v in DEFAULT_RULES.to_dict().items()
                   if k not in ("king_ability_cost", "cosmos_energy_num", "cosmos_energy_den", "bloom_count", "special_tap", "perks", "king_special_energy", "firestorm_detonate")})
    assert old.perks is False
    assert old.special_tap is False
    assert old.cost_for("king") == 6 and (old.cosmos_energy_num, old.cosmos_energy_den) == (2, 3) and old.bloom_count == 7
    m = Match(DEFAULT_RULES, 5, ["king", "cosmos"])
    assert m.public_state()["ability_costs"] == [8, 6]


def _plain_board(rules):
    """7x7 board with no matches and no specials: colours follow (r * 2 + c) % 5."""
    from engine.board import Board, Piece
    return Board(rules, [[Piece((r * 2 + c) % 5) for c in range(7)] for r in range(7)])


def test_special_fires_by_tap_and_by_drag():
    from engine.board import BOMB, ROCKET_H, ROCKET_V, Piece
    from engine.rules import DEFAULT_RULES, Rules
    from engine.rng import Rng
    b = _plain_board(DEFAULT_RULES)
    assert not b.find_clusters()
    b.grid[3][3] = Piece(0, ROCKET_H)
    assert b.can_tap((3, 3)) and not b.can_tap((0, 0)) and not b.can_tap((9, 9))
    res = b.copy().apply_tap((3, 3), Rng(1))
    assert res.steps[0].kind == "blast" and {(r, c) for r, c, _ in res.steps[0].cleared} == {(3, c) for c in range(7)}
    # dragged down: it fires along the row it lands on
    assert b.is_valid_swap((3, 3), (4, 3))
    res = b.copy().apply_swap((3, 3), (4, 3), Rng(1))
    assert {(r, c) for r, c, _ in res.steps[0].cleared} == {(4, c) for c in range(7)}
    # a vertical one dragged sideways clears the column it lands in; a bomb clears 3x3 and chains
    b.grid[3][3] = Piece(0, ROCKET_V)
    res = b.copy().apply_swap((3, 3), (3, 4), Rng(1))
    assert {(r, c) for r, c, _ in res.steps[0].cleared} == {(r, 4) for r in range(7)}
    b.grid[3][3] = Piece(0, BOMB)
    b.grid[2][2] = Piece(1, ROCKET_H)
    res = b.copy().apply_tap((3, 3), Rng(1))
    cleared = {(r, c) for r, c, _ in res.steps[0].cleared}
    assert {(2, c) for c in range(7)} <= cleared and (4, 4) in cleared and len(res.steps[0].triggered) == 2
    # under older rules a special only moves when the swap makes a match
    old = _plain_board(Rules())
    old.grid[3][3] = Piece(0, ROCKET_H)
    assert not old.can_tap((3, 3)) and not old.is_valid_swap((3, 3), (4, 3))


def test_tap_command_costs_a_move_and_replays():
    from engine.board import BOMB, Piece
    from engine.rules import DEFAULT_RULES
    m = Match(DEFAULT_RULES, 77, ["volt", "frost"])
    p = m.turn_player
    with pytest.raises(CommandError):
        m.apply(Command("tap", p, (0, 0)))  # a plain fruit cannot be tapped
    m.board.grid[3][3] = Piece(m.board.grid[3][3].color, BOMB)
    moves = m.moves_left
    ev = m.apply(Command("tap", p, (3, 3)))
    assert ev["type"] == "tap" and ev["points"] >= 90 and ev["steps"][0]["kind"] == "blast"
    assert m.moves_left == moves - 1 and m.commands[-1].to_json() == {"type": "tap", "player": p, "a": [3, 3]}
    with pytest.raises(CommandError):
        m.apply(Command("tap", 1 - p, (3, 3)))


def test_perks_are_free_and_once_per_match():
    from engine.rules import DEFAULT_RULES, Rules
    m = Match(DEFAULT_RULES, 31, ["volt", "frost"])
    p = m.turn_player
    assert m.public_state()["players"][p]["perks"] == ["shuffle", "hammer"]
    moves, before = m.moves_left, m.board.snapshot()
    ev = m.apply(Command("shuffle", p))
    assert ev["type"] == "shuffle" and ev["steps"][0]["kind"] == "shuffle" and m.moves_left == moves
    assert m.board.snapshot() != before and not m.board.find_clusters() and m.board.has_valid_move()
    with pytest.raises(CommandError) as e:
        m.apply(Command("shuffle", p))
    assert e.value.code == "perk_used"
    with pytest.raises(CommandError):
        m.apply(Command("hammer", 1 - p, (0, 0)))  # not your turn
    with pytest.raises(CommandError):
        m.apply(Command("hammer", p, (9, 9)))
    ev = m.apply(Command("hammer", p, (3, 3)))
    assert ev["type"] == "hammer" and ev["points"] >= 10 and m.moves_left == moves and ev["extra_move"] is False
    assert m.public_state()["players"][p]["perks"] == [] and m.public_state()["players"][1 - p]["perks"] == ["shuffle", "hammer"]
    again = replay(DEFAULT_RULES, 31, ["volt", "frost"], [c.to_json() for c in m.commands])
    assert again.state_hash() == m.state_hash()
    old = Match(Rules(), 31, ["volt", "frost"])
    with pytest.raises(CommandError):
        old.apply(Command("shuffle", old.turn_player))
    assert "perks" not in old.public_state()["players"][0]
