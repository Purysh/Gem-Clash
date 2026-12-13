"""Board model, match detection, specials, gravity, cascades and shuffling.

Coordinates are (row, col); row 0 is the top. Pieces fall towards higher rows.

Order of processing inside one resolution step (documented in
docs/GAME_DESIGN_DOCUMENT.md, "Порядок обробки"):
  1. Collect the cells to clear (matched clusters, or an activation blast).
  2. Trigger specials hit by the clear, breadth-first, in row-major order of
     discovery. Every cell is cleared at most once; a special triggers once.
  3. Remove cleared cells, then place specials created by clusters this step.
  4. Gravity: pieces fall, new pieces spawn from the match RNG at the top.
  5. Look for new matches (cascade) and repeat, at most rules.max_cascade_steps.
"""
from __future__ import annotations

from collections import deque
from dataclasses import dataclass, field
from typing import Iterable, Optional

from .rng import Rng
from .rules import Rules

# Special kinds
NONE = ""
ROCKET_H = "rh"  # clears its row
ROCKET_V = "rv"  # clears its column
BOMB = "bomb"  # clears 3x3
PRISM = "prism"  # colourless; clears every piece of one colour

ROCKETS = (ROCKET_H, ROCKET_V)

Cell = tuple[int, int]


@dataclass(frozen=True)
class Piece:
    color: int  # 0..num_colors-1, or -1 for prism
    special: str = NONE
    gilded: bool = False  # worth rules.gilded_multiplier x points

    def to_json(self) -> list:
        return [self.color, self.special, 1] if self.gilded else [self.color, self.special]

    @staticmethod
    def from_json(v: list) -> "Piece":
        return Piece(int(v[0]), str(v[1]), bool(v[2]) if len(v) > 2 else False)


Grid = list[list[Optional[Piece]]]


@dataclass
class Cluster:
    color: int
    cells: set
    has_h: bool
    has_v: bool
    max_run: int
    run_orient: str  # "h" or "v" of the longest run


@dataclass
class Step:
    """One resolution step, sent to clients for animation."""

    kind: str  # "match" | "combo" | "prism" | "ability" | "convert"
    cleared: list = field(default_factory=list)  # [[r,c,piece]]
    triggered: list = field(default_factory=list)  # [[r,c,special]]
    created: list = field(default_factory=list)  # [[r,c,piece]]
    falls: list = field(default_factory=list)  # [[fr,c,tr]]
    spawns: list = field(default_factory=list)  # [[r,c,piece]]
    clusters: list = field(default_factory=list)  # sizes of matched clusters
    converted: list = field(default_factory=list)  # [[r,c,piece]] pieces changed in place
    board: list = field(default_factory=list)  # snapshot after the step

    def to_json(self) -> dict:
        return {
            "kind": self.kind,
            "cleared": [[r, c, p.to_json()] for r, c, p in self.cleared],
            "triggered": self.triggered,
            "created": [[r, c, p.to_json()] for r, c, p in self.created],
            "falls": self.falls,
            "spawns": [[r, c, p.to_json()] for r, c, p in self.spawns],
            "clusters": self.clusters,
            "converted": [[r, c, p.to_json()] for r, c, p in self.converted],
            "board": self.board,
        }


@dataclass
class Resolution:
    steps: list = field(default_factory=list)
    destroyed: int = 0
    gilded_destroyed: int = 0
    destroyed_by_color: dict = field(default_factory=dict)
    specials_triggered: int = 0
    initial_max_cluster: int = 0
    any_max_cluster: int = 0
    shuffled: bool = False
    cascade_capped: bool = False


