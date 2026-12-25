"""Clean Fit Coins: daily free allowance, paid packs, and Polar.sh Merchant-of-Record Checkout.

Every balance change goes through the Postgres ``security definer`` RPCs
(``20261225120000_tidy_coins.sql``) using the service-role key, so browsers can
never forge balances or double-credit a checkout webhook.

Connecting live Polar.sh payments (supports Taiwan payouts & handles global tax):
    1. Create 4 one-time products in Polar Dashboard matching ``rules.COIN_PACKS``
       (5 / 15 / 40 / 100 Clean Fit Coins).
    2. Set ``POLAR_ACCESS_TOKEN``, ``POLAR_WEBHOOK_SECRET``, ``PUBLIC_APP_URL``,
       and ``POLAR_PRODUCT_COIN_5|15|40|100`` in Render / ``.env.local``.
       (Optional: set ``POLAR_SERVER=sandbox`` to test against ``sandbox-api.polar.sh``.)
    3. Point a Polar webhook for ``order.paid`` at ``POST /api/coins/webhook``.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import json
import logging
import time
from collections.abc import Mapping
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx

from . import rules
from .config import Settings
from .supabase import Supabase, SupabaseError

POLAR_TIMEOUT_S = 15.0
WEBHOOK_TOLERANCE_S = 300
logger = logging.getLogger(__name__)


class CoinError(Exception):
    """Domain error with an HTTP status code for API routes."""

    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


class InsufficientCoinsError(CoinError):
    def __init__(self, message: str = "No Clean Fit coins left. Buy a pack or come back tomorrow."):
        super().__init__(402, message)


def format_usd(cents: int) -> str:
    return f"${cents / 100:.2f}"


def pack_catalog() -> list[dict[str, Any]]:
    """UI-ready coin packs from ``rules.COIN_PACKS``."""
    out: list[dict[str, Any]] = []
    for pack in rules.COIN_PACKS:
        coins = int(pack["coins"])
        cents = int(pack["price_cents"])
        per_coin = cents / max(coins, 1)
        out.append(
            {
                "id": pack["id"],
                "name": pack["name"],
                "coins": coins,
                "priceCents": cents,
                "price": format_usd(cents),
                "perCoin": f"${per_coin / 100:.2f}/coin",
                "currency": pack["currency"],
                "badge": pack["badge"],
            }
        )
    return out


def next_utc_reset(now: datetime) -> str:
    """ISO-8601 timestamp of the next UTC midnight when the daily free coin refreshes."""
    utc_now = now.astimezone(timezone.utc) if now.tzinfo else now.replace(tzinfo=timezone.utc)
    tomorrow = datetime(utc_now.year, utc_now.month, utc_now.day, tzinfo=timezone.utc) + timedelta(days=1)
    return tomorrow.isoformat().replace("+00:00", "Z")


def wallet_snapshot(
    wallet: Mapping[str, Any] | None,
    now: datetime,
    *,
    checkout_enabled: bool = False,
    ai_enabled: bool = False,
) -> dict[str, Any]:
    """Shape an ``aura_coin_wallets`` row (or RPC reply) for ``/api/state`` and ``/api/coins``."""
    utc_now = now.astimezone(timezone.utc) if now.tzinfo else now.replace(tzinfo=timezone.utc)
    if wallet and "free_today" in wallet and "paid" in wallet:
        free_today = max(0, int(wallet.get("free_today") or 0))
        paid = max(0, int(wallet.get("paid") or 0))
        total = free_today + paid
        resets_at = str(wallet.get("resets_at") or next_utc_reset(utc_now))
    else:
        bal = rules.coin_balance(wallet, utc_now.date())
        free_today = bal["free_today"]
        paid = bal["paid"]
        total = bal["total"]
        resets_at = next_utc_reset(utc_now)
    return {
        "freeToday": free_today,
        "dailyAllowance": rules.DAILY_FREE_TIDY_COINS,
        "costPerTidy": rules.TIDY_COIN_COST,
        "paid": paid,
        "total": total,
        "resetsAt": resets_at,
        "packs": pack_catalog(),
        "checkoutEnabled": bool(checkout_enabled),
        "aiEnabled": bool(ai_enabled),
    }


async def spend_tidy_coin(db: Supabase, settings: Settings, user_id: str, ref: str) -> dict[str, Any]:
    """Atomically spend 1 Clean Fit coin (daily free first, then paid)."""
    if not settings.has_service_role:
        raise CoinError(503, "Coin ledger is not configured on this server yet.")
    try:
        result = await db.rpc(
            "aura_spend_tidy_coin",
            settings.service_role_key,
            {"p_user_id": user_id, "p_ref": ref},
        )
    except SupabaseError as exc:
        if "no clean fit coins" in exc.message.lower():
            raise InsufficientCoinsError() from None
        raise
    return result if isinstance(result, dict) else {}


async def refund_tidy_coin(db: Supabase, settings: Settings, user_id: str, ref: str) -> dict[str, Any] | None:
    """Idempotently refund a spent coin after a failed AI generation."""
    if not settings.has_service_role:
        return None
    try:
        result = await db.rpc(
            "aura_refund_tidy_coin",
            settings.service_role_key,
            {"p_user_id": user_id, "p_ref": ref},
        )
        return result if isinstance(result, dict) else None
    except SupabaseError:
        return None


async def credit_purchased_coins(
    db: Supabase,
    settings: Settings,
    *,
    user_id: str,
    coins: int,
    ref: str,
    meta: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    """Idempotently add purchased coins to a player's wallet."""
    if not settings.has_service_role:
        raise CoinError(503, "Coin ledger is not configured on this server yet.")
    result = await db.rpc(
        "aura_credit_purchased_coins",
        settings.service_role_key,
        {"p_user_id": user_id, "p_coins": int(coins), "p_ref": ref, "p_meta": dict(meta or {})},
    )
    return result if isinstance(result, dict) else {}


