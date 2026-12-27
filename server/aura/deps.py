"""Shared FastAPI dependencies: settings, clients and the signed-in player."""

from __future__ import annotations

import base64
import hashlib
import json
import math
import time
from collections import OrderedDict
from dataclasses import dataclass
from typing import Any

from fastapi import Depends, Header, HTTPException, Request

from .ai.gemini import Gemini
from .ai.removebg import RemoveBg
from .config import Settings
from .security import client_ip
from .supabase import Supabase, SupabaseError
from .weather import WeatherService


@dataclass(frozen=True)
class Player:
    """The signed-in player, as confirmed by Supabase Auth."""

    id: str
    token: str
    user: dict[str, Any]


def get_settings(request: Request) -> Settings:
    return request.app.state.settings


def get_db(request: Request) -> Supabase:
    db: Supabase | None = getattr(request.app.state, "db", None)
    if db is None:
        raise HTTPException(503, "The server is missing its Supabase settings.")
    return db


def get_gemini(request: Request) -> Gemini | None:
    return getattr(request.app.state, "gemini", None)


def get_removebg(request: Request) -> RemoveBg | None:
    return getattr(request.app.state, "removebg", None)


def get_http(request: Request):
    http = getattr(request.app.state, "http", None)
    if http is None:
        raise HTTPException(503, "The server isn't ready yet.")
    return http


def get_weather(request: Request) -> WeatherService:
    service = getattr(request.app.state, "weather", None)
    if service is None:
        raise HTTPException(503, "Weather is unavailable right now.")
    return service


def bearer_token(authorization: str | None) -> str:
    if not authorization:
        raise HTTPException(401, "Sign in to continue.")
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise HTTPException(401, "Sign in to continue.")
    return token.strip()


AUTH_CACHE_TTL_S = 180.0
AUTH_CACHE_MAX = 512


def _jwt_exp(token: str) -> float | None:
    """Best-effort decode of a JWT's ``exp`` claim (without trusting its signature)."""
    parts = token.split(".")
    if len(parts) != 3:
        return None
    try:
        padded = parts[1] + "=" * (-len(parts[1]) % 4)
        payload = json.loads(base64.urlsafe_b64decode(padded))
        exp = payload.get("exp")
        return float(exp) if isinstance(exp, (int, float)) else None
    except Exception:
        return None


class AuthCache:
    """Short-TTL in-memory cache of Supabase-validated bearer tokens.

    Avoids an 80-250ms round-trip to ``/auth/v1/user`` on every burst request while
    capping staleness to 30 seconds and never outliving the JWT's ``exp`` claim.
    """

    def __init__(self, ttl_seconds: float = AUTH_CACHE_TTL_S, max_entries: int = AUTH_CACHE_MAX) -> None:
        self.ttl_seconds = ttl_seconds
        self.max_entries = max_entries
        self._entries: OrderedDict[str, tuple[float, dict[str, Any]]] = OrderedDict()

    @staticmethod
    def _key(token: str) -> str:
        return hashlib.sha256(token.encode("utf-8")).hexdigest()

    def get(self, token: str) -> dict[str, Any] | None:
        key = self._key(token)
        item = self._entries.get(key)
        if item is None:
            return None
        expires_at, user = item
        if time.monotonic() >= expires_at:
            self._entries.pop(key, None)
            return None
        self._entries.move_to_end(key)
        return user

    def set(self, token: str, user: dict[str, Any]) -> None:
        now_mono = time.monotonic()
        ttl = self.ttl_seconds
        exp = _jwt_exp(token)
        if exp is not None:
            remaining = exp - time.time()
            if remaining <= 0:
                return
            ttl = min(ttl, remaining)
        key = self._key(token)
        self._entries[key] = (now_mono + ttl, user)
        self._entries.move_to_end(key)
        while len(self._entries) > self.max_entries:
            self._entries.popitem(last=False)

    def delete(self, token: str) -> None:
        self._entries.pop(self._key(token), None)


async def current_player(
    request: Request,
    authorization: str | None = Header(default=None),
    db: Supabase = Depends(get_db),
) -> Player:
    """Validate the access token with Supabase Auth (cached briefly per process).

    The user id always comes from Supabase, never from the request body, so a
    player cannot act as someone else even on server-only functions.
    """
    token = bearer_token(authorization)
    cache: AuthCache | None = getattr(request.app.state, "auth_cache", None)
    if cache is not None:
        cached = cache.get(token)
        if cached is not None:
            return Player(id=cached["id"], token=token, user=cached)
    limiter = getattr(request.app.state, "rate_limiter", None)
    address = f"ip:{client_ip(request.scope)}"
    # An address that keeps sending rejected tokens is stopped before another Auth round trip.
    if limiter and (wait := limiter.waiting(address, "authfail")):
        raise HTTPException(429, "Too many sign-in attempts. Wait a moment and try again.",
                            headers={"Retry-After": str(max(1, math.ceil(wait)))})
    try:
        user = await db.get_user(token)
    except SupabaseError as exc:
        if limiter and exc.status in (401, 403):
            limiter.check(address, "authfail")
        raise HTTPException(401 if exc.status in (401, 403) else exc.status, "Sign in again to continue.") from exc
    if cache is not None:
        cache.set(token, user)
    return Player(id=user["id"], token=token, user=user)


def service_db(db: Supabase = Depends(get_db), settings: Settings = Depends(get_settings)) -> tuple[Supabase, str]:
    """Supabase plus the service-role key, for server-only database functions."""
    if not settings.has_service_role:
        raise HTTPException(
            503,
            "This needs SUPABASE_SERVICE_ROLE_KEY on the server. Ask the app owner to set it.",
        )
    return db, settings.service_role_key