class Board:
    def __init__(self, rules: Rules, grid: Grid) -> None:
        self.rules = rules
        self.n = rules.board_size
        self.grid = grid

    # ------------------------------------------------------------------ basics
    @classmethod
    def generate(cls, rules: Rules, rng: Rng) -> "Board":
        """Random board with no ready matches and at least one valid move."""
        n = rules.board_size
        for _ in range(rules.max_shuffle_attempts):
            grid: Grid = [[None] * n for _ in range(n)]
            for r in range(n):
                for c in range(n):
                    banned = set()
                    if c >= 2 and grid[r][c - 1].color == grid[r][c - 2].color:
                        banned.add(grid[r][c - 1].color)
                    if r >= 2 and grid[r - 1][c].color == grid[r - 2][c].color:
                        banned.add(grid[r - 1][c].color)
                    allowed = [k for k in range(rules.num_colors) if k not in banned]
                    grid[r][c] = Piece(allowed[rng.randint(len(allowed))])
            b = cls(rules, grid)
            if not b.find_clusters() and b.has_valid_move():
                return b
        raise RuntimeError("could not generate a playable board")  # pragma: no cover

    def copy(self) -> "Board":
        return Board(self.rules, [row[:] for row in self.grid])

    def snapshot(self) -> list:
        return [[p.to_json() if p else None for p in row] for row in self.grid]

    @classmethod
    def from_snapshot(cls, rules: Rules, snap: list) -> "Board":
        return cls(rules, [[Piece.from_json(v) if v else None for v in row] for row in snap])

    def inb(self, r: int, c: int) -> bool:
        return 0 <= r < self.n and 0 <= c < self.n

    def at(self, cell: Cell) -> Optional[Piece]:
        return self.grid[cell[0]][cell[1]]

    def all_cells(self) -> Iterable[Cell]:
        for r in range(self.n):
            for c in range(self.n):
                yield (r, c)

    def color_counts(self) -> dict:
        counts: dict = {}
        for cell in self.all_cells():
            p = self.at(cell)
            if p and p.color >= 0:
                counts[p.color] = counts.get(p.color, 0) + 1
        return counts

    def most_common_color(self, exclude: Optional[set] = None) -> int:
        counts = self.color_counts()
        best, best_n = 0, -1
        for color in range(self.rules.num_colors):
            if exclude and color in exclude:
                continue
            k = counts.get(color, 0)
            if k > best_n:  # strict: lowest colour index wins ties
                best, best_n = color, k
        return best

    # --------------------------------------------------------------- matching
    def find_clusters(self) -> list[Cluster]:
        n = self.n
        runs: list[tuple[set, str, int, int]] = []  # cells, orient, length, color
        for r in range(n):
            c = 0
            while c < n:
                p = self.grid[r][c]
                if p is None or p.color < 0:
                    c += 1
                    continue
                e = c
                while e + 1 < n and self.grid[r][e + 1] is not None and self.grid[r][e + 1].color == p.color:
                    e += 1
                if e - c + 1 >= 3:
                    runs.append(({(r, k) for k in range(c, e + 1)}, "h", e - c + 1, p.color))
                c = e + 1
        for c in range(n):
            r = 0
            while r < n:
                p = self.grid[r][c]
                if p is None or p.color < 0:
                    r += 1
                    continue
                e = r
                while e + 1 < n and self.grid[e + 1][c] is not None and self.grid[e + 1][c].color == p.color:
                    e += 1
                if e - r + 1 >= 3:
                    runs.append(({(k, c) for k in range(r, e + 1)}, "v", e - r + 1, p.color))
                r = e + 1
        # union runs that share cells (same colour by construction)
        clusters: list[Cluster] = []
        for cells, orient, length, color in runs:
            merged = Cluster(color, set(cells), orient == "h", orient == "v", length, orient)
            rest = []
            for cl in clusters:
                if cl.cells & merged.cells:
                    merged.cells |= cl.cells
                    merged.has_h |= cl.has_h
                    merged.has_v |= cl.has_v
                    if cl.max_run > merged.max_run:
                        merged.max_run, merged.run_orient = cl.max_run, cl.run_orient
                else:
                    rest.append(cl)
            clusters = rest + [merged]
        clusters.sort(key=lambda cl: min(cl.cells))
        return clusters

    @staticmethod
    def special_for(cl: Cluster) -> str:
        if cl.max_run >= 5:
            return PRISM
        if cl.has_h and cl.has_v:
            return BOMB
        if cl.max_run == 4:
            return ROCKET_H if cl.run_orient == "h" else ROCKET_V
        return NONE

    # ------------------------------------------------------------- move checks
    def adjacent(self, a: Cell, b: Cell) -> bool:
        return abs(a[0] - b[0]) + abs(a[1] - b[1]) == 1

    def is_valid_swap(self, a: Cell, b: Cell) -> bool:
        if not (self.inb(*a) and self.inb(*b) and self.adjacent(a, b)):
            return False
        pa, pb = self.at(a), self.at(b)
        if pa is None or pb is None:
            return False
        if pa.special and pb.special:
            return True
        if pa.special == PRISM or pb.special == PRISM:
            return True
        if self.rules.special_tap and (pa.special or pb.special):
            return True  # a special dragged onto any neighbour fires from its new cell
        g = self.grid
        g[a[0]][a[1]], g[b[0]][b[1]] = pb, pa
        try:
            return any(a in cl.cells or b in cl.cells for cl in self.find_clusters())
        finally:
            g[a[0]][a[1]], g[b[0]][b[1]] = pa, pb

    def valid_moves(self) -> list[tuple[Cell, Cell]]:
        moves = []
        for r in range(self.n):
            for c in range(self.n):
                for b in ((r, c + 1), (r + 1, c)):
                    if self.inb(*b) and self.is_valid_swap((r, c), b):
                        moves.append(((r, c), b))
        return moves

    def has_valid_move(self) -> bool:
        for r in range(self.n):
            for c in range(self.n):
                for b in ((r, c + 1), (r + 1, c)):
                    if self.inb(*b) and self.is_valid_swap((r, c), b):
                        return True
        return False

    # ----------------------------------------------------------------- blasts
    def area_of(self, cell: Cell, special: str) -> list[Cell]:
        r, c = cell
        n = self.n
        if special == ROCKET_H:
            return [(r, k) for k in range(n)]
        if special == ROCKET_V:
            return [(k, c) for k in range(n)]
        if special == BOMB:
            return [(i, j) for i in range(r - 1, r + 2) for j in range(c - 1, c + 2) if self.inb(i, j)]
        if special == PRISM:
            color = self.most_common_color()
            return [cell] + [x for x in self.all_cells() if (p := self.at(x)) and p.color == color]
        return [cell]

    def detonate(self, initial: Iterable[Cell], consumed: Iterable[Cell] = ()) -> tuple[list, list]:
        """Clear `initial` and chain-trigger every special hit.

        `consumed` cells are cleared without triggering (pieces used up by a combo).
        Returns (cleared [(r,c,piece)], triggered [[r,c,special]]).
        """
        to_clear: dict[Cell, Piece] = {}
        triggered: list = []
        queue: deque = deque()
        consumed = set(consumed)

        def mark(cell: Cell) -> None:
            if cell in to_clear:
                return
            p = self.at(cell)
            if p is None:
                return
            to_clear[cell] = p
            if p.special and cell not in consumed:
                queue.append(cell)

        for cell in consumed:
            mark(cell)
        for cell in sorted(set(initial)):
            mark(cell)
        while queue:
            cell = queue.popleft()
            sp = to_clear[cell].special
            triggered.append([cell[0], cell[1], sp])
            for x in sorted(self.area_of(cell, sp)):
                mark(x)
        cleared = [(r, c, p) for (r, c), p in sorted(to_clear.items())]
        for r, c, _ in cleared:
            self.grid[r][c] = None
        return cleared, triggered

    def combo_area(self, a: Cell, b: Cell) -> tuple[list[Cell], list[tuple[Cell, Piece]]]:
        """Blast area of swapping two specials. Target position is b.

        Returns (cells to clear, pieces to convert-in-place before blasting).
        """
        pa, pb = self.at(a), self.at(b)
        kinds = {pa.special, pb.special}
        r, c = b
        n = self.n
        if kinds == {PRISM}:
            return list(self.all_cells()), []
        if PRISM in kinds:
            other = pb if pa.special == PRISM else pa
            color = self.most_common_color()
            targets = sorted(x for x in self.all_cells() if x not in (a, b) and (p := self.at(x)) and p.color == color)
            conv = []
            for i, x in enumerate(targets):
                if other.special in ROCKETS:
                    sp = ROCKET_H if i % 2 == 0 else ROCKET_V
                else:
                    sp = BOMB
                conv.append((x, Piece(color, sp)))
            return targets, conv
        if kinds <= set(ROCKETS):
            return [(r, k) for k in range(n)] + [(k, c) for k in range(n)], []
        if BOMB in kinds and kinds & set(ROCKETS):
            cells = []
            for d in (-1, 0, 1):
                if 0 <= r + d < n:
                    cells += [(r + d, k) for k in range(n)]
                if 0 <= c + d < n:
                    cells += [(k, c + d) for k in range(n)]
            return cells, []
        # bomb + bomb
        return [(i, j) for i in range(r - 2, r + 3) for j in range(c - 2, c + 3) if self.inb(i, j)], []

    # ---------------------------------------------------------------- gravity
    def gravity(self, rng: Rng) -> tuple[list, list]:
        falls, spawns = [], []
        n = self.n
        for c in range(n):
            write = n - 1
            for r in range(n - 1, -1, -1):
                p = self.grid[r][c]
                if p is not None:
                    if r != write:
                        self.grid[write][c] = p
                        self.grid[r][c] = None
                        falls.append([r, c, write])
                    write -= 1
            for r in range(write, -1, -1):
                color = rng.randint(self.rules.num_colors)
                gilded = self.rules.gilded_one_in > 0 and rng.randint(self.rules.gilded_one_in) == 0
                p = Piece(color, NONE, gilded)
                self.grid[r][c] = p
                spawns.append((r, c, p))
        return falls, spawns

    def shuffle(self, rng: Rng) -> None:
        """Reorder existing pieces until there is no match and a valid move exists."""
        cells = list(self.all_cells())
        pieces = [self.at(x) for x in cells]
        for _ in range(self.rules.max_shuffle_attempts):
            rng.shuffle(pieces)
            for (r, c), p in zip(cells, pieces):
                self.grid[r][c] = p
            if not self.find_clusters() and self.has_valid_move():
                return
        fresh = Board.generate(self.rules, rng)
        self.grid = fresh.grid

    # ------------------------------------------------------------- resolution
    def _resolve_clusters(self, clusters: list[Cluster], prefer: list[Cell], kind: str = "match") -> Step:
        step = Step(kind)
        initial: set = set()
        creations: list[tuple[Cell, Piece]] = []
        for cl in clusters:
            initial |= cl.cells
            step.clusters.append(len(cl.cells))
            sp = self.special_for(cl)
            if sp:
                spot = next((x for x in prefer if x in cl.cells), None)
                if spot is None:
                    ordered = sorted(cl.cells)
                    spot = ordered[len(ordered) // 2]
                color = -1 if sp == PRISM else cl.color
                creations.append((spot, Piece(color, sp)))
        step.cleared, step.triggered = self.detonate(initial)
        for (r, c), p in creations:
            self.grid[r][c] = p
            step.created.append((r, c, p))
        return step

    def resolve(self, rng: Rng, first: Step | None, swap_cells: list[Cell]) -> Resolution:
        """Run gravity and cascades after an initial step (or from a fresh match)."""
        res = Resolution()
        steps_done = 0
        step = first
        prefer = list(swap_cells)
        if step is None:
            clusters = self.find_clusters()
            if not clusters:
                return res
            step = self._resolve_clusters(clusters, prefer)
        while True:
            steps_done += 1
            falls, spawns = self.gravity(rng)
            step.falls, step.spawns = falls, spawns
            step.board = self.snapshot()
            self._account(res, step, initial=(steps_done == 1))
            res.steps.append(step)
            clusters = self.find_clusters()
            if not clusters:
                break
            if steps_done >= self.rules.max_cascade_steps:
                res.cascade_capped = True
                break
            moved = sorted({(tr, c) for _, c, tr in falls} | {(r, c) for r, c, _ in spawns})
            step = self._resolve_clusters(clusters, moved)
        if res.cascade_capped or not self.has_valid_move() or self.find_clusters():
            self.shuffle(rng)
            res.shuffled = True
            res.steps.append(Step("shuffle", board=self.snapshot()))
        return res

    @staticmethod
    def _account(res: Resolution, step: Step, initial: bool) -> None:
        res.destroyed += len(step.cleared)
        res.gilded_destroyed += sum(1 for _, _, p in step.cleared if p.gilded)
        for _, _, p in step.cleared:
            if p.color >= 0:
                res.destroyed_by_color[p.color] = res.destroyed_by_color.get(p.color, 0) + 1
        res.specials_triggered += len(step.triggered)
        m = max(step.clusters, default=0)
        if initial:
            res.initial_max_cluster = m
        res.any_max_cluster = max(res.any_max_cluster, m)

    def _blast(self, cell: Cell, rng: Rng, prefer: list[Cell]) -> Resolution:
        """Fire the special standing on `cell` (rules.special_tap)."""
        step = Step("blast")
        step.cleared, step.triggered = self.detonate([cell])
        return self.resolve(rng, step, prefer)

    def can_tap(self, cell: Cell) -> bool:
        p = self.at(cell) if self.inb(*cell) else None
        return bool(self.rules.special_tap and p is not None and p.special)

    def apply_tap(self, cell: Cell, rng: Rng) -> Resolution:
        """Fire a special where it stands. Validate with can_tap first."""
        return self._blast(cell, rng, [cell])

    def apply_swap(self, a: Cell, b: Cell, rng: Rng) -> Resolution:
        """Apply a swap that has already been validated with is_valid_swap."""
        pa, pb = self.at(a), self.at(b)
        if pa.special and pb.special:
            cells, conv = self.combo_area(a, b)
            step = Step("combo")
            for (r, c), p in conv:
                self.grid[r][c] = p
                step.converted.append((r, c, p))
            # converted pieces are triggered by the blast (they are not consumed)
            step.cleared, step.triggered = self.detonate(cells, consumed=[a, b])
            step.triggered.insert(0, [b[0], b[1], f"{pa.special}+{pb.special}"])
            return self.resolve(rng, step, [b, a])
        if pa.special == PRISM or pb.special == PRISM:
            prism_cell, other = (a, pb) if pa.special == PRISM else (b, pa)
            targets = [x for x in self.all_cells() if (p := self.at(x)) and p.color == other.color]
            step = Step("prism")
            step.cleared, step.triggered = self.detonate(targets, consumed=[prism_cell])
            step.triggered.insert(0, [prism_cell[0], prism_cell[1], PRISM])
            return self.resolve(rng, step, [b, a])
        g = self.grid
        if self.rules.special_tap and (pa.special or pb.special):
            g[a[0]][a[1]], g[b[0]][b[1]] = pb, pa
            return self._blast(b if pa.special else a, rng, [b, a])
        g[a[0]][a[1]], g[b[0]][b[1]] = pb, pa
        clusters = self.find_clusters()
        step = self._resolve_clusters(clusters, [b, a])
        return self.resolve(rng, step, [b, a])