async def create_polar_checkout(
    http: httpx.AsyncClient,
    settings: Settings,
    *,
    user_id: str,
    email: str | None,
    pack_id: str,
    origin: str,
) -> dict[str, Any]:
    """Create a hosted Polar.sh Checkout Session (cards, Apple Pay, Google Pay) for one coin pack."""
    pack = rules.coin_pack(pack_id)
    if pack is None:
        raise CoinError(422, "Choose a valid Clean Fit coin pack.")
    if not settings.polar_access_token:
        raise CoinError(503, "Coin checkout is not connected yet. Add POLAR_ACCESS_TOKEN to enable payments.")
    product_id = settings.polar_product_for(pack["id"]).strip().strip('"').strip("'")
    if not product_id:
        raise CoinError(503, f"This coin pack is not linked to Polar yet ({pack['id']}).")

    base_url = (settings.public_app_url or origin).strip().strip('"').strip("'").rstrip("/")
    if base_url and "://" not in base_url:
        base_url = f"https://{base_url}"
    payload: dict[str, Any] = {
        "products": [product_id],
        "success_url": f"{base_url}/wardrobe?coins=success&pack={pack['id']}&checkout_id={{CHECKOUT_ID}}",
        "external_customer_id": user_id,
        "metadata": {
            "user_id": user_id,
            "pack_id": str(pack["id"]),
            "coins": str(pack["coins"]),
        },
    }
    if email:
        payload["customer_email"] = email

    token = settings.polar_access_token.strip().strip('"').strip("'")
    if token.lower().startswith("bearer "):
        token = token[7:].strip()

    try:
        response = await http.post(
            f"{settings.polar_api_base}/v1/checkouts/",
            headers={"Authorization": f"Bearer {token}"},
            json=payload,
            timeout=POLAR_TIMEOUT_S,
        )
    except httpx.TimeoutException as exc:
        raise CoinError(504, "Polar took too long to respond. Try again in a moment.") from exc
    except httpx.HTTPError as exc:
        raise CoinError(503, "Could not reach Polar right now.") from exc

    if response.status_code not in (200, 201):
        detail = _polar_error_detail(response)
        logger.warning(
            "Polar checkout failed: status=%s base=%s pack=%s detail=%s",
            response.status_code,
            settings.polar_api_base,
            pack["id"],
            detail or response.text[:300],
        )
        raise CoinError(503, _polar_checkout_error_message(response.status_code, detail))

    try:
        body = response.json()
    except ValueError as exc:
        raise CoinError(503, "Polar returned an unreadable reply.") from exc

    url = body.get("url")
    if not url:
        raise CoinError(503, "Polar did not return a checkout link.")
    return {"checkoutUrl": url, "sessionId": body.get("id", ""), "pack": pack["id"]}


def _polar_error_detail(response: httpx.Response) -> str:
    """Extract a short, safe error summary from a non-2xx Polar API response."""
    try:
        body = response.json()
    except ValueError:
        return ""
    if not isinstance(body, dict):
        return ""
    detail = body.get("detail")
    if isinstance(detail, str) and detail.strip():
        return detail.strip()[:180]
    if isinstance(detail, list):
        parts: list[str] = []
        for entry in detail[:3]:
            if isinstance(entry, dict):
                loc = ".".join(str(x) for x in (entry.get("loc") or []) if x != "body")
                msg = str(entry.get("msg") or "").strip()
                if loc and msg:
                    parts.append(f"{loc}: {msg}")
                elif msg:
                    parts.append(msg)
            elif isinstance(entry, str) and entry.strip():
                parts.append(entry.strip())
        if parts:
            return "; ".join(parts)[:180]
    for key in ("error_description", "message", "error"):
        val = body.get(key)
        if isinstance(val, str) and val.strip():
            return val.strip()[:180]
    return ""


