"""Elo-style hidden rating (MMR) for matchmaking."""
from __future__ import annotations

K_NEW = 40  # first 20 ranked games move faster
K = 24
NEW_GAMES = 20


def expected(a: int, b: int) -> float:
    return 1 / (1 + 10 ** ((b - a) / 400))


def elo_delta(mmr: int, opp: int, score: float, games_played: int) -> int:
    """score: 1 win, 0.5 draw, 0 loss."""
    k = K_NEW if games_played < NEW_GAMES else K
    return round(k * (score - expected(mmr, opp)))


LEAGUES = [
    (0, "Новачок"), (100, "Бронза"), (300, "Срібло"), (600, "Золото"), (1000, "Платина"),
    (1500, "Діамант"), (2100, "Майстер"), (2800, "Легенда"), (3600, "Чемпіон"),
]


def league_for(trophies: int) -> str:
    name = LEAGUES[0][1]
    for floor, n in LEAGUES:
        if trophies >= floor:
            name = n
    return name


def league_progress(trophies: int) -> dict:
    """Current league floor and the next league (None at the top) for the arena bar."""
    cur, nxt = LEAGUES[0], None
    for i, (floor, name) in enumerate(LEAGUES):
        if trophies >= floor:
            cur, nxt = (floor, name), (LEAGUES[i + 1] if i + 1 < len(LEAGUES) else None)
    return {"floor": cur[0], "next": nxt[0] if nxt else None, "next_name": nxt[1] if nxt else None}
