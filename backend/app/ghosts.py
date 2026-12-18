"""Stand-in opponents for the PvP queue.

When nobody fits a waiting player in time, the queue gives them an AI opponent that plays like a
person: a name and a country, thinking pauses, small mistakes, a level close to the player's.
The rules (/terms in the bot, «Правила» in the game) say that an AI opponent may be matched when
no live player is found. Strength follows the player's form so newcomers win often and nobody
meets an unbeatable machine.
"""
from __future__ import annotations

import math
import secrets
from dataclasses import dataclass

# language of the player -> countries their opponents mostly come from (weights)
REGIONS: dict[str, list[tuple[str, int]]] = {
    "uk": [("UA", 70), ("PL", 8), ("DE", 5), ("CZ", 4), ("MD", 4), ("GB", 3), ("US", 3), ("IT", 3)],
    "ru": [("KZ", 22), ("UZ", 14), ("UA", 14), ("BY", 10), ("AZ", 8), ("GE", 6), ("KG", 6), ("AM", 6), ("RU", 14)],
    "en": [("US", 26), ("IN", 18), ("GB", 10), ("PH", 8), ("NG", 8), ("CA", 6), ("AU", 5), ("ID", 5), ("PK", 5), ("ZA", 4), ("DE", 5)],
    "es": [("ES", 22), ("MX", 22), ("AR", 14), ("CO", 12), ("PE", 8), ("CL", 8), ("VE", 6), ("EC", 4), ("US", 4)],
    "pt": [("BR", 78), ("PT", 18), ("AO", 4)],
    "id": [("ID", 88), ("MY", 12)],
    "tr": [("TR", 85), ("AZ", 10), ("DE", 5)],
    "de": [("DE", 70), ("AT", 15), ("CH", 10), ("PL", 5)],
    "fr": [("FR", 55), ("BE", 10), ("CA", 10), ("CI", 8), ("SN", 7), ("MA", 10)],
    "it": [("IT", 88), ("CH", 6), ("SM", 6)],
    "pl": [("PL", 85), ("UA", 8), ("DE", 7)],
    "vi": [("VN", 95), ("US", 5)],
}
LANG_COUNTRY = {"uk": "UA", "ru": "", "en": "", "es": "ES", "pt": "BR", "id": "ID", "tr": "TR", "de": "DE",
                "fr": "FR", "it": "IT", "pl": "PL", "vi": "VN", "kk": "KZ", "uz": "UZ", "be": "BY", "ka": "GE",
                "az": "AZ", "hy": "AM", "cs": "CZ", "ro": "RO", "hi": "IN", "ms": "MY", "nl": "NL", "ar": "",
                "fa": "IR", "ja": "JP", "ko": "KR", "zh": "CN", "th": "TH", "he": "IL"}

# first names and gamer-style nicknames, by country; a name is shown as the player wrote it
NAMES: dict[str, list[str]] = {
    "UA": ["Олег", "Андрій", "Марина", "Іра", "Дмитро", "Саша", "Вова", "Оксана", "Таня", "Максим", "Юля", "Богдан",
           "Назар", "Катя", "Сергій", "Ліза", "Артем", "Настя", "Влад", "Денис", "Ромчик", "Солька", "Котик_UA", "Ярик"],
    "PL": ["Kasia", "Tomek", "Ola", "Bartek", "Magda", "Kuba", "Piotr", "Ania", "Michał"],
    "DE": ["Lukas", "Lena", "Jonas", "Mia", "Felix", "Leonie", "Paul", "Anna", "Tim"],
    "AT": ["Florian", "Sophie", "Tobias", "Lea"], "CH": ["Noah", "Elena", "Luca", "Nina"],
    "CZ": ["Jakub", "Tereza", "Petr", "Eliška"], "MD": ["Ion", "Mihai", "Ana", "Cristina"],
    "GB": ["Oliver", "Amelia", "Harry", "Jack", "Emily", "Sophie"], "US": ["Jake", "Emma", "Tyler", "Ashley", "Mike", "Kayla", "Chris", "Madison", "jdawg", "Sam"],
    "CA": ["Liam", "Olivia", "Ethan", "Chloé"], "AU": ["Mitch", "Jess", "Brodie", "Matilda"],
    "IN": ["Rahul", "Priya", "Arjun", "Sneha", "Vikram", "Ananya", "Rohit", "Pooja", "Aman", "Kiran"],
    "PH": ["Juan", "Maria", "Mark", "Angel", "Jomar", "Bea"], "NG": ["Chidi", "Tunde", "Amaka", "Bola", "Emeka"],
    "PK": ["Ali", "Ayesha", "Hamza", "Fatima"], "ZA": ["Thabo", "Lerato", "Pieter", "Naledi"],
    "KZ": ["Айдос", "Асель", "Нурлан", "Дана", "Ерлан", "Алия"], "UZ": ["Jasur", "Dilnoza", "Bekzod", "Madina", "Sardor"],
    "BY": ["Павел", "Алеся", "Никита", "Даша"], "AZ": ["Elvin", "Aysel", "Rauf", "Leyla"], "GE": ["Giorgi", "Nino", "Luka", "Mariam"],
    "KG": ["Бакыт", "Айгуль", "Тимур"], "AM": ["Aram", "Ani", "Davit", "Lilit"],
    "RU": ["Игорь", "Алёна", "Кирилл", "Женя", "Лёша", "Вика"],
    "ES": ["Pablo", "Lucía", "Javi", "Marta", "Álvaro", "Sara", "Dani"], "MX": ["Diego", "Valeria", "Luis", "Fernanda", "Memo", "Ximena"],
    "AR": ["Facu", "Sofi", "Tomás", "Agus", "Nico"], "CO": ["Andrés", "Camila", "Santi", "Laura"], "PE": ["Renzo", "Milagros", "Jorge"],
    "CL": ["Benja", "Antonia", "Matías"], "VE": ["Gabriel", "Daniela", "José"], "EC": ["Kevin", "Paula"],
    "BR": ["Lucas", "Gabriela", "Pedro", "Ana Clara", "João", "Larissa", "Matheus", "Bia", "Rafa", "Thiago"],
    "PT": ["Tiago", "Inês", "Rui", "Beatriz"], "AO": ["Kiala", "Nzinga"],
    "ID": ["Budi", "Siti", "Rizky", "Putri", "Agus", "Dewi", "Fajar", "Ayu", "Bayu"], "MY": ["Aiman", "Nurul", "Haziq", "Farah"],
    "TR": ["Emre", "Elif", "Burak", "Zeynep", "Mehmet", "Ayşe", "Can", "Ece"],
    "FR": ["Hugo", "Léa", "Lucas", "Manon", "Théo", "Camille"], "BE": ["Arthur", "Louise", "Wout"],
    "CI": ["Koffi", "Aya", "Yao"], "SN": ["Moussa", "Awa", "Cheikh"], "MA": ["Youssef", "Salma", "Amine"],
    "IT": ["Marco", "Giulia", "Luca", "Chiara", "Matteo", "Sofia", "Ale"], "SM": ["Davide", "Elisa"],
    "VN": ["Minh", "Linh", "Huy", "Trang", "Nam", "Thảo", "Duy"],
}


