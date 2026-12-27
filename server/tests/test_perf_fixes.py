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


@pytest.mark.anyio
async def test_verify_entry_uses_precomputed_ai_photo_without_reencoding(jpeg, monkeypatch):
    from aura import verify as verify_mod
    from aura.ai.gemini import FitVerdict

    calls = 0

    def spy_for_ai(data):
        nonlocal calls
        calls += 1
        return b"reencoded"

    class FakeGemini:
        enabled = True
        model = "fake"

        async def verify_fit(self, refs, worn):
            self.seen_worn = worn
            return FitVerdict("pass", "ok", (1,))

    monkeypatch.setattr(verify_mod, "for_ai", spy_for_ai)
    gem = FakeGemini()
    res = await verify_mod.verify_entry(gem, [("top (top)", b"ref")], jpeg, ai_photo=b"precomputed")
    assert res.status == "pass"
    assert gem.seen_worn == b"precomputed"
    assert calls == 0


@pytest.mark.real_level
def test_enter_challenge_runs_require_clash_before_check_can_enter(client, supabase, jpeg):
    import re

    REST = f"{SUPABASE}/rest/v1"
    CHALLENGE_ID = "44444444-4444-4444-8444-444444444444"
    ITEM_ID = "22222222-2222-4222-8222-222222222222"
    ITEM2_ID = "33333333-3333-4333-8333-333333333333"

    supabase.get(f"{REST}/profiles").mock(
        return_value=httpx.Response(200, json=[{"clash_grandfathered": False, "placement_passed": False}])
    )
    supabase.get(f"{REST}/aura_rewards").mock(return_value=httpx.Response(200, json=[]))
    clashes_route = supabase.get(url__regex=rf"{re.escape(REST)}/clashes.*").mock(
        return_value=httpx.Response(200, json=[])
    )

    resp = client.post(
        "/api/entries",
        headers=AUTH,
        data={"challenge_id": CHALLENGE_ID, "item_ids": [ITEM_ID, ITEM2_ID]},
        files={"worn_photo": ("a.jpg", jpeg, "image/jpeg")},
    )
    assert resp.status_code == 403
    assert clashes_route.call_count == 0


def test_enter_challenge_shares_precomputed_ai_photo(client, supabase, monkeypatch, jpeg):
    import re
    from aura import blur_heads, images
    from aura.ai.gemini import API_ROOT
    from aura.routes import arena
    from aura.verify import Verification

    REST = f"{SUPABASE}/rest/v1"
    STORAGE = f"{SUPABASE}/storage/v1"
    GEMINI_ANY = rf"{re.escape(API_ROOT)}/models/[^/:]+:generateContent"
    CHALLENGE_ID = "44444444-4444-4444-8444-444444444444"
    ITEM_ID = "22222222-2222-4222-8222-222222222222"
    ITEM2_ID = "33333333-3333-4333-8333-333333333333"

    supabase.get(f"{REST}/items").mock(
        return_value=httpx.Response(
            200,
            json=[
                {"id": ITEM_ID, "name": "Tee", "category": "top", "color": "white", "image_url": f"{USER_ID}/wardrobe/1.jpg"},
                {"id": ITEM2_ID, "name": "Jeans", "category": "bottom", "color": "blue", "image_url": f"{USER_ID}/wardrobe/2.jpg"},
            ],
        )
    )
    supabase.get(f"{REST}/clashes").mock(
        return_value=httpx.Response(
            200,
            json=[{"id": CHALLENGE_ID, "is_active": True, "status": "open", "ends_at": "2999-01-01T00:00:00+00:00", "max_entries": 2}],
        )
    )
    supabase.get(f"{REST}/submissions").mock(return_value=httpx.Response(200, json=[]))
    supabase.get(url__regex=rf"{re.escape(STORAGE)}/object/authenticated/aura-media/.+").mock(
        return_value=httpx.Response(200, content=jpeg)
    )
    supabase.post(url__regex=rf"{re.escape(STORAGE)}/object/aura-media/.+").mock(
        return_value=httpx.Response(200, json={"Key": "ok"})
    )
    supabase.post(f"{REST}/rpc/aura_submit_verified_entry").mock(return_value=httpx.Response(200, json={"id": "e1"}))
    supabase.post(url__regex=GEMINI_ANY).mock(return_value=httpx.Response(200, json={}))

    seen = {}

    async def spy_verify(gemini, refs, worn_photo, ai_photo=None):
        seen["verify_ai_photo"] = ai_photo
        return Verification("pass", "ok", ("white Tee (top)", "blue Jeans (bottom)"))

    async def spy_blur(gemini, photo, ai_photo=None):
        seen["blur_ai_photo"] = ai_photo
        return photo, 0

    monkeypatch.setattr(arena, "verify_entry", spy_verify)
    monkeypatch.setattr(blur_heads, "blur_entry_photo", spy_blur)
    for_ai_calls = []
    orig_for_ai = images.for_ai

    def spy_arena_for_ai(data, max_side=images.AI_MAX_SIDE):
        out = orig_for_ai(data, max_side)
        for_ai_calls.append(out)
        return out

    monkeypatch.setattr(arena, "for_ai", spy_arena_for_ai)

    resp_200 = client.post(
        "/api/entries",
        headers=AUTH,
        data={"challenge_id": CHALLENGE_ID, "item_ids": [ITEM_ID, ITEM2_ID]},
        files={"worn_photo": ("a.jpg", jpeg, "image/jpeg")},
    )
    assert resp_200.status_code == 200
    assert len(for_ai_calls) == 1
    assert seen["verify_ai_photo"] == for_ai_calls[0]
    assert seen["blur_ai_photo"] == for_ai_calls[0]


