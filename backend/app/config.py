from __future__ import annotations

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    env: str = "development"  # development | test | staging | production
    bot_token: str = ""
    database_url: str = "sqlite+aiosqlite:///./match_arena.db"
    redis_url: str = ""
    session_secret: str = "change-me-in-env"
    session_ttl_seconds: int = 1800
    init_data_max_age_seconds: int = 3600
    init_data_max_reuse: int = 30
    # Browser login without Telegram, for local development and E2E tests ONLY.
    dev_auth: bool = False
    cors_origins: str = "http://localhost:5173"
    ws_max_message_bytes: int = 2048
    ws_rate_per_second: float = 15.0
    ws_rate_burst: int = 30
    bot_think_ms: int = 900

    def check(self) -> None:
        if self.env == "production":
            assert not self.dev_auth, "DEV_AUTH must be off in production"
            assert self.session_secret != "change-me-in-env" and len(self.session_secret) >= 32
            assert self.bot_token, "BOT_TOKEN required"


@lru_cache
def get_settings() -> Settings:
    s = Settings()
    s.check()
    return s
