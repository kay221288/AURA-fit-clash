"""Shared FastAPI dependencies: settings, clients and the signed-in player."""

from __future__ import annotations

import math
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


async def current_player(
    request: Request,
    authorization: str | None = Header(default=None),
    db: Supabase = Depends(get_db),
) -> Player:
    """Validate the access token with Supabase Auth on every request.

    The user id always comes from Supabase, never from the request body, so a
    player cannot act as someone else even on server-only functions.
    """
    token = bearer_token(authorization)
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
    return Player(id=user["id"], token=token, user=user)


def service_db(db: Supabase = Depends(get_db), settings: Settings = Depends(get_settings)) -> tuple[Supabase, str]:
    """Supabase plus the service-role key, for server-only database functions."""
    if not settings.has_service_role:
        raise HTTPException(
            503,
            "Challenge entries need SUPABASE_SERVICE_ROLE_KEY on the server. Ask the app owner to set it.",
        )
    return db, settings.service_role_key
