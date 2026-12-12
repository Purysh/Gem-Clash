"""Small key-value store with TTL: Redis when REDIS_URL is set, memory otherwise.

Used for initData replay protection and friendly-duel invites, so several API
instances can share them through Redis.
"""
from __future__ import annotations

import time
from typing import Optional, Protocol


class KV(Protocol):
    async def incr(self, key: str, ttl: int) -> int: ...
    async def set(self, key: str, value: str, ttl: int) -> None: ...
    async def get(self, key: str) -> Optional[str]: ...
    async def pop(self, key: str) -> Optional[str]: ...
    async def close(self) -> None: ...


class MemoryKV:
    def __init__(self) -> None:
        self._d: dict[str, tuple[str, float]] = {}

    def _alive(self, key: str) -> Optional[str]:
        v = self._d.get(key)
        if v is None:
            return None
        if v[1] < time.time():
            self._d.pop(key, None)
            return None
        return v[0]

    def _gc(self) -> None:
        if len(self._d) > 100_000:
            now = time.time()
            self._d = {k: v for k, v in self._d.items() if v[1] > now}

    async def incr(self, key: str, ttl: int) -> int:
        self._gc()
        cur = self._alive(key)
        if cur is None:
            self._d[key] = ("1", time.time() + ttl)
            return 1
        n = int(cur) + 1
        self._d[key] = (str(n), self._d[key][1])
        return n

    async def set(self, key: str, value: str, ttl: int) -> None:
        self._gc()
        self._d[key] = (value, time.time() + ttl)

    async def get(self, key: str) -> Optional[str]:
        return self._alive(key)

    async def pop(self, key: str) -> Optional[str]:
        v = self._alive(key)
        self._d.pop(key, None)
        return v

    async def close(self) -> None:
        pass


class RedisKV:
    def __init__(self, url: str, prefix: str = "gc:") -> None:
        import redis.asyncio as redis

        self.r = redis.from_url(url, decode_responses=True)
        self.p = prefix

    async def incr(self, key: str, ttl: int) -> int:
        k = self.p + key
        pipe = self.r.pipeline()
        pipe.incr(k)
        pipe.expire(k, ttl, nx=True)
        n, _ = await pipe.execute()
        return int(n)

    async def set(self, key: str, value: str, ttl: int) -> None:
        await self.r.set(self.p + key, value, ex=ttl)

    async def get(self, key: str) -> Optional[str]:
        return await self.r.get(self.p + key)

    async def pop(self, key: str) -> Optional[str]:
        return await self.r.getdel(self.p + key)

    async def close(self) -> None:
        await self.r.aclose()


def make_kv(url: str) -> KV:
    return RedisKV(url) if url else MemoryKV()
