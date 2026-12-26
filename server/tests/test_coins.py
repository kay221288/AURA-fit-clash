"""Tests for Clean Fit Coins: daily allowance, Polar.sh Checkout, Standard Webhooks, and existing-piece tidy."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
from datetime import date, datetime, timezone

import httpx
import pytest
from fastapi.testclient import TestClient

from aura import coins, rules
from aura.config import Settings
from aura.main import create_app

from conftest import AUTH, SUPABASE, USER_ID

GEMINI_ANY = r"https://generativelanguage\.googleapis\.com/.*"
ITEM_ID = "22222222-2222-4222-8222-222222222222"


def _polar_headers(payload: bytes, secret: str, *, msg_id: str = "msg_1", ts: int | None = None) -> dict[str, str]:
    stamp = str(int(time.time()) if ts is None else ts)
    raw_key = base64.b64decode(secret[len("whsec_") :]) if secret.startswith("whsec_") else secret.encode("utf-8")
    signed = f"{msg_id}.{stamp}.".encode("utf-8") + payload
    digest = base64.b64encode(hmac.new(raw_key, signed, hashlib.sha256).digest()).decode("utf-8")
    return {
        "webhook-id": msg_id,
        "webhook-timestamp": stamp,
        "webhook-signature": f"v1,{digest}",
    }


# -- pure unit rules ---------------------------------------------------------


def test_daily_free_coin_does_not_stack_and_resets_next_utc_day():
    today = date(2026, 12, 25)
    assert rules.coin_balance(None, today) == {"free_today": 1, "paid": 0, "total": 1}
    assert rules.coin_balance({"paid_coins": 5, "last_free_used_on": "2026-12-25"}, today) == {
        "free_today": 0, "paid": 5, "total": 5,
    }
    # Used yesterday -> 1 free coin again today (never stacks to 2).
    assert rules.coin_balance({"paid_coins": 5, "last_free_used_on": "2026-12-24"}, today) == {
        "free_today": 1, "paid": 5, "total": 6,
    }


def test_wallet_snapshot_includes_polar_pack_catalog_and_utc_reset():
    now = datetime(2026, 12, 25, 14, 30, tzinfo=timezone.utc)
    snap = coins.wallet_snapshot({"paid_coins": 2, "last_free_used_on": "2026-12-25"}, now, checkout_enabled=True, ai_enabled=True)
    assert snap["freeToday"] == 0
    assert snap["paid"] == 2
    assert snap["total"] == 2
    assert snap["resetsAt"] == "2026-12-26T00:00:00Z"
    assert snap["checkoutEnabled"] is True
    assert snap["aiEnabled"] is True
    assert [p["id"] for p in snap["packs"]] == ["coin-5", "coin-15", "coin-40", "coin-100"]
    assert [p["price"] for p in snap["packs"]] == ["$1.99", "$4.99", "$9.99", "$19.99"]


def test_polar_standard_webhook_signature_and_replay_window():
    secret = "whsec_" + base64.b64encode(b"super-secret-polar-key-32-bytes!").decode("utf-8")
    payload = json.dumps({"type": "order.paid", "data": {"id": "ord_1"}}).encode("utf-8")
    now = 1_750_000_000
    headers = _polar_headers(payload, secret, ts=now)
    parsed = coins.verify_polar_signature(
        payload,
        webhook_id=headers["webhook-id"],
        webhook_timestamp=headers["webhook-timestamp"],
        webhook_signature=headers["webhook-signature"],
        secret=secret,
        now=now,
    )
    assert parsed["type"] == "order.paid"

    with pytest.raises(coins.CoinError) as bad_sig:
        coins.verify_polar_signature(
            payload,
            webhook_id=headers["webhook-id"],
            webhook_timestamp=headers["webhook-timestamp"],
            webhook_signature="v1,not-valid-signature",
            secret=secret,
            now=now,
        )
    assert bad_sig.value.status == 400

    old_headers = _polar_headers(payload, secret, ts=now - 600)
    with pytest.raises(coins.CoinError) as expired:
        coins.verify_polar_signature(
            payload,
            webhook_id=old_headers["webhook-id"],
            webhook_timestamp=old_headers["webhook-timestamp"],
            webhook_signature=old_headers["webhook-signature"],
            secret=secret,
            now=now,
        )
    assert expired.value.status == 400


# -- HTTP endpoints ----------------------------------------------------------


def test_get_coins_returns_balance_and_packs(client, supabase):
    supabase.get(f"{SUPABASE}/rest/v1/aura_coin_wallets").mock(
        return_value=httpx.Response(200, json=[{"user_id": USER_ID, "paid_coins": 4, "last_free_used_on": None}])
    )
    res = client.get("/api/coins", headers=AUTH)
    assert res.status_code == 200
    body = res.json()
    assert body["freeToday"] == 1
    assert body["paid"] == 4
    assert body["total"] == 5
    assert body["checkoutEnabled"] is False
    assert len(body["packs"]) == 4


def test_polar_checkout_creates_session_and_supports_sandbox(tmp_path, supabase):
    polar_settings = Settings(
        supabase_url=SUPABASE,
        anon_key="anon",
        service_role_key="service",
        gemini_api_key="g",
        polar_access_token="polar_oat_test",
        polar_webhook_secret="whsec_" + base64.b64encode(b"polar-secret").decode("utf-8"),
        polar_server="sandbox",
        polar_product_ids=(("coin-15", "prod_15_abc"),),
        public_app_url="https://aura.example",
        catalog_dir=tmp_path / "catalog",
        static_dir=tmp_path / "dist",
        run_jobs=False,
    )
    polar_route = supabase.post("https://sandbox-api.polar.sh/v1/checkouts/").mock(
        return_value=httpx.Response(201, json={"id": "chk_123", "url": "https://sandbox.polar.sh/checkout/chk_123"})
    )
    with TestClient(create_app(polar_settings, start_jobs=False)) as c:
        ok = c.post("/api/coins/checkout", headers=AUTH, json={"pack_id": "coin-15"})
        assert ok.status_code == 200
        assert ok.json()["checkoutUrl"] == "https://sandbox.polar.sh/checkout/chk_123"
        sent = json.loads(polar_route.calls.last.request.content)
        assert sent["products"] == ["prod_15_abc"]
        assert sent["external_customer_id"] == USER_ID
        assert sent["metadata"] == {"user_id": USER_ID, "pack_id": "coin-15", "coins": "15"}

        unlinked = c.post("/api/coins/checkout", headers=AUTH, json={"pack_id": "coin-40"})
        assert unlinked.status_code == 503

        bad = c.post("/api/coins/checkout", headers=AUTH, json={"pack_id": "fake-pack"})
        assert bad.status_code == 422


def test_checkout_without_polar_token_returns_503(client, supabase):
    res = client.post("/api/coins/checkout", headers=AUTH, json={"pack_id": "coin-5"})
    assert res.status_code == 503


def test_polar_checkout_surfaces_polar_error_reason(tmp_path, supabase):
    polar_settings = Settings(
        supabase_url=SUPABASE,
        anon_key="anon",
        service_role_key="service",
        gemini_api_key="g",
        polar_access_token='"Bearer polar_oat_test"',
        polar_server="production",
        polar_product_ids=(("coin-5", '"prod_5_abc"'),),
        public_app_url="aura.example",
        catalog_dir=tmp_path / "catalog",
        static_dir=tmp_path / "dist",
        run_jobs=False,
    )
    route = supabase.post("https://api.polar.sh/v1/checkouts/").mock(
        side_effect=[
            httpx.Response(401, json={"error": "invalid_token"}),
            httpx.Response(403, json={"detail": "Organization payments are not enabled yet"}),
            httpx.Response(422, json={"detail": [{"loc": ["body", "products"], "msg": "Product does not exist"}]}),
        ]
    )
    with TestClient(create_app(polar_settings, start_jobs=False)) as c:
        r401 = c.post("/api/coins/checkout", headers=AUTH, json={"pack_id": "coin-5"})
        assert r401.status_code == 503
        assert "Polar 401" in r401.json()["detail"]
        assert route.calls.last.request.headers["authorization"] == "Bearer polar_oat_test"
        sent = json.loads(route.calls.last.request.content)
        assert sent["products"] == ["prod_5_abc"]
        assert sent["success_url"].startswith("https://aura.example/wardrobe?")

        r403 = c.post("/api/coins/checkout", headers=AUTH, json={"pack_id": "coin-5"})
        assert r403.status_code == 503
        assert "403" in r403.json()["detail"]
        assert "Organization payments are not enabled yet" in r403.json()["detail"]

        r422 = c.post("/api/coins/checkout", headers=AUTH, json={"pack_id": "coin-5"})
        assert r422.status_code == 503
        assert "422" in r422.json()["detail"]
        assert "products: Product does not exist" in r422.json()["detail"]


def test_polar_webhook_credits_coins_and_rejects_bad_signature(tmp_path, supabase):
    secret = "whsec_" + base64.b64encode(b"live-polar-webhook-secret").decode("utf-8")
    polar_settings = Settings(
        supabase_url=SUPABASE,
        anon_key="anon",
        service_role_key="service",
        polar_access_token="polar_oat_live",
        polar_webhook_secret=secret,
        polar_product_ids=(("coin-15", "prod_15_live"),),
        catalog_dir=tmp_path / "catalog",
        static_dir=tmp_path / "dist",
        run_jobs=False,
    )
    credit_rpc = supabase.post(f"{SUPABASE}/rest/v1/rpc/aura_credit_purchased_coins").mock(
        return_value=httpx.Response(200, json={"credited": True, "free_today": 1, "paid": 15, "total": 16})
    )
    event = {
        "type": "order.paid",
        "data": {
            "id": "ord_polar_paid_1",
            "paid": True,
            "product_id": "prod_15_live",
            "total_amount": 499,
            "currency": "usd",
            "customer": {"external_id": USER_ID},
            "metadata": {"user_id": USER_ID, "pack_id": "coin-15", "coins": "15"},
        },
    }
    raw = json.dumps(event).encode("utf-8")
    with TestClient(create_app(polar_settings, start_jobs=False)) as c:
        bad = c.post(
            "/api/coins/webhook",
            content=raw,
            headers={"webhook-id": "msg_1", "webhook-timestamp": str(int(time.time())), "webhook-signature": "v1,wrong"},
        )
        assert bad.status_code == 400
        assert credit_rpc.call_count == 0

        ok = c.post("/api/coins/webhook", content=raw, headers=_polar_headers(raw, secret))
        assert ok.status_code == 200
        assert ok.json() == {"received": True, "credited": True, "pack": "coin-15"}
        assert credit_rpc.call_count == 1
        args = json.loads(credit_rpc.calls.last.request.content)
        assert args["p_user_id"] == USER_ID
        assert args["p_coins"] == 15
        assert args["p_ref"] == "polar:ord_polar_paid_1"


def test_tidy_existing_item_spends_coin_updates_row_and_keeps_original_photo(client, supabase, jpeg):
    supabase.get(f"{SUPABASE}/rest/v1/profiles").mock(
        return_value=httpx.Response(200, json=[{"aura_points": 200}])
    )
    supabase.get(f"{SUPABASE}/rest/v1/items").mock(
        return_value=httpx.Response(200, json=[{
            "id": ITEM_ID,
            "name": "Denim Jacket",
            "category": "outerwear",
            "color": "Blue",
            "image_url": f"{USER_ID}/wardrobe/orig.jpg",
            "photo_url": None,
        }])
    )
    supabase.get(f"{SUPABASE}/storage/v1/object/authenticated/aura-media/{USER_ID}/wardrobe/orig.jpg").mock(
        return_value=httpx.Response(200, content=jpeg)
    )
    spend = supabase.post(f"{SUPABASE}/rest/v1/rpc/aura_spend_tidy_coin").mock(
        return_value=httpx.Response(200, json={"source": "daily", "free_today": 0, "paid": 0, "total": 0})
    )
    supabase.post(url__regex=GEMINI_ANY).mock(return_value=httpx.Response(200, json={
        "candidates": [{"content": {"parts": [{"inlineData": {"mimeType": "image/jpeg", "data": base64.b64encode(jpeg).decode()}}]}}]
    }))
    upload = supabase.post(url__regex=rf"{SUPABASE}/storage/v1/object/aura-media/{USER_ID}/wardrobe/.*").mock(
        return_value=httpx.Response(200, json={"Key": "ok"})
    )
    patch = supabase.patch(f"{SUPABASE}/rest/v1/items").mock(
        return_value=httpx.Response(200, json=[{"id": ITEM_ID}])
    )
    supabase.post(f"{SUPABASE}/storage/v1/object/sign/aura-media").mock(
        side_effect=lambda req: httpx.Response(200, json=[
            {"path": p, "signedURL": f"/object/sign/aura-media/{p}?token=1"}
            for p in json.loads(req.content)["paths"]
        ])
    )

    res = client.post(f"/api/items/{ITEM_ID}/tidy", headers=AUTH)
    assert res.status_code == 200
    body = res.json()
    assert body["item"]["id"] == ITEM_ID
    assert body["item"]["ai_tidy"] is True
    assert body["item"]["image_url"].startswith(f"{SUPABASE}/storage/v1/object/sign/aura-media/")
    assert body["coins"]["total"] == 0
    assert spend.call_count == 1 and upload.call_count == 1
    assert patch.calls.last.request.headers["authorization"] == "Bearer service"
    patched = json.loads(patch.calls.last.request.content)
    assert patched["photo_url"] == f"{USER_ID}/wardrobe/orig.jpg"
    assert patched["image_url"] != patched["photo_url"]


def test_tidy_existing_item_refunds_and_discards_when_update_affects_no_row(client, supabase, jpeg):
    supabase.get(f"{SUPABASE}/rest/v1/profiles").mock(
        return_value=httpx.Response(200, json=[{"aura_points": 200}])
    )
    supabase.get(f"{SUPABASE}/rest/v1/items").mock(
        return_value=httpx.Response(200, json=[{
            "id": ITEM_ID,
            "name": "Denim Jacket",
            "category": "outerwear",
            "color": "Blue",
            "image_url": f"{USER_ID}/wardrobe/orig.jpg",
            "photo_url": None,
        }])
    )
    supabase.get(f"{SUPABASE}/storage/v1/object/authenticated/aura-media/{USER_ID}/wardrobe/orig.jpg").mock(
        return_value=httpx.Response(200, content=jpeg)
    )
    supabase.post(f"{SUPABASE}/rest/v1/rpc/aura_spend_tidy_coin").mock(
        return_value=httpx.Response(200, json={"source": "daily", "free_today": 0, "paid": 0, "total": 0})
    )
    refund = supabase.post(f"{SUPABASE}/rest/v1/rpc/aura_refund_tidy_coin").mock(
        return_value=httpx.Response(200, json={"refunded": True, "free_today": 1, "paid": 0, "total": 1})
    )
    supabase.post(url__regex=GEMINI_ANY).mock(return_value=httpx.Response(200, json={
        "candidates": [{"content": {"parts": [{"inlineData": {"mimeType": "image/jpeg", "data": base64.b64encode(jpeg).decode()}}]}}]
    }))
    upload = supabase.post(url__regex=rf"{SUPABASE}/storage/v1/object/aura-media/{USER_ID}/wardrobe/.*").mock(
        return_value=httpx.Response(200, json={"Key": "ok"})
    )
    remove = supabase.delete(f"{SUPABASE}/storage/v1/object/aura-media").mock(
        return_value=httpx.Response(200, json=[])
    )
    supabase.patch(f"{SUPABASE}/rest/v1/items").mock(return_value=httpx.Response(200, json=[]))

    res = client.post(f"/api/items/{ITEM_ID}/tidy", headers=AUTH)
    assert res.status_code == 404
    assert upload.call_count == 1
    assert remove.call_count == 1
    assert refund.call_count == 1


def test_tidy_existing_item_refunds_coin_if_gemini_fails(client, supabase, jpeg):
    supabase.get(f"{SUPABASE}/rest/v1/profiles").mock(
        return_value=httpx.Response(200, json=[{"aura_points": 200}])
    )
    supabase.get(f"{SUPABASE}/rest/v1/items").mock(
        return_value=httpx.Response(200, json=[{
            "id": ITEM_ID,
            "name": "Denim Jacket",
            "category": "outerwear",
            "color": "Blue",
            "image_url": f"{USER_ID}/wardrobe/orig.jpg",
            "photo_url": None,
        }])
    )
    supabase.get(f"{SUPABASE}/storage/v1/object/authenticated/aura-media/{USER_ID}/wardrobe/orig.jpg").mock(
        return_value=httpx.Response(200, content=jpeg)
    )
    supabase.post(f"{SUPABASE}/rest/v1/rpc/aura_spend_tidy_coin").mock(
        return_value=httpx.Response(200, json={"source": "daily", "free_today": 0, "paid": 0, "total": 0})
    )
    refund = supabase.post(f"{SUPABASE}/rest/v1/rpc/aura_refund_tidy_coin").mock(
        return_value=httpx.Response(200, json={"refunded": True, "free_today": 1, "paid": 0, "total": 1})
    )
    supabase.post(url__regex=GEMINI_ANY).mock(return_value=httpx.Response(500, text="boom"))

    res = client.post(f"/api/items/{ITEM_ID}/tidy", headers=AUTH)
    assert res.status_code == 503
    assert refund.call_count == 1
