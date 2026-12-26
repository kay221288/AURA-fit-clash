"""HTTP hardening: headers, body cap, rate limits, safe errors, docs off."""

from __future__ import annotations

from dataclasses import replace

import httpx
import pytest
from fastapi.testclient import TestClient

from aura.main import create_app
from aura import security
from aura.security import RateLimiter, RateRule, bucket_for, caller_key, client_ip, content_security_policy
from aura.supabase import SupabaseError, _filter_value

from conftest import AUTH, SUPABASE

REST = f"{SUPABASE}/rest/v1"
A = "22222222-2222-4222-8222-222222222222"
B = "33333333-3333-4333-8333-333333333333"
VOTE = {"left": A, "right": B, "winner": A}


# -- headers and docs --------------------------------------------------------


def test_security_headers_on_every_response(client):
    response = client.get("/api/health")
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["x-frame-options"] == "DENY"
    assert "frame-ancestors 'none'" in response.headers["content-security-policy"]
    # Home's weather card asks for the player's location, so the site itself may use it.
    assert "geolocation=(self)" in response.headers["permissions-policy"]
    # The Clash tab's live mirror uses the camera, and C.L.O.S.E.T. voice commands use the microphone.
    assert "camera=(self)" in response.headers["permissions-policy"]
    assert "microphone=(self)" in response.headers["permissions-policy"]
    assert "strict-transport-security" not in response.headers


def test_hsts_behind_an_https_proxy(client):
    response = client.get("/api/health", headers={"X-Forwarded-Proto": "https"})
    assert response.headers["strict-transport-security"].startswith("max-age=")


def test_csp_allows_supabase_fonts_and_the_cutout_model_only():
    csp = content_security_policy("https://abc.supabase.co")
    assert "connect-src 'self' https://abc.supabase.co wss://abc.supabase.co https://huggingface.co https://*.hf.co https://api.open-meteo.com;" in csp
    assert "media-src 'self' blob:;" in csp
    # WebAssembly may compile, but no eval, inline or blob: scripts
    assert "script-src 'self' 'wasm-unsafe-eval';" in csp
    assert "https://fonts.gstatic.com" in csp


def test_api_docs_are_off_by_default(client):
    for path in ("/docs", "/redoc", "/openapi.json"):
        assert client.get(path).headers.get("content-type", "").startswith("application/json")
        assert client.get(path).status_code == 404


def test_api_docs_can_be_turned_on(settings, supabase):
    with TestClient(create_app(replace(settings, api_docs=True), start_jobs=False)) as client:
        assert client.get("/openapi.json").status_code == 200


# -- body cap ----------------------------------------------------------------


def test_declared_oversized_body_is_413(settings, supabase):
    with TestClient(create_app(replace(settings, max_upload_bytes=1000), start_jobs=False)) as client:
        files = {"image": ("a.jpg", b"x" * (2 * 1024 * 1024), "image/jpeg")}
        response = client.post("/api/items", headers=AUTH, data={"name": "Tee", "category": "top"}, files=files)
    assert response.status_code == 413


def test_streamed_oversized_body_is_413(settings, supabase):
    app = create_app(replace(settings, max_upload_bytes=1000), start_jobs=False)

    def chunks():
        for _ in range(40):
            yield b"y" * 65536

    with TestClient(app) as client:
        response = client.post(
            "/api/items", headers={**AUTH, "Content-Type": "multipart/form-data; boundary=zz"}, content=chunks()
        )
    assert response.status_code == 413


# -- rate limits -------------------------------------------------------------


def test_bucket_for_routes():
    assert bucket_for("GET", "/api/state") == "read" and bucket_for("GET", "/api/health") is None
    assert bucket_for("POST", "/api/votes") == "vote"
    assert bucket_for("POST", "/api/entries") == "upload"
    assert bucket_for("POST", "/api/items/detect") == "detect"
    assert bucket_for("POST", "/api/items") == "upload"
    assert bucket_for("POST", "/api/items/cutout") == "cutout"
    assert bucket_for("GET", "/api/weather") == "weather"
    assert bucket_for("GET", "/api/closet/tts") == "tts"
    assert bucket_for("DELETE", "/api/items/x") == "write"
    assert bucket_for("POST", "/assets/x.js") is None


def test_limiter_window_slides():
    now = [0.0]
    limiter = RateLimiter(rules={"vote": RateRule(2, 10)}, clock=lambda: now[0])
    assert limiter.check("k", "vote") == 0 and limiter.check("k", "vote") == 0
    assert limiter.check("k", "vote") == pytest.approx(10)
    assert limiter.check("other", "vote") == 0  # callers are separate
    now[0] = 10.5
    assert limiter.check("k", "vote") == 0


