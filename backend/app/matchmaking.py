"""Matchmaking queue for ranked and quick PvP.

Pairs players by hidden rating (MMR). The allowed rating gap grows with waiting
time; connection latency is considered for the first seconds. Players are never
paired with a bot by the queue: after a long wait the client *offers* a clearly
labelled training match instead.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional

BASE_WINDOW = 100
WINDOW_PER_SECOND = 20
MAX_WINDOW = 800
RTT_LIMIT_MS = 350  # both players under this, unless someone waited long enough
RTT_RELAX_AFTER = 15.0
REPEAT_OPPONENT_COOLDOWN = 30.0
MODES = ("ranked", "quick")


@dataclass
class Ticket:
    user_id: int
    mode: str
    mmr: int
    hero: str
    name: str
    joined_at: float
    rtt_ms: int = 0
    last_opponent: Optional[int] = None
    meta: dict = field(default_factory=dict)

    def wait(self, now: float) -> float:
        return max(0.0, now - self.joined_at)

    def window(self, now: float) -> int:
        return int(min(MAX_WINDOW, BASE_WINDOW + WINDOW_PER_SECOND * self.wait(now)))


def compatible(a: Ticket, b: Ticket, now: float) -> bool:
    if a.user_id == b.user_id or a.mode != b.mode:
        return False
    if abs(a.mmr - b.mmr) > min(a.window(now), b.window(now)):
        return False
    slow = a.rtt_ms > RTT_LIMIT_MS or b.rtt_ms > RTT_LIMIT_MS
    if slow and min(a.wait(now), b.wait(now)) < RTT_RELAX_AFTER:
        return False
    rematch = a.last_opponent == b.user_id or b.last_opponent == a.user_id
    if rematch and min(a.wait(now), b.wait(now)) < REPEAT_OPPONENT_COOLDOWN:
        return False
    return True


class Matchmaker:
    def __init__(self) -> None:
        self.queue: dict[int, Ticket] = {}

    def join(self, t: Ticket) -> None:
        if t.mode not in MODES:
            raise ValueError("bad_mode")
        self.queue[t.user_id] = t

    def leave(self, user_id: int) -> Optional[Ticket]:
        return self.queue.pop(user_id, None)

    def find_pairs(self, now: float) -> list[tuple[Ticket, Ticket]]:
        """Greedy pairing, longest-waiting first, closest rating wins ties."""
        order = sorted(self.queue.values(), key=lambda t: t.joined_at)
        used: set[int] = set()
        pairs = []
        for a in order:
            if a.user_id in used:
                continue
            best, best_cost = None, None
            for b in order:
                if b.user_id in used or b is a or not compatible(a, b, now):
                    continue
                cost = abs(a.mmr - b.mmr) + (a.rtt_ms + b.rtt_ms) / 10
                if best_cost is None or cost < best_cost:
                    best, best_cost = b, cost
            if best is not None:
                used |= {a.user_id, best.user_id}
                pairs.append((a, best))
        for a, b in pairs:
            self.queue.pop(a.user_id, None)
            self.queue.pop(b.user_id, None)
        return pairs