@pytest.mark.anyio
async def test_signed_url_cache_reuses_isolates_and_invalidates(settings):
    from aura.supabase import SignedUrlCache

    cache = SignedUrlCache(max_entries=16, margin_seconds=10.0)
    with respx.mock(assert_all_called=False) as mock:
        sign_route = mock.post(f"{SUPABASE}/storage/v1/object/sign/aura-media").mock(
            side_effect=lambda req: httpx.Response(
                200,
                json=[
                    {"path": p, "signedURL": f"/object/sign/aura-media/{p}?tok={req.headers['authorization'][-4:]}"}
                    for p in json.loads(req.content)["paths"]
                ],
            )
        )
        del_route = mock.delete(f"{SUPABASE}/storage/v1/object/aura-media").mock(
            return_value=httpx.Response(200, json=[])
        )
        async with httpx.AsyncClient() as http:
            db = Supabase(settings, http, sign_cache=cache)
            first = await db.sign_many(["u1/wardrobe/a.jpg", "u1/wardrobe/b.jpg"], "tok-aaa1", cache_scope="u1")
            assert sign_route.call_count == 1
            # Second call with same paths hits cache: zero Storage HTTP requests.
            second = await db.sign_many(["u1/wardrobe/a.jpg", "u1/wardrobe/b.jpg"], "tok-aaa1", cache_scope="u1")
            assert second == first
            assert sign_route.call_count == 1
            # Different user scope never inherits u1's cached signed URL.
            other = await db.sign_many(["u1/wardrobe/a.jpg"], "tok-bbb2", cache_scope="u2")
            assert sign_route.call_count == 2
            assert other["u1/wardrobe/a.jpg"].endswith("bbb2")
            # Removing a path invalidates it from cache so a later call re-signs.
            await db.remove(["u1/wardrobe/a.jpg"], "tok-aaa1")
            assert del_route.call_count == 1
            await db.sign_many(["u1/wardrobe/a.jpg", "u1/wardrobe/b.jpg"], "tok-aaa1", cache_scope="u1")
            assert sign_route.call_count == 3
            last_req = json.loads(sign_route.calls[-1].request.content)
            assert last_req["paths"] == ["u1/wardrobe/a.jpg"]


def test_precompressed_static_assets_and_woff2_not_recompressed(settings, supabase):
    from fastapi.testclient import TestClient
    from aura.main import create_app
    from aura.static_compress import precompress_dir

    dist = settings.static_dir
    (dist / "assets").mkdir(parents=True)
    (dist / "fonts").mkdir(parents=True)
    (dist / "index.html").write_text("<html>AURA</html>")
    bundle = "console.log('aura');\n" * 200
    (dist / "assets" / "app.js").write_text(bundle)
    (dist / "fonts" / "dm-sans.woff2").write_bytes(b"wOF2" + bytes(range(256)) * 10)

    assert precompress_dir(dist) >= 1
    assert (dist / "assets" / "app.js.gz").is_file()
    assert not (dist / "fonts" / "dm-sans.woff2.gz").exists()

    app = create_app(settings, start_jobs=False)
    with TestClient(app) as client:
        gz_resp = client.get("/assets/app.js", headers={"Accept-Encoding": "gzip"})
        assert gz_resp.status_code == 200
        assert gz_resp.headers.get("content-encoding") == "gzip"
        assert "immutable" in gz_resp.headers["cache-control"]
        assert gz_resp.text == bundle

        plain_resp = client.get("/assets/app.js", headers={"Accept-Encoding": "identity"})
        assert plain_resp.status_code == 200
        assert plain_resp.headers.get("content-encoding") is None
        assert plain_resp.text == bundle

        # Direct requests to build-generated .gz sidecars are not exposed.
        assert client.get("/assets/app.js.gz").status_code == 404

        # WOFF2 is recognized as font/woff2 and never re-compressed by GZipMiddleware.
        font_resp = client.get("/fonts/dm-sans.woff2", headers={"Accept-Encoding": "gzip"})
        assert font_resp.status_code == 200
        assert font_resp.headers["content-type"].startswith("font/woff2")
        assert font_resp.headers.get("content-encoding") is None


def test_lessons_endpoint_supports_etag_304_and_cache_control(client, supabase):
    first = client.get("/api/lessons", headers={**AUTH, "Accept-Encoding": "gzip"})
    assert first.status_code == 200
    etag = first.headers.get("etag")
    assert etag
    assert "max-age=3600" in first.headers.get("cache-control", "")
    assert first.headers.get("content-encoding") == "gzip"

    second = client.get("/api/lessons", headers={**AUTH, "If-None-Match": etag})
    assert second.status_code == 304
    assert second.content == b""


def test_tidy_image_import_does_not_load_cv2_eagerly():
    import subprocess
    import sys

    code = "import sys, aura.ai.tidy_image; assert 'cv2' not in sys.modules, 'cv2 imported eagerly'"
    proc = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=False)
    assert proc.returncode == 0, proc.stderr