def test_caller_key_hashes_the_token():
    key = caller_key({"headers": [(b"authorization", b"Bearer secret-token")], "client": ("1.2.3.4", 1)})
    assert key.startswith("t:") and "secret-token" not in key
    assert caller_key({"headers": [], "client": ("1.2.3.4", 1)}) == "ip:1.2.3.4"


def test_client_ip_uses_the_proxy_appended_hop():
    scope = {"headers": [(b"x-forwarded-for", b"6.6.6.6, 9.9.9.9")], "client": ("6.6.6.6", 1)}
    assert client_ip(scope) == "9.9.9.9"
    assert client_ip({"headers": [], "client": ("1.2.3.4", 1)}) == "1.2.3.4"


def test_made_up_tokens_are_stopped_per_address(client, supabase):
    supabase.get(f"{SUPABASE}/auth/v1/user").mock(return_value=httpx.Response(401, json={"msg": "bad jwt"}))
    client.app.state.rate_limiter.rules["authfail"] = RateRule(3)
    codes = [client.get("/api/state", headers={"Authorization": f"Bearer fake-{n}"}).status_code for n in range(5)]
    assert codes == [401, 401, 401, 429, 429]
    assert supabase.calls.call_count == 3  # blocked attempts never reach Supabase Auth


def test_limiter_forgets_least_recently_seen(monkeypatch):
    monkeypatch.setattr(security, "MAX_KEYS", 4)
    limiter = RateLimiter(clock=lambda: 1.0)
    for key in ["a", "b", "c", "d"]:
        limiter.check(key, "write")
    limiter.check("a", "write")  # a is used again, so b is now the oldest
    limiter.check("e", "write")
    assert ("a", "write") in limiter.hits and ("b", "write") not in limiter.hits


def test_limiter_memory_is_capped(monkeypatch):
    monkeypatch.setattr(security, "MAX_KEYS", 100)
    limiter = RateLimiter(clock=lambda: 1.0)
    for n in range(500):
        limiter.check(f"k{n}", "write")
    assert len(limiter.hits) <= 100



def test_votes_over_the_limit_get_429(client, supabase):
    supabase.post(f"{REST}/rpc/aura_cast_vote").mock(return_value=httpx.Response(200, json={"id": "v"}))
    supabase.post(f"{REST}/rpc/aura_pair_split").mock(return_value=httpx.Response(200, json={"picked": 1, "total": 1}))
    client.app.state.rate_limiter.rules["vote"] = RateRule(3)
    codes = [client.post("/api/votes", headers=AUTH, json=VOTE).status_code for _ in range(4)]
    assert codes == [200, 200, 200, 429]
    blocked = client.post("/api/votes", headers=AUTH, json=VOTE)
    assert int(blocked.headers["retry-after"]) >= 1
    assert "Too many requests" in blocked.json()["detail"]


# -- error messages ----------------------------------------------------------


@pytest.mark.parametrize(
    ("body", "status", "shown"),
    [
        ({"message": 'duplicate key value violates unique constraint "aura_votes_pkey"', "code": "23505"}, 409,
         "That already exists."),
        ({"message": "permission denied for table aura_votes", "code": "42501"}, 403, "You are not allowed to do that."),
        ({"message": 'invalid input syntax for type uuid: "x"', "code": "22P02"}, 400,
         "That request could not be completed."),
        ({"message": "column aura_votes.secret does not exist", "code": "42703"}, 500,
         "AURA's database is busy. Try again in a moment."),
        ({"message": "You have already voted on this pair.", "code": "23505"}, 409,
         "You have already voted on this pair."),
    ],
)
def test_raw_database_errors_are_not_shown(client, supabase, body, status, shown):
    supabase.post(f"{REST}/rpc/aura_cast_vote").mock(return_value=httpx.Response(status, json=body))
    response = client.post("/api/votes", headers=AUTH, json=VOTE)
    assert response.json()["detail"] == shown


def test_unexpected_errors_are_a_plain_500(settings, supabase):
    app = create_app(settings, start_jobs=False)

    async def boom():
        raise RuntimeError("secret internals")

    app.add_api_route("/api/boom", boom)
    app.router.routes.insert(0, app.router.routes.pop())  # ahead of the site catch-all

    with TestClient(app, raise_server_exceptions=False) as client:
        response = client.get("/api/boom")
    assert response.status_code == 500
    assert "secret" not in response.text and "Traceback" not in response.text
    assert response.headers["x-content-type-options"] == "nosniff"  # caught inside the header middleware


def test_client_raised_messages_survive():
    assert SupabaseError("Sign in again to continue.", 401).public_message == "Sign in again to continue."
    assert SupabaseError("Could not reach Supabase. Try again in a moment.", 503).public_message.startswith("Could not")


# -- filters -----------------------------------------------------------------


def test_in_filter_refuses_quotes():
    assert _filter_value([A, B]) == f'in.("{A}","{B}")'
    with pytest.raises(ValueError):
        _filter_value(['a","b'])
