from __future__ import annotations

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    env: str = "development"  # development | test | staging | production
    bot_token: str = ""
    database_url: str = "sqlite+aiosqlite:///./gem_clash.db"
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
    # Telegram Stars shop. Off by default: real payments need the owner's separate decision.
    stars_enabled: bool = False
    # Shared secret for the bot process to report payments (/internal/stars/*). Empty disables those routes.
    internal_secret: str = ""

    # ---- App Store / Google Play apps (docs/STORE_LAUNCH.md). Everything is off until configured.
    # Guest, Apple and Google login and the Telegram link code for players of the native apps.
    mobile_auth: bool = False
    # iOS bundle id (also the audience of Sign in with Apple tokens) and the App Store numeric app id
    apple_bundle_id: str = ""
    apple_app_id: int = 0
    # Sign in with Apple key (Certificates, Identifiers & Profiles -> Keys): lets the server revoke the
    # Apple grant when a player deletes the account (App Review guideline 5.1.1(v)). Optional.
    apple_team_id: str = ""
    apple_signin_key_id: str = ""
    apple_signin_private_key: str = ""  # contents of the .p8 file; "\n" escapes are allowed
    # Apple root certificates (DER .cer files, comma separated) for verifying App Store signed transactions
    apple_root_certs: str = "/opt/gemclash/apple/AppleRootCA-G3.cer"
    # OAuth client ids whose Google ID tokens we accept (comma separated: web client id used by Android)
    google_client_ids: str = ""
    android_package: str = ""
    # Google Cloud service account JSON with access to the Play Console (Android Publisher API)
    google_service_account_file: str = ""
    # Selling titles through Apple / Google in-app purchase. Off until products exist in both stores.
    iap_enabled: bool = False
    # Public store pages; when set, the Telegram version shows "play on your phone" with a link code.
    app_store_url: str = ""
    # https address of this server, e.g. https://play.gemclash.app (absolute avatar links for the apps)
    public_base_url: str = ""
    play_store_url: str = ""

    def check(self) -> None:
        if self.env == "production":
            assert not self.dev_auth, "DEV_AUTH must be off in production"
            assert self.session_secret != "change-me-in-env" and len(self.session_secret) >= 32
            assert self.bot_token, "BOT_TOKEN required"
        if self.iap_enabled:
            assert self.mobile_auth, "IAP needs MOBILE_AUTH (players of the apps must have accounts)"
        if self.stars_enabled:
            assert self.bot_token and len(self.internal_secret) >= 24, "Stars need BOT_TOKEN and INTERNAL_SECRET"


@lru_cache
def get_settings() -> Settings:
    s = Settings()
    s.check()
    return s
