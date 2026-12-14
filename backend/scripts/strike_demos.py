"""Short strike demos for the «Удари» tab, resolved by the REAL engine with the current rules, so the tab shows
exactly what the strike does in a battle (frontend/src/game/strikeDemos.json, played by game/StrikeDemo.tsx).

python -m scripts.strike_demos ../frontend/src/game/strikeDemos.json
Each strike gets a few boards. A demo is the board, the strike's own event and, where the strike only places a
special (Чорна діра, Золотий дощ), a second event that uses it: the Lightning is swapped with a fruit, the Bomb is tapped.
"""
import json
import sys

from engine.board import Board
from engine.heroes import HEROES, apply_ability
from engine.rng import Rng
from engine.rules import DEFAULT_RULES as R

SKILLS = ["volt", "inferno", "frost", "forest", "cosmos", "king"]
PER_SKILL = 3


def lean(steps):
    """Steps as the server sends them, cut to the first few cascades: a demo is a glance, not a whole move."""
    return [st.to_json() for st in steps[:3]]


def demo(hero_id, seed):
    h = HEROES[hero_id]
    board = Board.generate(R, Rng(seed))
    snap = board.snapshot()
    res, extra = apply_ability(h, board, Rng(seed * 3 + 1), R)
    if len(res.steps) > 3 or res.shuffled:
        return None
    events = [{"type": "ability", "steps": lean(res.steps), "points": res.destroyed * 10, "extra": extra}]
    if hero_id in ("cosmos", "king"):
        placed = res.steps[0].converted[0]
        cell = (placed[0], placed[1])
        if hero_id == "king":
            use = board.apply_tap(cell, Rng(seed * 5 + 2))
            ev = {"type": "tap", "a": list(cell)}
        else:
            nb = next(((cell[0] + dr, cell[1] + dc) for dr, dc in ((0, 1), (1, 0), (0, -1), (-1, 0))
                       if board.inb(cell[0] + dr, cell[1] + dc) and not board.at((cell[0] + dr, cell[1] + dc)).special), None)
            if nb is None:
                return None
            use = board.apply_swap(cell, nb, Rng(seed * 5 + 2))
            ev = {"type": "swap", "a": list(cell), "b": list(nb)}
        if len(use.steps) > 3 or use.shuffled:
            return None
        events.append({**ev, "steps": lean(use.steps), "points": use.destroyed * 10})
    # the board must end as the last shown step says, so cut cascades leave no visible jump
    return {"board": snap, "events": events}


if __name__ == "__main__":
    out = {}
    for sk in SKILLS:
        found, seed = [], 3
        while len(found) < PER_SKILL and seed < 4000:
            d = demo(sk, seed)
            if d:
                found.append(d)
            seed += 7
        assert len(found) == PER_SKILL, sk
        out[sk] = found
    with open(sys.argv[1], "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, separators=(",", ":"))
    print({k: [len(e["events"]) for e in v] for k, v in out.items()})
