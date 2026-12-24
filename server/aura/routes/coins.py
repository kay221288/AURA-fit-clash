"""Clean Fit Coin endpoints: balance, Polar.sh Checkout sessions, and Standard Webhooks."""

from __future__ import annotations

from datetime import datetime, timezone

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field

from .. import coins
from ..config import Settings
from ..deps import Player, current_player, get_db, get_http, get_settings
from ..state import optional_select
from ..supabase import Supabase

router = APIRouter(prefix="/api/coins", tags=["coins"])


def _request_origin(request: Request) -> str:
    proto = request.headers.get("x-forwarded-proto", "").split(",")[0].strip().lower()
    if proto not in ("http", "https"):
        proto = request.url.scheme
    host = request.headers.get("host") or request.url.netloc
    return f"{proto}://{host}"


class CheckoutIn(BaseModel):
    pack_id: str = Field(..., min_length=1, max_length=40)


@router.get("")
async def get_coins(
    player: Player = Depends(current_player),
    db: Supabase = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    """Return the signed-in player's Clean Fit Coin balance and purchasable packs."""
    rows = await optional_select(
        db,
        "aura_coin_wallets",
        player.token,
        "user_id,paid_coins,last_free_used_on",
        {"user_id": player.id},
    )
    wallet = rows[0] if rows else None
    return coins.wallet_snapshot(
        wallet,
        datetime.now(timezone.utc),
        checkout_enabled=settings.has_coin_checkout,
        ai_enabled=settings.has_tidy_ai,
    )


@router.post("/checkout")
async def create_checkout(
    body: CheckoutIn,
    request: Request,
    player: Player = Depends(current_player),
    settings: Settings = Depends(get_settings),
    http: httpx.AsyncClient = Depends(get_http),
) -> dict:
    """Create a hosted Polar.sh Checkout Session for a Clean Fit Coin pack."""
    try:
        return await coins.create_polar_checkout(
            http,
            settings,
            user_id=player.id,
            email=player.user.get("email"),
            pack_id=body.pack_id,
            origin=_request_origin(request),
        )
    except coins.CoinError as exc:
        raise HTTPException(exc.status, str(exc)) from None


@router.post("/webhook")
async def polar_webhook(
    request: Request,
    webhook_id: str = Header("", alias="webhook-id"),
    webhook_timestamp: str = Header("", alias="webhook-timestamp"),
    webhook_signature: str = Header("", alias="webhook-signature"),
    db: Supabase = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    """Handle Polar.sh ``order.paid`` webhooks (Standard Webhooks) and credit coins idempotently."""
    payload = await request.body()
    try:
        event = coins.verify_polar_signature(
            payload,
            webhook_id=webhook_id,
            webhook_timestamp=webhook_timestamp,
            webhook_signature=webhook_signature,
            secret=settings.polar_webhook_secret,
        )
        paid = coins.parse_polar_paid_order(event, settings)
        if paid is None:
            return {"received": True, "ignored": True}
        result = await coins.credit_purchased_coins(
            db,
            settings,
            user_id=paid["user_id"],
            coins=paid["coins"],
            ref=paid["ref"],
            meta=paid["meta"],
        )
    except coins.CoinError as exc:
        raise HTTPException(exc.status, str(exc)) from None
    return {"received": True, "credited": bool(result.get("credited", True)), "pack": paid["pack_id"]}
