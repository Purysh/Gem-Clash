"""Build scripted demo moves with the REAL engine, for the animation showcase (frontend/showcase.html, dev only).

python -m scripts.showcase ../frontend/showcase.json
Each scene: a crafted board, one swap, and the exact steps the server would send.
"""
import json
import sys

from engine.board import BOMB, PRISM, ROCKET_H, ROCKET_V, Board, Piece
from engine.rng import Rng
from engine.rules import DEFAULT_RULES as R

X = 1  # pineapple shows the fruit change best; scenes rotate colours below


def scene(title, sub, setup, a, b, colour, want=None, seed=11):
    for s in range(seed, seed + 400):
        board = Board.generate(R, Rng(s))
        for (r, c), (col, sp) in setup(colour).items():
            board.grid[r][c] = Piece(col, sp)
        if board.find_clusters() or not board.is_valid_swap(a, b):
            continue
        snap = board.snapshot()
        res = board.apply_swap(a, b, Rng(s * 7 + 1))
        made = [p.special for _, _, p in res.steps[0].created]
        if want is not None and made[:1] != [want]:
            continue
        return {"title": title, "sub": sub, "board": snap, "a": list(a), "b": list(b),
                "steps": [st.to_json() for st in res.steps], "points": res.destroyed * 10}
    raise SystemExit(f"no board for {title}")


def row(cells, x, sp=""):
    return {cell: (x, sp) for cell in cells}


SCENES = [
    ("3 в ряд", "Розріз упоперек: верх підстрибує, низ падає", lambda x: {**row([(3, 0), (3, 1), (2, 2)], x)}, (2, 2), (3, 2), 0),
    ("3 у стовпчик", "Розріз згори донизу: половинки розлітаються", lambda x: {**row([(0, 3), (1, 3), (2, 2)], x)}, (2, 2), (2, 3), 4),
    ("4 в ряд → Ракета", "Чотири в ряд дають Ракету і 3-й хід", lambda x: {**row([(3, 0), (3, 1), (3, 3), (2, 2)], x)}, (2, 2), (3, 2), 1, ROCKET_H),
    ("Кут або Т → Бомба", "Фрукти буквою Г чи Т дають Бомбу", lambda x: {**row([(3, 0), (3, 1), (4, 2), (5, 2), (2, 2)], x)}, (2, 2), (3, 2), 2, BOMB),
    ("5 в ряд → Райдужне ядро", "П'ять у ряд дають Райдужне ядро", lambda x: {**row([(3, 0), (3, 1), (3, 3), (3, 4), (2, 2)], x)}, (2, 2), (3, 2), 3, PRISM),
    ("Ракета летить", "Ракета в збігу очищає весь ряд", lambda x: {(3, 0): (x, ROCKET_H), **row([(3, 1), (2, 2)], x)}, (2, 2), (3, 2), 4),
    ("Ракета вниз", "Вертикальна Ракета очищає стовпець", lambda x: {(3, 0): (x, ROCKET_V), **row([(3, 1), (2, 2)], x)}, (2, 2), (3, 2), 0),
    ("Бомба вибухає", "Бомба в збігу підриває все довкола", lambda x: {(3, 0): (x, BOMB), **row([(3, 1), (2, 2)], x)}, (2, 2), (3, 2), 1),
    ("Ядро + фрукт", "Знищує всі фрукти цього виду", lambda x: {(3, 2): (-1, PRISM), (3, 3): (x, "")}, (3, 2), (3, 3), 2),
    ("Ракета + Ракета", "Хрест: ряд і стовпець", lambda x: {(3, 2): (x, ROCKET_H), (3, 3): ((x + 1) % 5, ROCKET_V)}, (3, 2), (3, 3), 3),
    ("Ракета + Бомба", "Три ряди і три стовпці", lambda x: {(3, 2): (x, ROCKET_H), (3, 3): ((x + 1) % 5, BOMB)}, (3, 2), (3, 3), 4),
    ("Бомба + Бомба", "Великий вибух 5×5", lambda x: {(3, 2): (x, BOMB), (3, 3): ((x + 1) % 5, BOMB)}, (3, 2), (3, 3), 0),
    ("Ядро + Ракета", "Усі такі фрукти стають Ракетами", lambda x: {(3, 2): (-1, PRISM), (3, 3): (x, ROCKET_H)}, (3, 2), (3, 3), 1),
    ("Ядро + Бомба", "Усі такі фрукти стають Бомбами", lambda x: {(3, 2): (-1, PRISM), (3, 3): (x, BOMB)}, (3, 2), (3, 3), 2),
    ("Ядро + Ядро", "Очищає все поле", lambda x: {(3, 2): (-1, PRISM), (3, 3): (-1, PRISM)}, (3, 2), (3, 3), 3),
]

if __name__ == "__main__":
    out = [scene(*sc) for sc in SCENES]
    with open(sys.argv[1], "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False)
    for sc in out:
        print(sc["title"], len(sc["steps"]), "steps", sc["steps"][0]["kind"], sc["steps"][0]["triggered"][:2], sc["steps"][0]["created"][:1])
