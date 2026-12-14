from __future__ import annotations

import asyncio
import hmac
import json
import logging
from contextlib import asynccontextmanager

import base64
import binascii

from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from sqlalchemy import select

from engine import DEFAULT_RULES, CommandError, HEROES
from engine.match import ENGINE_VERSION

from .config import Settings, get_settings
from . import accounts as acc
from . import avatars as av
from . import iap
from .db import Database, HeroOwnership, MatchRecord, User, UserAvatar, UserItem, utcnow
from .economy import (DAILY_WIN_BONUS_COUNT, DAILY_WIN_LAST_CRYSTALS, ECONOMY_VERSION, REWARDS, STARTER_HEROES,
                      STARTING_BALANCE, level_from_xp)
from .journey import journey_view
from .ledger import LedgerError, apply_delta
from . import progression as prog
from . import shop
from .kv import make_kv
from .matches import MatchService
from .rating import league_for, league_progress
from .security import AuthError, ReplayGuard, TokenBucket, issue_token, read_token, validate_init_data

log = logging.getLogger("gem_clash")


class TelegramAuth(BaseModel):
    init_data: str = Field(max_length=8192)


class DevAuth(BaseModel):
    telegram_id: int = Field(ge=1, le=10**12)
    first_name: str = Field(default="Dev", max_length=64)


class QuestClaim(BaseModel):
    period: str = Field(max_length=16)
    quest_id: str = Field(max_length=32)


class AvatarUpload(BaseModel):
    data: str = Field(max_length=4_200_000)  # base64 (a data: URL prefix is allowed)


class AvatarKind(BaseModel):
    kind: str = Field(max_length=8)


class Prefs(BaseModel):
    selected_hero: str | None = None
    selected_title: str | None = Field(default=None, max_length=64)
    tutorial_done: bool | None = None


class GuestAuth(BaseModel):
    device_secret: str = Field(min_length=32, max_length=128)


class ProviderAuth(BaseModel):
    id_token: str = Field(max_length=8192)
    authorization_code: str | None = Field(default=None, max_length=1024)
    device_secret: str | None = Field(default=None, min_length=32, max_length=128)


class LinkCodeAuth(BaseModel):
    code: str = Field(min_length=4, max_length=16)
    device_secret: str = Field(min_length=32, max_length=128)


class DeleteAccount(BaseModel):
    confirm: str = Field(max_length=16)


class AppleIap(BaseModel):
    jws: str = Field(max_length=16384)


class GoogleIap(BaseModel):
    product_id: str = Field(max_length=128)
    purchase_token: str = Field(max_length=4096)


class AppleNotification(BaseModel):
    signedPayload: str = Field(max_length=65536)


