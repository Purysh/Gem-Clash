"""Six original heroes. Every ability costs the same energy (rules.ability_cost)
and is resolved by the server from the match RNG. No hero is stronger because
it costs more: balance is tracked by scripts/simulate.py.
"""
from __future__ import annotations

from dataclasses import dataclass

from .board import BOMB, PRISM, ROCKET_H, ROCKET_V, Board, Piece, Resolution, Step
from .rng import Rng

# colour indices
RED, BLUE, YELLOW, GREEN, PURPLE = 0, 1, 2, 3, 4


@dataclass(frozen=True)
class Hero:
    id: str
    name: str
    color: int  # affinity colour (-1: King, charged by cascades and specials)
    ability: str
    ability_name: str
    description: str


HEROES: dict[str, Hero] = {
    h.id: h
    for h in [
        Hero("inferno", "Inferno", RED, "firestorm", "Полум'я",
             "Підриває дві Бомби у випадкових місцях."),
        Hero("frost", "Frost", BLUE, "ice_cross", "Мороз",
             "Очищає рядок і стовпець, де найбільше ананасів."),
        Hero("volt", "Volt", YELLOW, "chain_lightning", "Розряд",
             "Запускає 2 Ножі або Кинжали з випадкових фруктів."),
        Hero("forest", "Forest", GREEN, "bloom", "Листопад",
             "Перетворює 8 випадкових фруктів на кавуни."),
        Hero("cosmos", "Cosmos", PURPLE, "singularity", "Чорна діра",
             "Ставить на поле Блискавку: поміняй її з фруктом, щоб знищити всі такі фрукти."),
        Hero("king", "King", -1, "royal_decree", "Золотий дощ",
             "Дає +1 хід і ставить на поле Бомбу. Заряджається каскадами і спецфруктами."),
    ]
}


def energy_gain(hero: Hero, res: Resolution, rules=None) -> int:
    if hero.color >= 0:
        # Cosmos' charge rate is a rule (rules 1.2.0: 2 energy per 3 plums)
        num, den = (rules.cosmos_energy_num, rules.cosmos_energy_den) if hero.id == "cosmos" and rules else \
            ((2, 3) if hero.id == "cosmos" else (1, 1))
        return (res.destroyed_by_color.get(hero.color, 0) * num + den - 1) // den
    # King: cascades after the first step + every special triggered
    cascades = max(0, len([s for s in res.steps if s.kind != "shuffle"]) - 1)
    return 3 * cascades + (rules.king_special_energy if rules else 2) * res.specials_triggered


def _normal_cells(board: Board) -> list:
    return [x for x in board.all_cells() if (p := board.at(x)) and not p.special and p.color >= 0]


def apply_ability(hero: Hero, board: Board, rng: Rng, rules=None) -> tuple[Resolution, int]:
    """Resolve an ability. Returns (resolution, extra_moves_granted)."""
    if hero.ability == "royal_decree":
        cell = rng.sample(_normal_cells(board), 1)[0]
        p = Piece(board.grid[cell[0]][cell[1]].color, BOMB)
        board.grid[cell[0]][cell[1]] = p
        step = Step("convert", converted=[(cell[0], cell[1], p)], board=board.snapshot())
        res = Resolution(steps=[step])
        return res, 1

    step = Step("ability")
    if hero.ability == "firestorm":
        # one bomb detonates now, a second one is left on the board for later
        cells = rng.sample(_normal_cells(board), 2)
        for i, (r, c) in enumerate(cells):
            p = Piece(board.grid[r][c].color, BOMB)
            board.grid[r][c] = p
            step.converted.append((r, c, p))
        step.cleared, step.triggered = board.detonate(cells[:rules.firestorm_detonate if rules else 1])
    elif hero.ability == "ice_cross":
        n = board.n
        rows = [sum(1 for c in range(n) if (p := board.grid[r][c]) and p.color == BLUE) for r in range(n)]
        cols = [sum(1 for r in range(n) if (p := board.grid[r][c]) and p.color == BLUE) for c in range(n)]
        br = max(range(n), key=lambda i: (rows[i], -i))
        bc = max(range(n), key=lambda i: (cols[i], -i))
        cells = [(br, k) for k in range(n)] + [(k, bc) for k in range(n)]
        step.cleared, step.triggered = board.detonate(cells)
    elif hero.ability == "chain_lightning":
        cells = rng.sample(_normal_cells(board), 2)
        for r, c in cells:
            sp = ROCKET_H if rng.randint(2) == 0 else ROCKET_V
            p = Piece(board.grid[r][c].color, sp)
            board.grid[r][c] = p
            step.converted.append((r, c, p))
        step.cleared, step.triggered = board.detonate(cells)
    elif hero.ability == "bloom":
        candidates = [x for x in _normal_cells(board) if board.at(x).color != GREEN]
        for r, c in rng.sample(candidates, rules.bloom_count if rules else 7):
            p = Piece(GREEN)
            board.grid[r][c] = p
            step.converted.append((r, c, p))
        step.kind = "convert"
        step.board = board.snapshot()
        res = board.resolve(rng, None, [])
        res.steps.insert(0, step)
        if not res.steps[1:]:
            # nothing matched: still make sure the board is playable
            if board.find_clusters() or not board.has_valid_move():
                board.shuffle(rng)
                res.shuffled = True
                res.steps.append(Step("shuffle", board=board.snapshot()))
        return res, 0
    elif hero.ability == "singularity":
        # places a prism on the board; the player decides where to use it
        cell = rng.sample(_normal_cells(board), 1)[0]
        p = Piece(-1, PRISM)
        board.grid[cell[0]][cell[1]] = p
        step = Step("convert", converted=[(cell[0], cell[1], p)], board=board.snapshot())
        return Resolution(steps=[step]), 0
    else:  # pragma: no cover
        raise ValueError(hero.ability)
    return board.resolve(rng, step, []), 0
