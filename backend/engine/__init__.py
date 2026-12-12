"""MATCH ARENA deterministic match-3 engine.

Pure Python, no I/O, no wall clock. Given (rules, seed, players, commands) the
result is always identical, which makes every match replayable and auditable.
"""
from .rules import Rules, DEFAULT_RULES
from .match import Match, Command, CommandError, replay
from .heroes import HEROES

__all__ = ["Rules", "DEFAULT_RULES", "Match", "Command", "CommandError", "replay", "HEROES"]