class StarsEvent(BaseModel):
    telegram_id: int
    payload: str = Field(max_length=128)
    currency: str = Field(max_length=8)
    amount: int
    charge_id: str = Field(default="", max_length=255)


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    av.PUBLIC_BASE = settings.public_base_url.rstrip("/")
    db = Database(settings.database_url)
    kv = make_kv(settings.redis_url)
    service = MatchService(db, bot_think_ms=settings.bot_think_ms, kv=kv)
    guard = ReplayGuard(kv, settings.init_data_max_reuse, settings.init_data_max_age_seconds)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        if settings.env in ("development", "test"):
            await db.create_all()  # production uses Alembic migrations
        await service.start()
        yield
        await service.stop()
        await kv.close()
        await db.dispose()

    app = FastAPI(title="GEM CLASH API", version=ENGINE_VERSION, lifespan=lifespan)
    app.state.settings, app.state.db, app.state.service = settings, db, service
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[o.strip() for o in settings.cors_origins.split(",") if o.strip()],
        allow_methods=["GET", "POST"],
        allow_headers=["Authorization", "Content-Type"],
    )

    # ----------------------------------------------------------------- helpers
    async def upsert_user(tg: dict, from_telegram: bool = False) -> User:
        async with db.sessions() as s:
            async with s.begin():
                user = await s.scalar(select(User).where(User.telegram_id == int(tg["id"])))
                if user is None:
                    user = User(telegram_id=int(tg["id"]), coins=0, crystals=0, xp=0, trophies=0)
                    s.add(user)
                    await acc.setup_new_user(s, user)
                user.username = (tg.get("username") or None)
                user.first_name = str(tg.get("first_name") or "")[:128]
                if from_telegram:  # initData carries photo_url only if the user allows it
                    user.tg_photo_url = av.clean_tg_photo(tg.get("photo_url"))
                user.language = str(tg.get("language_code") or "uk")[:8]
                user.last_seen_at = utcnow()
            return user

    def session_response(user: User) -> dict:
        token, exp = issue_token(user.id, settings.session_secret, settings.session_ttl_seconds)
        return {"token": token, "expires_at": exp}

    async def current_user(authorization: str = Header(default="")) -> User:
        if not authorization.startswith("Bearer "):
            raise HTTPException(401, "no_token")
        try:
            sess = read_token(authorization[7:], settings.session_secret)
        except AuthError as e:
            raise HTTPException(401, e.code)
        async with db.sessions() as s:
            user = await s.get(User, sess.user_id)
        if user is None or user.banned:
            raise HTTPException(403, "forbidden")
        return user

    # ------------------------------------------------------------------ routes


    @app.get("/api/health")
    async def health():
        return {"ok": True, "engine": ENGINE_VERSION, "rules": DEFAULT_RULES.version}

    @app.post("/api/auth/telegram")
    async def auth_telegram(body: TelegramAuth):
        try:
            data = validate_init_data(body.init_data, settings.bot_token, settings.init_data_max_age_seconds)
            await guard.check(data["hash"])
        except AuthError as e:
            raise HTTPException(401, e.code)
        user = await upsert_user(data["user"], from_telegram=True)
        if user.banned:
            raise HTTPException(403, "banned")
        return session_response(user)

    @app.post("/api/auth/dev")
    async def auth_dev(body: DevAuth):
        if not settings.dev_auth or settings.env == "production":
            raise HTTPException(404, "not_found")
        user = await upsert_user({"id": body.telegram_id, "first_name": body.first_name})
        return session_response(user)

    @app.post("/api/auth/refresh")
    async def refresh(user: User = Depends(current_user)):
        return session_response(user)

    # ------------------------------------------------- App Store / Google Play accounts
    apple_key = acc.AppleKey(settings.apple_team_id, settings.apple_signin_key_id,
                             settings.apple_signin_private_key, settings.apple_bundle_id)
    app.state.test_keys = {}  # tests put provider public keys here instead of fetching JWKS

    def need_mobile() -> None:
        if not settings.mobile_auth:
            raise HTTPException(404, "not_found")

    async def account_tx(fn):
        try:
            async with db.sessions() as s:
                async with s.begin():
                    return await fn(s)
        except acc.AccountError as e:
            raise HTTPException(e.status, e.code)

    async def limit(key: str, n: int, ttl: int = 3600) -> None:
        if await kv.incr(key, ttl) > n:
            raise HTTPException(429, "too_many_requests")

    def client_ip(request: Request) -> str:
        fwd = request.headers.get("x-forwarded-for", "")
        return fwd.split(",")[0].strip() or (request.client.host if request.client else "?")

    @app.post("/api/auth/guest")
    async def auth_guest(body: GuestAuth, request: Request):
        need_mobile()
        await limit(f"rl:guest:{client_ip(request)}", 60)
        user = await account_tx(lambda s: acc.login_guest(s, body.device_secret))
        return session_response(user)

    async def provider_login(vid: acc.VerifiedId, body: ProviderAuth, refresh: str | None = None):
        user, switched = await account_tx(lambda s: acc.login_provider(s, vid, body.device_secret, refresh))
        return {**session_response(user), "switched": switched}

    @app.post("/api/auth/apple")
    async def auth_apple(body: ProviderAuth, request: Request):
        need_mobile()
        await limit(f"rl:oidc:{client_ip(request)}", 60)
        try:
            vid = await acc.verify_apple(body.id_token, settings.apple_bundle_id, app.state.test_keys.get("apple"))
        except acc.AccountError as e:
            raise HTTPException(e.status, e.code)
        refresh = await acc.apple_refresh_token(apple_key, body.authorization_code or "")
        return await provider_login(vid, body, refresh)

    @app.post("/api/auth/google")
    async def auth_google(body: ProviderAuth, request: Request):
        need_mobile()
        await limit(f"rl:oidc:{client_ip(request)}", 60)
        ids = [c.strip() for c in settings.google_client_ids.split(",") if c.strip()]
        try:
            vid = await acc.verify_google(body.id_token, ids, app.state.test_keys.get("google"))
        except acc.AccountError as e:
            raise HTTPException(e.status, e.code)
        return await provider_login(vid, body)

    @app.post("/api/link/code")
    async def link_code(user: User = Depends(current_user)):
        """A short code shown in the Telegram version; typed in the app it opens the same account there."""
        need_mobile()
        await limit(f"rl:linkcode:{user.id}", 20)
        code = acc.new_link_code()
        await kv.set(f"link:{code}", str(user.id), acc.LINK_CODE_TTL)
        return {"code": code, "expires_in": acc.LINK_CODE_TTL}

    @app.post("/api/auth/link-code")
    async def auth_link_code(body: LinkCodeAuth, request: Request):
        need_mobile()
        await limit(f"rl:redeem:{client_ip(request)}", 10, 600)
        code = "".join(ch for ch in body.code if ch.isdigit())
        uid = await kv.pop(f"link:{code}") if code else None
        if not uid:
            raise HTTPException(400, "bad_code")
        user = await account_tx(lambda s: acc.redeem_link_code(s, int(uid), body.device_secret))
        return session_response(user)

    @app.get("/api/account")
    async def account_view(user: User = Depends(current_user)):
        async with db.sessions() as s:
            return {"logins": await acc.identities_view(s, user)}

    @app.post("/api/account/delete")
    async def account_delete(body: DeleteAccount, user: User = Depends(current_user)):
        if body.confirm != "DELETE":
            raise HTTPException(400, "confirm_required")
        if service.active_match_for(user.id):
            raise HTTPException(409, "in_match")

        async def fn(s):
            u = await s.scalar(select(User).where(User.id == user.id).with_for_update())
            return await acc.delete_account(s, u, apple_key)
        return await account_tx(fn)

    # ------------------------------------------------- App Store / Google Play purchases
    verifiers: dict = {}

    def apple_verifier() -> iap.AppleVerifier:
        if "apple" not in verifiers:
            try:
                verifiers["apple"] = iap.AppleVerifier(settings.apple_bundle_id, settings.apple_app_id,
                                                       settings.apple_root_certs)
            except (OSError, iap.IapError):
                raise HTTPException(404, "apple_not_configured")
        return verifiers["apple"]

    def google_verifier() -> iap.GoogleVerifier:
        if "google" not in verifiers:
            try:
                verifiers["google"] = iap.GoogleVerifier(settings.android_package, settings.google_service_account_file)
            except (OSError, ValueError, iap.IapError):
                raise HTTPException(404, "google_not_configured")
        return verifiers["google"]

    app.state.iap_verifiers = verifiers  # tests inject fakes

    def need_iap() -> None:
        if not settings.iap_enabled:
            raise HTTPException(404, "iap_disabled")

    async def grant(user: User, v: iap.Verified):
        try:
            async with db.sessions() as s:
                async with s.begin():
                    u = await s.scalar(select(User).where(User.id == user.id).with_for_update())
                    return await iap.record(s, u, v)
        except iap.IapError as e:
            raise HTTPException(e.status, e.code)

    @app.get("/api/iap/products")
    async def iap_products(user: User = Depends(current_user)):
        need_iap()
        async with db.sessions() as s:
            return await iap.catalog_view(s, user)

    @app.post("/api/iap/apple")
    async def iap_apple(body: AppleIap, user: User = Depends(current_user)):
        need_iap()
        try:
            v = await iap.run(apple_verifier().transaction, body.jws)
        except iap.IapError as e:
            raise HTTPException(e.status, e.code)
        return await grant(user, v)

    @app.post("/api/iap/google")
    async def iap_google(body: GoogleIap, user: User = Depends(current_user)):
        need_iap()
        try:
            v = await iap.run(google_verifier().purchase, body.product_id, body.purchase_token)
        except iap.IapError as e:
            raise HTTPException(e.status, e.code)
        return await grant(user, v)

    @app.post("/api/iap/apple/notifications")
    async def iap_apple_notification(body: AppleNotification):
        """App Store Server Notifications V2 (set this URL in App Store Connect). Handles refunds."""
        need_iap()
        try:
            ntype, tx = await iap.run(apple_verifier().notification, body.signedPayload)
        except iap.IapError as e:
            raise HTTPException(e.status, e.code)
        if tx:
            async with db.sessions() as s:
                async with s.begin():
                    await iap.refund(s, "apple", tx)
        return {"ok": True}

    @app.get("/api/me")
    async def me(user: User = Depends(current_user)):
        async with db.sessions() as s:
            owned = (await s.scalars(select(HeroOwnership.hero_id).where(HeroOwnership.user_id == user.id))).all()
            road = await prog.road_claimable(s, user)
            has_upload = await s.get(UserAvatar, user.id) is not None
        level, into, need = level_from_xp(user.xp)
        active = service.active_match_for(user.id)
        return {
            "id": user.id, "first_name": user.first_name, "username": user.username,
            "coins": user.coins, "crystals": user.crystals, "xp": user.xp, "trophies": user.trophies,
            "level": level, "level_xp": into, "level_xp_needed": need,
            "league": league_for(user.trophies), "league_progress": league_progress(user.trophies),
            "ranked_played": user.ranked_played, "ranked_won": user.ranked_won,
            "selected_title": user.selected_title,
            "title_name": prog.title_name(user.selected_title) if user.selected_title else None,
            "heroes": sorted(owned), "selected_hero": user.selected_hero,
            "tutorial_done": user.tutorial_done,
            "win_streak": user.win_streak, "best_streak": user.best_streak,
            "daily_wins": user.daily_wins if user.daily_wins_day == utcnow().strftime("%Y-%m-%d") else 0,
            "daily_win_bonus": {"count": DAILY_WIN_BONUS_COUNT, "last_crystals": DAILY_WIN_LAST_CRYSTALS},
            "trophy_road_claimable": road,
            "avatar": av.avatar_url(user), "avatar_kind": user.avatar_kind,
            "has_tg_photo": bool(user.tg_photo_url), "tg_photo": user.tg_photo_url, "upload_url": av.upload_url(user) if has_upload else None,
            "active_match_id": active.id if active else None,
        }


    @app.post("/api/me/prefs")
    async def set_prefs(body: Prefs, user: User = Depends(current_user)):
        async with db.sessions() as s:
            async with s.begin():
                u = await s.get(User, user.id)
                if body.selected_hero is not None:
                    owned = await s.scalar(select(HeroOwnership).where(
                        HeroOwnership.user_id == u.id, HeroOwnership.hero_id == body.selected_hero))
                    if owned is None:
                        raise HTTPException(400, "hero_not_owned")
                    u.selected_hero = body.selected_hero
                if body.selected_title is not None:
                    if body.selected_title == "":
                        u.selected_title = None
                    else:
                        item = await s.scalar(select(UserItem).where(
                            UserItem.user_id == u.id, UserItem.item_id == body.selected_title,
                            UserItem.kind == "title"))
                        if item is None:
                            raise HTTPException(400, "title_not_owned")
                        u.selected_title = body.selected_title
                if body.tutorial_done is not None:
                    u.tutorial_done = u.tutorial_done or body.tutorial_done
        return {"ok": True}

    @app.get("/api/progress")
    async def get_progress(user: User = Depends(current_user)):
        async with db.sessions() as s:
            u = await s.get(User, user.id)
            return await prog.progress_view(s, u)

    async def mutate(user_id: int, fn):
        """Run a progression change in one locked transaction; map domain errors to 400."""
        try:
            async with db.sessions() as s:
                async with s.begin():
                    u = await s.get(User, user_id, with_for_update=True)
                    return await fn(s, u)
        except LedgerError as e:
            raise HTTPException(400, str(e))

    @app.post("/api/heroes/{hero_id}/unlock")
    async def unlock_hero(hero_id: str, user: User = Depends(current_user)):
        async def fn(s, u):
            await prog.unlock_with_crystals(s, u, hero_id)
            return {"ok": True, "crystals": u.crystals}
        return await mutate(user.id, fn)

    @app.post("/api/quests/claim")
    async def claim_quest(body: QuestClaim, user: User = Depends(current_user)):
        return await mutate(user.id, lambda s, u: prog.claim_quest(s, u, body.period, body.quest_id))

    @app.get("/api/journey")
    async def journey(user: User = Depends(current_user)):
        async with db.sessions() as s:
            return await journey_view(s, user)

    @app.post("/api/chest/claim")
    async def claim_chest(user: User = Depends(current_user)):
        return await mutate(user.id, lambda s, u: prog.claim_chest(s, u))

    @app.post("/api/achievements/{ach_id}/claim")
    async def claim_achievement(ach_id: str, user: User = Depends(current_user)):
        return await mutate(user.id, lambda s, u: prog.claim_achievement(s, u, ach_id))

    async def avatar_mutate(user_id: int, fn):
        try:
            async with db.sessions() as s:
                async with s.begin():
                    u = await s.get(User, user_id, with_for_update=True)
                    out = await fn(s, u)
                    return {"avatar": av.avatar_url(u), "avatar_kind": u.avatar_kind, **(out or {})}
        except av.AvatarError as e:
            raise HTTPException(400, str(e))

    @app.post("/api/me/avatar")
    async def upload_avatar(body: AvatarUpload, user: User = Depends(current_user)):
        data = body.data.split(",", 1)[1] if body.data.startswith("data:") else body.data
        try:
            raw = base64.b64decode(data, validate=True)
        except (binascii.Error, ValueError):
            raise HTTPException(400, "avatar_bad_format")
        return await avatar_mutate(user.id, lambda s, u: av.save_upload(s, u, raw))

    @app.post("/api/me/avatar/kind")
    async def set_avatar_kind(body: AvatarKind, user: User = Depends(current_user)):
        return await avatar_mutate(user.id, lambda s, u: av.set_kind(s, u, body.kind))

    @app.get("/api/avatars/{user_id}.webp")
    async def get_avatar(user_id: int):
        async with db.sessions() as s:
            row = await s.get(UserAvatar, user_id)
            u = await s.get(User, user_id)
        if row is None or u is None:
            raise HTTPException(404, "no_avatar")
        return Response(row.data, media_type="image/webp",
                        headers={"Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff"})

    @app.post("/api/avatars/{user_id}/report")
    async def report_avatar(user_id: int, user: User = Depends(current_user)):
        try:
            async with db.sessions() as s:
                async with s.begin():
                    me_ = await s.get(User, user.id)
                    return await av.report(s, me_, user_id)
        except av.AvatarError as e:
            raise HTTPException(400, str(e))

    @app.get("/api/trophy-road")
    async def trophy_road(user: User = Depends(current_user)):
        async with db.sessions() as s:
            return await prog.trophy_road_view(s, user)

    @app.post("/api/trophy-road/{trophies}/claim")
    async def claim_road(trophies: int, user: User = Depends(current_user)):
        return await mutate(user.id, lambda s, u: prog.claim_road(s, u, trophies))

    # ----------------------------------------------------------------- shop
    @app.get("/api/shop")
    async def get_shop(user: User = Depends(current_user)):
        async with db.sessions() as s:
            return await shop.shop_view(s, await s.get(User, user.id), settings.stars_enabled)

    @app.post("/api/shop/coins/{item_id}")
    async def shop_buy_coins(item_id: str, user: User = Depends(current_user)):
        return await mutate(user.id, lambda s, u: shop.buy_with_coins(s, u, item_id))

    @app.post("/api/shop/stars/{item_id}/invoice")
    async def shop_invoice(item_id: str, user: User = Depends(current_user)):
        if not settings.stars_enabled:
            raise HTTPException(404, "stars_disabled")
        if user.telegram_id is None:  # players of the store apps pay through Apple / Google (iap.py)
            raise HTTPException(400, "stars_need_telegram")

        async def fn(s, u):
            item = shop.star_item(item_id)
            if await s.scalar(select(UserItem).where(UserItem.user_id == u.id, UserItem.item_id == item.id)):
                raise LedgerError("already_owned")
            return {"link": await shop.create_invoice_link(settings.bot_token, u, item)}
        return await mutate(user.id, fn)

    def internal(secret: str | None) -> None:
        if not settings.stars_enabled or not settings.internal_secret \
                or not hmac.compare_digest(secret or "", settings.internal_secret):
            raise HTTPException(404, "not_found")

    @app.post("/internal/stars/precheck")
    async def stars_precheck(body: StarsEvent, x_internal_secret: str | None = Header(default=None)):
        internal(x_internal_secret)
        async with db.sessions() as s:
            try:
                await shop.precheck(s, body.telegram_id, body.payload, body.currency, body.amount)
            except LedgerError as e:
                return {"ok": False, "error": str(e)}
        return {"ok": True}

    @app.post("/internal/stars/paid")
    async def stars_paid(body: StarsEvent, x_internal_secret: str | None = Header(default=None)):
        internal(x_internal_secret)
        try:
            async with db.sessions() as s:
                async with s.begin():
                    return await shop.record_paid(s, body.telegram_id, body.payload, body.currency, body.amount,
                                                  body.charge_id)
        except LedgerError as e:
            raise HTTPException(400, str(e))

    @app.get("/api/config")
    async def public_config():
        return {
            "apps": {"mobile_auth": settings.mobile_auth, "iap": settings.iap_enabled,
                     "app_store_url": settings.app_store_url or None, "play_store_url": settings.play_store_url or None},
            "rules": DEFAULT_RULES.to_dict(),
            "economy_version": ECONOMY_VERSION,
            "rewards": REWARDS,
            "heroes": [
                {"id": h.id, "name": h.name, "color": h.color, "ability": h.ability,
                 "ability_name": h.ability_name, "description": h.description}
                for h in HEROES.values()
            ],
        }

    @app.get("/api/matches/{match_id}/replay")
    async def match_replay(match_id: str, user: User = Depends(current_user)):
        async with db.sessions() as s:
            rec = await s.get(MatchRecord, match_id)
        if rec is None or user.id not in rec.player_user_ids:
            raise HTTPException(404, "not_found")
        return {
            "id": rec.id, "mode": rec.mode, "status": rec.status, "engine_version": rec.engine_version,
            "rules": rec.rules, "rules_digest": rec.rules_digest, "seed": rec.seed, "heroes": rec.heroes,
            "commands": rec.commands, "scores": rec.scores, "winner_seat": rec.winner_seat,
            "end_reason": rec.end_reason, "final_hash": rec.final_hash,
        }

    # --------------------------------------------------------------- websocket
    @app.websocket("/ws")
    async def ws_endpoint(ws: WebSocket):
        await ws.accept()
        bucket = TokenBucket(settings.ws_rate_per_second, settings.ws_rate_burst)
        try:
            first = await asyncio.wait_for(ws.receive_text(), timeout=10)
            msg = json.loads(first)
            sess = read_token(str(msg.get("token", "")), settings.session_secret)
            if msg.get("t") != "auth":
                raise AuthError("expected_auth")
        except (asyncio.TimeoutError, ValueError, AuthError, WebSocketDisconnect) as e:
            code = getattr(e, "code", "auth_failed")
            try:
                await ws.send_json({"t": "error", "code": code if isinstance(code, str) else "auth_failed"})
                await ws.close(code=4401)
            except Exception:
                pass
            return
        async with db.sessions() as s:
            user = await s.get(User, sess.user_id)
        if user is None or user.banned:
            await ws.close(code=4403)
            return

        send_lock = asyncio.Lock()

        async def send(payload: dict) -> None:
            async with send_lock:
                await ws.send_json(payload)

        async def load_user() -> User:
            async with db.sessions() as s:
                u = await s.get(User, user.id)
            if u is None or u.banned:
                raise CommandError("forbidden")
            return u

        service.subscribe(user.id, send)
        active = service.active_match_for(user.id)
        await send({"t": "hello", "user_id": user.id, "active_match_id": active.id if active else None,
                    "token_expires_at": sess.exp})
        await send({"t": "rtt.probe", "ts": service.clock()})
        try:
            while True:
                raw = await ws.receive_text()
                if len(raw) > settings.ws_max_message_bytes:
                    await send({"t": "error", "code": "too_large"})
                    continue
                if not bucket.take():
                    await send({"t": "error", "code": "rate_limited"})
                    continue
                try:
                    msg = json.loads(raw)
                    if not isinstance(msg, dict):
                        raise ValueError
                except ValueError:
                    await send({"t": "error", "code": "bad_json"})
                    continue
                t = msg.get("t")
                ref = msg.get("seq") or msg.get("req")
                try:
                    if t == "ping":
                        await send({"t": "pong", "server_time_ms": int(service.clock() * 1000)})
                    elif t == "rtt.echo":
                        # latency measured by the server itself (client only echoes our timestamp)
                        sent = msg.get("ts")
                        if isinstance(sent, (int, float)):
                            rtt = int((service.clock() - float(sent)) * 1000)
                            if 0 <= rtt < 10_000:
                                service.rtt[user.id] = rtt
                    elif t == "queue.join":
                        u = await load_user()
                        await send(await service.queue_join(u, str(msg.get("mode", "")),
                                                            str(msg.get("hero", u.selected_hero))))
                    elif t == "queue.leave":
                        await send(service.queue_leave(user.id))
                    elif t == "invite.create":
                        u = await load_user()
                        await send(await service.invite_create(u, str(msg.get("hero", u.selected_hero))))
                    elif t == "invite.accept":
                        u = await load_user()
                        await service.invite_accept(u, str(msg.get("code", "")), str(msg.get("hero", u.selected_hero)))
                    elif t == "match.rematch":
                        await send(await service.request_rematch(user.id, str(msg.get("match_id", ""))))
                    elif t == "training.start":
                        async with db.sessions() as s:
                            u = await s.get(User, user.id)
                        lm = await service.start_training(u, str(msg.get("hero", u.selected_hero)),
                                                          str(msg.get("difficulty", "normal")),
                                                          str(msg["boss"]) if msg.get("boss") else None)
                        await send(service.snapshot_for(user.id, lm.id))
                    elif t == "match.resync":
                        await send(service.snapshot_for(user.id, str(msg.get("match_id", ""))))
                    elif t in ("match.swap", "match.tap", "match.hammer", "match.shuffle", "match.ability", "match.forfeit"):
                        await send(await service.client_command(user.id, msg))
                    else:
                        await send({"t": "error", "code": "unknown_type", "ref": ref})
                except CommandError as e:
                    await send({"t": "error", "code": e.code, "ref": ref})
        except WebSocketDisconnect:
            pass
        finally:
            service.unsubscribe(user.id, send)

    return app


app = create_app()  # uvicorn app.main:app