@dataclass
class Ghost:
    name: str
    country: str
    mmr: int
    trophies: int
    skill: float  # 0 = random moves .. 1 = always the best visible move
    hero: str


def _pick(weights: list[tuple[str, int]]) -> str:
    total = sum(w for _, w in weights)
    x = secrets.randbelow(total)
    for k, w in weights:
        x -= w
        if x < 0:
            return k
    return weights[-1][0]


def country_for_language(lang: str | None) -> str:
    return LANG_COUNTRY.get((lang or "").split("-")[0].lower(), "")


def skill_for(trophies: int, recent: list[str]) -> float:
    """Newcomers meet gentle opponents; a losing streak softens them, a winning streak hardens them."""
    base = 0.22 + 0.5 * (1 - math.exp(-max(0, trophies) / 900))  # 0.22 at 0 .. ~0.7 high up
    losses = sum(1 for r in recent[-3:] if r == "loss")
    wins = sum(1 for r in recent[-3:] if r == "win")
    base += 0.06 * wins - 0.09 * losses
    base += (secrets.randbelow(21) - 10) / 100
    return max(0.12, min(0.8, base))


def make(lang: str | None, mmr: int, trophies: int, heroes: list[str], recent: list[str]) -> Ghost:
    region = REGIONS.get((lang or "").split("-")[0].lower(), REGIONS["en"])
    country = _pick(region)
    name = secrets.choice(NAMES.get(country) or NAMES["US"])
    if secrets.randbelow(5) == 0:  # some people add digits to their names
        name = f"{name}{secrets.randbelow(99) + 1}"
    spread = 30 + trophies // 10
    return Ghost(name=name[:20], country=country,
                 mmr=max(0, mmr + secrets.randbelow(121) - 60),
                 trophies=max(0, trophies + secrets.randbelow(2 * spread + 1) - spread),
                 skill=skill_for(trophies, recent), hero=secrets.choice(heroes))


def wait_seconds(queue_size: int) -> float:
    """How long the queue looks for a live player before an AI opponent steps in."""
    lo, hi = (5.0, 11.0) if queue_size <= 1 else (9.0, 16.0)
    return lo + (hi - lo) * secrets.randbelow(1001) / 1000


def think_seconds(rng, first_in_turn: bool, can_strike: bool, turn_seconds: float) -> float:
    """A person's pause before a move: a quick look most of the time, sometimes a long stare."""
    u = rng.randint(10_000) / 10_000
    if first_in_turn:
        t = 1.6 + 4.2 * u ** 1.6  # 1.6 .. 5.8 s, mostly short
    else:
        t = 1.0 + 2.6 * u ** 1.8
    if can_strike:
        t += 0.8 + 1.2 * rng.randint(100) / 100  # looks at the charged card first
    if rng.randint(100) < 4:  # distracted
        t += 4.0 + 5.0 * rng.randint(100) / 100
    return min(t, max(1.0, turn_seconds - 2.5))
