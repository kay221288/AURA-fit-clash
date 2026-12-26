"""Regression tests for caching, compression, auth token cache, and bounded state queries."""

from __future__ import annotations

import base64
import json
import time

import httpx
import pytest
import respx

from aura.deps import AuthCache
from aura.state import CLASH_FETCH_LIMIT, SUBMISSION_FETCH_LIMIT, load_store
from aura.supabase import Supabase

from conftest import AUTH, SUPABASE, USER_ID


def _fake_jwt(exp: float) -> str:
    header = base64.urlsafe_b64encode(json.dumps({"alg": "HS256"}).encode()).rstrip(b"=").decode()
    payload = base64.urlsafe_b64encode(json.dumps({"sub": USER_ID, "exp": exp}).encode()).rstrip(b"=").decode()
    return f"{header}.{payload}.sig"


def test_auth_cache_reuses_validated_token_and_respects_ttl():
    cache = AuthCache(ttl_seconds=0.05, max_entries=2)
    cache.set("tok-1", {"id": "u1"})
    assert cache.get("tok-1") == {"id": "u1"}
    time.sleep(0.06)
    assert cache.get("tok-1") is None


def test_auth_cache_evicts_oldest_and_skips_expired_jwt():
    cache = AuthCache(ttl_seconds=30.0, max_entries=2)
    cache.set("tok-1", {"id": "u1"})
    cache.set("tok-2", {"id": "u2"})
    cache.set("tok-3", {"id": "u3"})
    assert cache.get("tok-1") is None
    assert cache.get("tok-2") == {"id": "u2"}
    assert cache.get("tok-3") == {"id": "u3"}

    expired_jwt = _fake_jwt(time.time() - 10)
    cache.set(expired_jwt, {"id": "u4"})
    assert cache.get(expired_jwt) is None


def test_current_player_uses_auth_cache_across_requests(client, supabase):
    auth_route = supabase.get(f"{SUPABASE}/auth/v1/user").mock(
        return_value=httpx.Response(200, json={"id": USER_ID, "email": "ana@example.com"})
    )
    supabase.get(f"{SUPABASE}/rest/v1/profiles").mock(return_value=httpx.Response(200, json=[]))
    # Two authenticated requests with the same bearer token only hit /auth/v1/user once.
    r1 = client.get("/api/lessons", headers=AUTH)
    r2 = client.get("/api/lessons", headers=AUTH)
    assert r1.status_code == 200 and r2.status_code == 200
    assert auth_route.call_count == 1


def test_static_media_and_catalog_caching_and_gzip(settings, tmp_path, supabase):
    from fastapi.testclient import TestClient
    from aura.main import create_app

    dist = settings.static_dir
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<html>AURA</html>")
    (dist / "robots.txt").write_text("User-agent: *")
    (dist / "room.webp").write_bytes(b"RIFFwebp")
    (dist / "closet.glb").write_bytes(b"glTF")
    (settings.catalog_dir / "images").mkdir(parents=True)
    (settings.catalog_dir / "images" / "tee.png").write_bytes(b"png-bytes")

    app = create_app(settings, start_jobs=False)
    with TestClient(app) as client:
        assert "max-age=604800" in client.get("/room.webp").headers["cache-control"]
        assert "max-age=604800" in client.get("/closet.glb").headers["cache-control"]
        assert "max-age=604800" in client.get("/catalog/tee.png").headers["cache-control"]
        assert client.get("/robots.txt").headers["cache-control"] == "no-cache"
        assert client.get("/").headers["cache-control"] == "no-cache"

        # Large JSON payload is gzip-compressed when client accepts gzip.
        resp = client.get("/api/lessons", headers={**AUTH, "Accept-Encoding": "gzip"})
        assert resp.status_code == 200
        assert resp.headers.get("content-encoding") == "gzip"


@pytest.mark.anyio
async def test_load_store_bounds_clashes_and_submissions_queries(settings):
    captured = {}

    def record(name):
        def handler(request: httpx.Request) -> httpx.Response:
            captured[name] = dict(request.url.params)
            return httpx.Response(200, json=[])
        return handler

    with respx.mock(assert_all_called=False) as mock:
        mock.get(f"{SUPABASE}/rest/v1/clashes").mock(side_effect=record("clashes"))
        mock.get(f"{SUPABASE}/rest/v1/submissions").mock(side_effect=record("submissions"))
        mock.get(url__regex=rf"^{SUPABASE}/rest/v1/.*").mock(return_value=httpx.Response(200, json=[]))
        mock.post(url__regex=rf"^{SUPABASE}/rest/v1/rpc/.*").mock(return_value=httpx.Response(200, json=[]))
        async with httpx.AsyncClient() as http:
            await load_store(Supabase(settings, http), "tok", {"id": USER_ID, "email": "a@b.c"})

    assert captured["clashes"].get("limit") == str(CLASH_FETCH_LIMIT)
    assert captured["submissions"].get("limit") == str(SUBMISSION_FETCH_LIMIT)


def test_auth_cache_delete_and_erase_account_evict_token(client, supabase):
    auth_route = supabase.get(f"{SUPABASE}/auth/v1/user").mock(
        return_value=httpx.Response(200, json={"id": USER_ID, "email": "ana@example.com"})
    )
    supabase.post(f"{SUPABASE}/storage/v1/object/list/aura-media").mock(return_value=httpx.Response(200, json=[]))
    supabase.patch(f"{SUPABASE}/rest/v1/outfits").mock(return_value=httpx.Response(200, json=[]))
    supabase.delete(f"{SUPABASE}/rest/v1/royalties").mock(return_value=httpx.Response(200, json=[]))
    supabase.delete(f"{SUPABASE}/auth/v1/admin/users/{USER_ID}").mock(return_value=httpx.Response(200, json={}))

    # Prime AuthCache, then erase account -> next call must re-check /auth/v1/user rather than using stale cache.
    assert client.get("/api/lessons", headers=AUTH).status_code == 200
    assert auth_route.call_count == 1
    assert client.post("/api/account/erase", headers=AUTH, json={"confirm": "ERASE"}).status_code == 200
    auth_route.mock(return_value=httpx.Response(401, json={"msg": "user deleted"}))
    assert client.get("/api/lessons", headers=AUTH).status_code == 401
    assert auth_route.call_count == 2