def _polar_checkout_error_message(status: int, detail: str) -> str:
    """Turn a Polar checkout HTTP failure into an actionable error message."""
    if status == 401:
        return "Checkout auth failed (Polar 401). Check POLAR_ACCESS_TOKEN and POLAR_SERVER (sandbox vs production)."
    if status == 403:
        reason = detail or "token needs checkouts:write scope or Polar account payments are not approved yet"
        return f"Checkout blocked by Polar (403): {reason}."
    if status in (400, 404, 422):
        reason = detail or "check Polar product IDs and POLAR_SERVER"
        return f"Checkout rejected by Polar ({status}): {reason}."
    return f"Could not start checkout right now (Polar {status})."


def _polar_secret_candidates(secret: str) -> list[bytes]:
    """Standard Webhooks uses base64-decoded ``whsec_...`` keys; Polar also supports raw secret bytes."""
    cleaned = secret.strip()
    candidates: list[bytes] = []
    if cleaned.startswith("whsec_"):
        raw = cleaned[len("whsec_") :]
        try:
            candidates.append(base64.b64decode(raw, validate=True))
        except (binascii.Error, ValueError):
            pass
    elif cleaned.startswith("polar_whs_"):
        candidates.append(cleaned.encode("utf-8"))
        try:
            candidates.append(base64.b64decode(cleaned[len("polar_whs_") :], validate=True))
        except (binascii.Error, ValueError):
            pass
    else:
        try:
            candidates.append(base64.b64decode(cleaned, validate=True))
        except (binascii.Error, ValueError):
            pass
    raw_utf8 = cleaned.encode("utf-8")
    if raw_utf8 not in candidates:
        candidates.append(raw_utf8)
    return candidates


def verify_polar_signature(
    payload: bytes,
    *,
    webhook_id: str,
    webhook_timestamp: str,
    webhook_signature: str,
    secret: str,
    now: float | None = None,
    tolerance: int = WEBHOOK_TOLERANCE_S,
) -> dict[str, Any]:
    """Verify Standard Webhooks headers (``webhook-id``, ``webhook-timestamp``, ``webhook-signature``)."""
    if not secret:
        raise CoinError(503, "Polar webhook secret is not configured.")
    if not webhook_id or not webhook_timestamp or not webhook_signature:
        raise CoinError(400, "Missing Polar webhook signature headers.")

    try:
        timestamp = int(webhook_timestamp.strip())
    except ValueError:
        raise CoinError(400, "Invalid Polar webhook timestamp.") from None

    current = time.time() if now is None else float(now)
    if abs(current - timestamp) > tolerance:
        raise CoinError(400, "Polar webhook timestamp expired.")

    provided: list[str] = []
    for token in webhook_signature.split():
        version, sep, sig = token.partition(",")
        if sep and version == "v1" and sig:
            provided.append(sig)
    if not provided:
        raise CoinError(400, "Invalid Polar webhook signature header.")

    signed = f"{webhook_id.strip()}.{timestamp}.".encode("utf-8") + payload
    matched = False
    for key_bytes in _polar_secret_candidates(secret):
        expected = base64.b64encode(hmac.new(key_bytes, signed, hashlib.sha256).digest()).decode("utf-8")
        if any(hmac.compare_digest(expected, candidate) for candidate in provided):
            matched = True
            break
    if not matched:
        raise CoinError(400, "Polar webhook signature verification failed.")

    try:
        event = json.loads(payload.decode("utf-8"))
    except (UnicodeDecodeError, ValueError) as exc:
        raise CoinError(400, "Invalid webhook JSON payload.") from exc
    if not isinstance(event, dict):
        raise CoinError(400, "Invalid webhook event object.")
    return event


def parse_polar_paid_order(event: Mapping[str, Any], settings: Settings | None = None) -> dict[str, Any] | None:
    """Return credit details for a Polar ``order.paid`` event, or ``None`` to ignore other events."""
    if event.get("type") != "order.paid":
        return None
    order = event.get("data")
    if not isinstance(order, Mapping):
        return None
    if order.get("paid") is False:
        return None

    meta = order.get("metadata") or {}
    if not isinstance(meta, Mapping):
        meta = {}
    customer = order.get("customer") or {}
    if not isinstance(customer, Mapping):
        customer = {}

    user_id = str(
        meta.get("user_id")
        or customer.get("external_id")
        or order.get("external_customer_id")
        or ""
    ).strip()

    pack_id = str(meta.get("pack_id") or "").strip()
    if not pack_id and settings is not None:
        product_id = str(order.get("product_id") or (order.get("product") or {}).get("id") or "").strip()
        if product_id:
            pack_id = settings.pack_for_polar_product(product_id)

    pack = rules.coin_pack(pack_id)
    if not user_id or pack is None:
        raise CoinError(400, "Polar order is missing valid user or pack metadata.")

    order_id = str(order.get("id") or "").strip()
    if not order_id:
        raise CoinError(400, "Polar order is missing an id.")

    return {
        "user_id": user_id,
        "pack_id": pack["id"],
        "coins": int(pack["coins"]),
        "ref": f"polar:{order_id}",
        "meta": {
            "provider": "polar",
            "pack_id": pack["id"],
            "order_id": order_id,
            "product_id": order.get("product_id"),
            "total_amount": order.get("total_amount"),
            "currency": order.get("currency") or pack["currency"],
        },
    }
