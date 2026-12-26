"""The HTTP API through TestClient, with Supabase and Gemini mocked by respx."""

from __future__ import annotations

import json
import re
from dataclasses import replace

import httpx
import pytest
from fastapi.testclient import TestClient

from aura import rules
from aura.ai.gemini import API_ROOT
from aura.main import create_app
from aura.tidy import SUGGESTED, TidyResult

from conftest import AUTH, SUPABASE, USER_ID

REST = f"{SUPABASE}/rest/v1"
STORAGE = f"{SUPABASE}/storage/v1"
GEMINI = f"{API_ROOT}/models/gemini-flash-latest:generateContent"
GEMINI_ANY = rf"{re.escape(API_ROOT)}/models/[^/:]+:generateContent"
ITEM_ID = "22222222-2222-4222-8222-222222222222"
ITEM2_ID = "33333333-3333-4333-8333-333333333333"
CHALLENGE_ID = "44444444-4444-4444-8444-444444444444"
OTHER_USER = "99999999-9999-4999-8999-999999999999"


# -- helpers -------------------------------------------------------------------


def gemini_reply(data: dict | list) -> httpx.Response:
    return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": json.dumps(data)}]}}]})


def body_of(route) -> dict:
    return json.loads(route.calls.last.request.content)


@pytest.fixture
def upload(supabase):
    """Storage upload endpoint. Records every uploaded object path."""
    return supabase.post(url__regex=rf"{re.escape(STORAGE)}/object/aura-media/.+").mock(
        return_value=httpx.Response(200, json={"Key": "ok"})
    )


@pytest.fixture
def storage_remove(supabase):
    return supabase.delete(f"{STORAGE}/object/aura-media").mock(return_value=httpx.Response(200, json=[]))


def uploaded_paths(route) -> list[str]:
    return [call.request.url.path.split("/object/aura-media/", 1)[1] for call in route.calls]


def photo(data: bytes, name: str = "a.jpg") -> tuple[str, bytes, str]:
    return (name, data, "image/jpeg")


@pytest.fixture
def no_gemini_client(settings, supabase):
    with TestClient(create_app(replace(settings, gemini_api_key=""), start_jobs=False)) as test_client:
        yield test_client


# -- health and auth -----------------------------------------------------------


def test_health_flags(client):
    data = client.get("/api/health").json()
    assert data["ok"] is True
    assert data["features"] == {
        "supabase": True, "tidyCheck": True, "tidyImage": True, "coinCheckout": False,
        "cloudCutout": False, "catalog": False, "catalogSwap": False,
        "fitVerification": True, "entries": True, "themedChallenges": True,
    }


def test_health_flags_without_keys(settings, supabase):
    bare = replace(settings, service_role_key="", gemini_api_key="", gemini_tidy_api_key="", polar_access_token="", polar_product_ids=())
    with TestClient(create_app(bare, start_jobs=False)) as client:
        features = client.get("/api/health").json()["features"]
    assert not any(features[k] for k in ("tidyCheck", "tidyImage", "coinCheckout", "fitVerification", "entries", "themedChallenges"))


def test_requires_bearer_token(client):
    assert client.get("/api/state").status_code == 401
    assert client.get("/api/state", headers={"Authorization": "Basic abc"}).status_code == 401
    assert client.get("/api/state", headers={"Authorization": "Bearer "}).status_code == 401


def test_rejected_token_is_401(client, supabase):
    supabase.get(f"{SUPABASE}/auth/v1/user").mock(return_value=httpx.Response(401, json={"msg": "bad jwt"}))
    response = client.get("/api/state", headers=AUTH)
    assert response.status_code == 401 and response.json()["detail"] == "Sign in again to continue."


def test_missing_supabase_settings_is_503(settings):
    with TestClient(create_app(replace(settings, supabase_url="", anon_key=""), start_jobs=False)) as client:
        assert client.get("/api/state", headers=AUTH).status_code == 503


# -- state ---------------------------------------------------------------------


def test_state_happy_path(client, supabase):
    def rest(request):
        table = request.url.path.rsplit("/", 1)[1]
        if table == "profiles":
            return httpx.Response(200, json=[{"id": USER_ID, "username": "Ana", "aura_points": 150, "clash_grandfathered": True}])
        if table == "items":
            return httpx.Response(200, json=[{"id": ITEM_ID, "name": "Tee", "category": "top", "image_url": "/catalog/t.png"}])
        return httpx.Response(200, json=[])

    supabase.get(url__regex=rf"{re.escape(REST)}/\w+").mock(side_effect=rest)
    supabase.post(url__regex=rf"{re.escape(REST)}/rpc/\w+").mock(return_value=httpx.Response(200, json=[]))
    data = client.get("/api/state", headers=AUTH).json()
    assert data["name"] == "Ana" and data["userId"] == USER_ID
    # 150 lifetime AURA: level 1 (Stylist) from 100, 50 of the 400 to Curator (12%)
    assert data["auraPoints"] == 150 and data["level"]["level"] == 1 and data["aura"] == 12
    assert data["unlocks"]["clash"] is True and data["unlocks"]["duel"] is False
    assert data["wardrobe"][0]["image_url"] == "/catalog/t.png"
    assert {"matchups", "leaderboard", "lobby", "topPicks"} <= set(data)


# -- POST /api/items --------------------------------------------------------------


@pytest.fixture
def add_item_rpc(supabase):
    return supabase.post(f"{REST}/rpc/aura_add_item").mock(return_value=httpx.Response(200, json={"id": ITEM_ID}))


def test_add_item_without_photo(client, add_item_rpc, upload):
    response = client.post("/api/items", headers=AUTH, data={"name": "  Tee ", "category": "Top", "color": "white"})
    assert response.status_code == 200
    assert response.json() == {"item": {"id": ITEM_ID}, "tidy": None}
    assert body_of(add_item_rpc) == {"p_name": "Tee", "p_category": "top", "p_color": "white", "p_image_url": None}
    assert upload.call_count == 0


def test_add_item_photo_with_gemini_off_uploads_then_calls_rpc(no_gemini_client, add_item_rpc, upload, jpeg):
    response = no_gemini_client.post(
        "/api/items", headers=AUTH, data={"name": "Tee", "category": "top"}, files={"image": photo(jpeg)}
    )
    assert response.status_code == 200 and response.json()["tidy"]["status"] == "skipped"
    (path,) = uploaded_paths(upload)
    assert path.startswith(f"{USER_ID}/wardrobe/") and path.endswith(".webp")
    assert body_of(add_item_rpc)["p_image_url"] == path
    # Uploaded as the player, not with the service key.
    assert upload.calls.last.request.headers["authorization"] == "Bearer player-jwt"


def test_detect_items_lists_each_piece_and_stores_nothing(client, supabase, upload, jpeg):
    supabase.post(url__regex=GEMINI_ANY).mock(return_value=gemini_reply([
        {"name": "Navy blazer", "category": "outerwear", "color": "Navy", "box_2d": [100, 200, 600, 800]},
        {"name": "White sneakers", "category": "shoes", "color": "White", "box_2d": [850, 300, 990, 700]},
    ]))
    response = client.post("/api/items/detect", headers=AUTH, files={"image": photo(jpeg)})
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok" and [p["name"] for p in body["pieces"]] == ["Navy blazer", "White sneakers"]
    assert body["pieces"][0]["box"] == [0.2, 0.1, 0.8, 0.6]
    assert upload.call_count == 0


def test_detect_items_without_gemini_is_skipped(no_gemini_client, jpeg):
    response = no_gemini_client.post("/api/items/detect", headers=AUTH, files={"image": photo(jpeg)})
    assert response.status_code == 200 and response.json() == {"status": "skipped", "pieces": []}


def test_detect_items_gives_up_on_a_slow_gemini(client, jpeg, monkeypatch):
    import asyncio

    async def slow(self, photo):
        await asyncio.Event().wait()  # never answers (asyncio.sleep is made instant in conftest)

    monkeypatch.setattr("aura.ai.gemini.Gemini.detect_pieces", slow)
    monkeypatch.setattr("aura.routes.player.DETECT_TIMEOUT_S", 0.05)
    response = client.post("/api/items/detect", headers=AUTH, files={"image": photo(jpeg)})
    assert response.status_code == 200 and response.json() == {"status": "skipped", "pieces": []}


def test_detect_items_needs_a_photo_and_a_player(client):
    assert client.post("/api/items/detect").status_code in (401, 422)
    assert client.post("/api/items/detect", headers=AUTH, files={"image": ("a.jpg", b"", "image/jpeg")}).status_code == 422


def test_cutout_is_off_without_a_removebg_key(client, jpeg):
    response = client.post("/api/items/cutout", headers=AUTH, files={"image": photo(jpeg)})
    assert response.status_code == 503  # the browser then uses its own remover


def test_cutout_returns_removebg_png(settings, supabase, jpeg):
    png = b"\x89PNG\r\n\x1a\n" + b"0" * 20
    route = supabase.post("https://api.remove.bg/v1.0/removebg").mock(return_value=httpx.Response(200, content=png))
    with TestClient(create_app(replace(settings, removebg_api_key="rb"), start_jobs=False)) as keyed:
        response = keyed.post("/api/items/cutout", headers=AUTH, files={"image": photo(jpeg)})
        assert keyed.get("/api/health").json()["features"]["cloudCutout"] is True
    assert response.status_code == 200 and response.content == png and response.headers["content-type"] == "image/png"
    assert route.calls.last.request.headers["x-api-key"] == "rb"


def test_weather_combines_forecast_and_place(client, supabase):
    forecast = supabase.get(url__startswith="https://api.open-meteo.com/v1/forecast").mock(return_value=httpx.Response(200, json={
        "current": {"temperature_2m": 28.4, "weather_code": 61, "is_day": 1},
        "daily": {"temperature_2m_max": [31.2], "temperature_2m_min": [24.6], "precipitation_probability_max": [80]},
    }))
    supabase.get(url__startswith="https://nominatim.openstreetmap.org/reverse").mock(
        return_value=httpx.Response(200, json={"address": {"city": "Jakarta", "country_code": "id"}})
    )
    response = client.get("/api/weather", headers=AUTH, params={"lat": -6.20876, "lon": 106.84559})
    assert response.status_code == 200
    assert response.json() == {"temp": 28, "high": 31, "low": 25, "rain": 80, "code": 61, "label": "Rain",
                               "icon": "rain", "isDay": True, "place": "Jakarta, ID"}
    assert "latitude=-6.21" in str(forecast.calls.last.request.url)  # rounded before leaving the server
    client.get("/api/weather", headers=AUTH, params={"lat": -6.2091, "lon": 106.8461})
    assert forecast.call_count == 1  # same ~1 km cell: served from cache


def test_weather_validates_coordinates_and_reports_outages(client, supabase):
    assert client.get("/api/weather", headers=AUTH, params={"lat": 91, "lon": 0}).status_code == 422
    supabase.get(url__startswith="https://api.open-meteo.com/v1/forecast").mock(return_value=httpx.Response(500))
    supabase.get(url__startswith="https://nominatim.openstreetmap.org/reverse").mock(return_value=httpx.Response(500))
    supabase.get(url__startswith="https://api.met.no/").mock(return_value=httpx.Response(500))
    assert client.get("/api/weather", headers=AUTH, params={"lat": 10, "lon": 10}).status_code == 503


def test_weather_by_city(client, supabase):
    supabase.get(url__startswith="https://geocoding-api.open-meteo.com/v1/search").mock(
        return_value=httpx.Response(200, json={"results": [{"latitude": 48.8534, "longitude": 2.3488}]})
    )
    forecast = supabase.get(url__startswith="https://api.open-meteo.com/v1/forecast").mock(return_value=httpx.Response(200, json={
        "current": {"temperature_2m": 12.0, "weather_code": 3, "is_day": 1},
        "daily": {"temperature_2m_max": [14], "temperature_2m_min": [8]},
    }))
    supabase.get(url__startswith="https://nominatim.openstreetmap.org/reverse").mock(
        return_value=httpx.Response(200, json={"address": {"city": "Paris", "country_code": "fr"}})
    )
    response = client.get("/api/weather", headers=AUTH, params={"city": " Paris "})
    assert response.status_code == 200 and response.json()["place"] == "Paris, FR"
    assert "latitude=48.85" in str(forecast.calls.last.request.url)


def test_weather_needs_city_or_location(client, supabase):
    for params in ({}, {"city": "  "}, {"lat": 10}, {"city": "x" * 81}):
        response = client.get("/api/weather", headers=AUTH, params=params)
        assert response.status_code == 422
    assert client.get("/api/weather", headers=AUTH).json()["detail"] == "Give a city or a location."


def test_weather_unknown_city_is_404(client, supabase):
    supabase.get(url__startswith="https://geocoding-api.open-meteo.com/v1/search").mock(return_value=httpx.Response(200, json={}))
    supabase.get(url__startswith="https://nominatim.openstreetmap.org/search").mock(return_value=httpx.Response(200, json=[]))
    response = client.get("/api/weather", headers=AUTH, params={"city": "Nowhereville"})
    assert response.status_code == 404 and response.json()["detail"] == "We couldn't find that city."


def test_add_item_rejects_non_clothing_without_uploading(client, supabase, add_item_rpc, upload, jpeg):
    supabase.post(url__regex=GEMINI_ANY).mock(
        return_value=gemini_reply({"is_clothing": False, "messy": False, "category": "unknown", "description": "a cat"})
    )
    response = client.post(
        "/api/items", headers=AUTH, data={"name": "Cat", "category": "top"}, files={"image": photo(jpeg)}
    )
    assert response.status_code == 422 and "doesn't look like a clothing item" in response.json()["detail"]
    assert upload.call_count == 0 and add_item_rpc.call_count == 0


def test_add_item_detected_piece_skips_tidy_check(client, supabase, add_item_rpc, upload, jpeg):
    """The piece finder already read the photo as clothing, so no second Gemini call."""
    gemini = supabase.post(url__regex=GEMINI_ANY).mock(return_value=gemini_reply({"is_clothing": False}))
    response = client.post(
        "/api/items", headers=AUTH, data={"name": "Tee", "category": "top", "detected": "1"}, files={"image": photo(jpeg)}
    )
    assert response.status_code == 200 and response.json()["tidy"] is None
    assert gemini.call_count == 0 and upload.call_count == 1 and add_item_rpc.call_count == 1


def test_add_item_catalog_suggestion_keeps_the_players_photo(client, add_item_rpc, upload, jpeg, monkeypatch):
    async def fake_tidy(*args, **kwargs):
        return TidyResult(SUGGESTED, "suggested", catalog_url="/catalog/clean-tee.png", catalog_name="Clean Tee")

    monkeypatch.setattr("aura.routes.player.run_tidy_check", fake_tidy)
    response = client.post(
        "/api/items", headers=AUTH, data={"name": "Tee", "category": "top"}, files={"image": photo(jpeg)}
    )
    tidy = response.json()["tidy"]
    assert response.status_code == 200 and tidy["status"] == "suggested"
    assert tidy["catalog_url"] == "/catalog/clean-tee.png"
    assert upload.call_count == 1
    assert not body_of(add_item_rpc)["p_image_url"].startswith("/catalog/")


def test_add_item_rpc_failure_removes_uploaded_object(no_gemini_client, supabase, upload, storage_remove, jpeg):
    supabase.post(f"{REST}/rpc/aura_add_item").mock(
        return_value=httpx.Response(400, json={"message": "Your wardrobe is full.", "code": "P0001"})
    )
    response = no_gemini_client.post(
        "/api/items", headers=AUTH, data={"name": "Tee", "category": "top"}, files={"image": photo(jpeg)}
    )
    assert response.status_code == 400 and response.json()["detail"] == "Your wardrobe is full."
    (path,) = uploaded_paths(upload)
    assert body_of(storage_remove) == {"prefixes": [path]}


def test_add_item_bad_category_and_name(client, add_item_rpc):
    assert client.post("/api/items", headers=AUTH, data={"name": "Tee", "category": "hat"}).status_code == 422
    assert client.post("/api/items", headers=AUTH, data={"name": "  ", "category": "top"}).status_code == 422
    assert add_item_rpc.call_count == 0


def test_add_item_missing_field_message(client):
    response = client.post("/api/items", headers=AUTH, data={"category": "top"})
    assert response.status_code == 422 and response.json()["detail"] == "Missing name."


def test_add_item_unreadable_photo(no_gemini_client, add_item_rpc, upload, garbage):
    response = no_gemini_client.post(
        "/api/items", headers=AUTH, data={"name": "Tee", "category": "top"}, files={"image": photo(garbage)}
    )
    assert response.status_code == 422 and upload.call_count == 0


def test_add_item_too_large(settings, supabase, jpeg):
    small = replace(settings, max_upload_bytes=100)
    with TestClient(create_app(small, start_jobs=False)) as client:
        response = client.post(
            "/api/items", headers=AUTH, data={"name": "Tee", "category": "top"}, files={"image": photo(jpeg)}
        )
    assert response.status_code == 413


# -- DELETE /api/items/{id} -------------------------------------------------------


def test_delete_item_404_when_nothing_deleted(client, supabase, storage_remove):
    route = supabase.delete(f"{REST}/items").mock(return_value=httpx.Response(200, json=[]))
    assert client.delete(f"/api/items/{ITEM_ID}", headers=AUTH).status_code == 404
    params = route.calls.last.request.url.params
    # Scoped to both the id and the caller, so one player cannot delete another's piece.
    assert params["id"] == f"eq.{ITEM_ID}" and params["user_id"] == f"eq.{USER_ID}"
    assert storage_remove.call_count == 0


def test_delete_item_invalid_id(client):
    assert client.delete("/api/items/not-a-uuid", headers=AUTH).status_code == 422


def test_delete_item_removes_image_when_unused(client, supabase, storage_remove):
    path = f"{USER_ID}/wardrobe/x.jpg"
    supabase.delete(f"{REST}/items").mock(return_value=httpx.Response(200, json=[{"id": ITEM_ID, "image_url": path}]))
    in_use = supabase.get(f"{REST}/submissions").mock(return_value=httpx.Response(200, json=[]))
    assert client.delete(f"/api/items/{ITEM_ID}", headers=AUTH).json() == {"removed": ITEM_ID}
    assert json.loads(in_use.calls.last.request.url.params["entry_items"][3:]) == [{"image_path": path}]
    assert body_of(storage_remove) == {"prefixes": [path]}


def test_delete_item_keeps_image_used_by_a_submission(client, supabase, storage_remove):
    path = f"{USER_ID}/wardrobe/x.jpg"
    supabase.delete(f"{REST}/items").mock(return_value=httpx.Response(200, json=[{"id": ITEM_ID, "image_url": path}]))
    supabase.get(f"{REST}/submissions").mock(return_value=httpx.Response(200, json=[{"id": "s1"}]))
    assert client.delete(f"/api/items/{ITEM_ID}", headers=AUTH).status_code == 200
    assert storage_remove.call_count == 0


def test_delete_item_with_catalog_image_touches_no_storage(client, supabase, storage_remove):
    supabase.delete(f"{REST}/items").mock(
        return_value=httpx.Response(200, json=[{"id": ITEM_ID, "image_url": "/catalog/t.png"}])
    )
    subs = supabase.get(f"{REST}/submissions")
    assert client.delete(f"/api/items/{ITEM_ID}", headers=AUTH).status_code == 200
    assert subs.call_count == 0 and storage_remove.call_count == 0


# -- outfits and duels ----------------------------------------------------------


def test_outfit_requires_pieces(client):
    assert client.post("/api/outfits", headers=AUTH, json={"name": "x", "item_ids": []}).status_code == 422


def test_outfit_rejects_invalid_ids(client):
    response = client.post("/api/outfits", headers=AUTH, json={"item_ids": ["nope"]})
    assert response.status_code == 422 and "not valid" in response.json()["detail"]


def test_outfit_dedupes_ids_and_defaults_name(client, supabase):
    rpc = supabase.post(f"{REST}/rpc/aura_save_outfit").mock(return_value=httpx.Response(200, json={"id": "o1"}))
    response = client.post("/api/outfits", headers=AUTH, json={"item_ids": [ITEM_ID, ITEM_ID.upper(), ITEM2_ID]})
    assert response.json() == {"outfit": {"id": "o1"}}
    assert body_of(rpc) == {"p_name": "Untitled look", "p_item_ids": [ITEM_ID, ITEM2_ID]}


def test_outfit_with_one_piece_is_refused_before_the_database(client, supabase):
    rpc = supabase.post(f"{REST}/rpc/aura_save_outfit").mock(return_value=httpx.Response(200, json={"id": "o1"}))
    response = client.post("/api/outfits", headers=AUTH, json={"item_ids": [ITEM_ID]})
    assert response.status_code == 422
    assert response.json()["detail"] == f"A fit needs at least {rules.MIN_OUTFIT_PIECES} pieces from your wardrobe."
    # The same piece twice is still one piece.
    twice = client.post("/api/outfits", headers=AUTH, json={"item_ids": [ITEM_ID, ITEM_ID.upper()]})
    assert twice.status_code == 422 and "at least" in twice.json()["detail"]
    assert rpc.call_count == 0


def test_outfit_with_two_pieces_is_saved(client, supabase):
    rpc = supabase.post(f"{REST}/rpc/aura_save_outfit").mock(return_value=httpx.Response(200, json={"id": "o1"}))
    assert client.post("/api/outfits", headers=AUTH, json={"item_ids": [ITEM_ID, ITEM2_ID]}).status_code == 200
    assert rpc.call_count == 1


OUTFIT_ID = "55555555-5555-4555-8555-555555555555"


def test_remove_outfit_soft_deletes_through_the_rpc_as_the_player(client, supabase):
    rpc = supabase.post(f"{REST}/rpc/aura_remove_outfit").mock(
        return_value=httpx.Response(200, json={"id": OUTFIT_ID, "removed_at": "2026-11-22T10:00:00Z"})
    )
    delete = supabase.delete(f"{REST}/outfits").mock(return_value=httpx.Response(200, json=[]))
    response = client.delete(f"/api/outfits/{OUTFIT_ID.upper()}", headers=AUTH)
    assert response.status_code == 200 and response.json() == {"removed": OUTFIT_ID}
    assert body_of(rpc) == {"p_outfit_id": OUTFIT_ID}
    assert rpc.calls.last.request.headers["authorization"] == "Bearer player-jwt"
    # Never a hard delete: that would cascade to the look's clash entries.
    assert delete.call_count == 0


def test_remove_outfit_that_is_not_yours_is_404(client, supabase):
    # A composite return with no matching row comes back as all-null fields.
    supabase.post(f"{REST}/rpc/aura_remove_outfit").mock(
        return_value=httpx.Response(200, json={"id": None, "user_id": None, "removed_at": None})
    )
    assert client.delete(f"/api/outfits/{OUTFIT_ID}", headers=AUTH).status_code == 404


def test_remove_outfit_rejects_invalid_id(client):
    response = client.delete("/api/outfits/nope", headers=AUTH)
    assert response.status_code == 422 and "not valid" in response.json()["detail"]


def test_nul_characters_never_reach_the_database(client, supabase):
    """Postgres text cannot hold NUL, so the save would fail with a raw database error."""
    rpc = supabase.post(f"{REST}/rpc/aura_save_outfit").mock(return_value=httpx.Response(200, json={"id": "o1"}))
    assert client.post("/api/outfits", headers=AUTH, json={"name": "Den\x00im  look", "item_ids": [ITEM_ID, ITEM2_ID]}).status_code == 200
    assert body_of(rpc)["p_name"] == "Denim look"


def test_duel_theme_falls_back_to_everyday(client, supabase):
    rpc = supabase.post(f"{REST}/rpc/aura_create_duel").mock(return_value=httpx.Response(200, json={"id": "c1"}))
    assert client.post("/api/challenges", headers=AUTH, json={"title": "  Me   vs You ", "theme": "  vintage   denim "}).status_code == 200
    args = body_of(rpc)
    assert args["p_title"] == "Vintage denim" and args["p_theme"] == "vintage denim"
    assert args["p_max_entries"] == 2  # a 1v1 unless the creator lets more in
    assert args["p_duration_hours"] == 24  # the clock starts once the duel is full
    assert client.post("/api/challenges", headers=AUTH, json={"title": "Go", "theme": "   "}).status_code == 422
    client.post("/api/challenges", headers=AUTH, json={"title": "Go", "theme": "Night Out"})
    assert body_of(rpc)["p_theme"] == "night out"


@pytest.mark.parametrize("players, status", [(1, 422), (2, 200), (10, 200), (11, 422)])
def test_duel_takes_2_to_10_players(client, supabase, players, status):
    rpc = supabase.post(f"{REST}/rpc/aura_create_duel").mock(return_value=httpx.Response(200, json={"id": "c1"}))
    response = client.post("/api/challenges", headers=AUTH, json={"title": "Go", "theme": "everyday", "max_players": players})
    assert response.status_code == status
    if status == 200:
        assert body_of(rpc)["p_max_entries"] == players


@pytest.mark.parametrize("hours, status", [(1, 200), (6, 200), (24, 200), (72, 200), (168, 200), (0, 422), (5, 422), (169, 422)])
def test_duel_length_is_one_of_the_offered_choices(client, supabase, hours, status):
    rpc = supabase.post(f"{REST}/rpc/aura_create_duel").mock(return_value=httpx.Response(200, json={"id": "c1"}))
    response = client.post("/api/challenges", headers=AUTH, json={"title": "Go", "theme": "everyday", "hours": hours})
    assert response.status_code == status
    if status == 200:
        assert body_of(rpc)["p_duration_hours"] == hours


def test_duel_below_level_2_shows_the_database_message(client, supabase):
    supabase.post(f"{REST}/rpc/aura_create_duel").mock(
        return_value=httpx.Response(400, json={"code": "P0001", "message": "Reach level 2 to create a duel."})
    )
    response = client.post("/api/challenges", headers=AUTH, json={"title": "Go", "theme": "everyday"})
    assert response.status_code == 400 and "level 2" in response.text


def test_duel_is_named_by_its_theme(client, supabase):
    rpc = supabase.post(f"{REST}/rpc/aura_create_duel").mock(return_value=httpx.Response(200, json={"id": "c1"}))
    assert client.post("/api/challenges", headers=AUTH, json={"theme": "street style"}).status_code == 200
    assert body_of(rpc)["p_title"] == "Street style"


# -- POST /api/entries -----------------------------------------------------------


STORED_ITEM = {
    "id": ITEM_ID, "name": "Tee", "category": "top", "color": "white", "image_url": f"{USER_ID}/wardrobe/ref.jpg",
}
STORED_ITEM2 = {
    "id": ITEM2_ID, "name": "Jeans", "category": "bottom", "color": "blue", "image_url": f"{USER_ID}/wardrobe/ref2.jpg",
}


OPEN_CLASH = {
    "id": CHALLENGE_ID, "is_active": True, "status": "open", "ends_at": "2999-01-01T00:00:00+00:00",
    "entries_close_at": None, "max_entries": 2,
}


@pytest.fixture
def entry_env(supabase, upload, storage_remove, jpeg):
    """Own-wardrobe lookups, the reference photo download and the server-only RPC."""
    items = supabase.get(f"{REST}/items").mock(return_value=httpx.Response(200, json=[STORED_ITEM, STORED_ITEM2]))
    clash = supabase.get(f"{REST}/clashes").mock(return_value=httpx.Response(200, json=[OPEN_CLASH]))
    entries = supabase.get(f"{REST}/submissions").mock(return_value=httpx.Response(200, json=[]))
    supabase.get(url__regex=rf"{re.escape(STORAGE)}/object/authenticated/aura-media/.+").mock(
        return_value=httpx.Response(200, content=jpeg)
    )
    submit = supabase.post(f"{REST}/rpc/aura_submit_verified_entry").mock(
        return_value=httpx.Response(200, json={"id": "e1"})
    )
    return type(
        "Env", (),
        {"items": items, "clash": clash, "entries": entries, "submit": submit, "upload": upload, "remove": storage_remove},
    )


def enter(client, jpeg, **extra):
    data = {"challenge_id": CHALLENGE_ID, "item_ids": [ITEM_ID, ITEM2_ID], **extra}
    return client.post("/api/entries", headers=AUTH, data=data, files={"worn_photo": photo(jpeg)})


def test_entry_requires_worn_photo(client, entry_env):
    response = client.post("/api/entries", headers=AUTH, data={"challenge_id": CHALLENGE_ID, "item_ids": [ITEM_ID, ITEM2_ID]})
    assert response.status_code == 422 and "photo of yourself" in response.json()["detail"]
    assert entry_env.submit.call_count == 0


def test_entry_with_unowned_items_is_rejected(client, entry_env, jpeg):
    entry_env.items.mock(return_value=httpx.Response(200, json=[]))
    response = enter(client, jpeg)
    assert response.status_code == 422 and "own wardrobe" in response.json()["detail"]
    assert entry_env.upload.call_count == 0 and entry_env.submit.call_count == 0


def test_entry_with_one_non_dress_piece_is_refused_before_upload(client, supabase, entry_env, jpeg):
    entry_env.items.mock(return_value=httpx.Response(200, json=[STORED_ITEM]))
    gemini = supabase.post(url__regex=GEMINI_ANY).mock(return_value=httpx.Response(500))
    response = enter(client, jpeg, item_ids=[ITEM_ID])
    assert response.status_code == 422
    assert response.json()["closet"]["issue"] == "need_two" and response.json()["closet"]["verdict"] == "blocked"
    assert entry_env.upload.call_count == 0 and entry_env.submit.call_count == 0 and gemini.call_count == 0


def test_blurry_selfie_is_refused_before_upload_or_gemini(client, supabase, entry_env, jpeg):
    import cv2
    import numpy as np

    frame = np.full((480, 360, 3), 200, np.uint8)
    cv2.rectangle(frame, (110, 60), (250, 300), (40, 30, 90), -1)
    blurred = cv2.GaussianBlur(frame, (0, 0), 12)
    gemini = supabase.post(url__regex=GEMINI_ANY).mock(return_value=httpx.Response(500))
    response = enter(client, cv2.imencode(".jpg", blurred)[1].tobytes())
    assert response.status_code == 422 and "blurry" in response.json()["detail"]
    closet = response.json()["closet"]
    assert closet["verdict"] == "photo" and closet["issue"] == "blur" and closet["line"]
    assert entry_env.upload.call_count == 0 and entry_env.submit.call_count == 0 and gemini.call_count == 0


def test_entry_with_a_single_dress_is_accepted(client, supabase, entry_env, jpeg):
    dress = {**STORED_ITEM, "name": "Gown", "category": "dress"}
    entry_env.items.mock(return_value=httpx.Response(200, json=[dress]))
    supabase.post(url__regex=GEMINI_ANY).mock(
        return_value=gemini_reply({"verdict": "pass", "reason": "Match.", "matched_pieces": [0], "unlisted_items": []})
    )
    response = enter(client, jpeg, item_ids=[ITEM_ID])
    assert response.status_code == 200 and entry_env.submit.call_count == 1


def test_blocking_rack_is_refused_before_upload_or_gemini(client, supabase, entry_env, jpeg):
    shoes = {**STORED_ITEM2, "name": "Boots", "category": "shoes"}
    entry_env.items.mock(return_value=httpx.Response(200, json=[STORED_ITEM, shoes]))
    gemini = supabase.post(url__regex=GEMINI_ANY).mock(return_value=httpx.Response(500))
    response = enter(client, jpeg)
    assert response.status_code == 422 and "top and a bottom" in response.json()["detail"]
    closet = response.json()["closet"]
    assert closet["issue"] == "no_base" and closet["line"]
    assert entry_env.upload.call_count == 0 and entry_env.submit.call_count == 0 and gemini.call_count == 0


def test_entry_with_a_removed_outfit_is_refused_before_upload_or_gemini(client, supabase, entry_env, jpeg):
    supabase.get(f"{REST}/outfits").mock(
        return_value=httpx.Response(200, json=[{"id": OUTFIT_ID, "item_ids": [ITEM_ID], "removed_at": "2026-11-22T00:00:00+00:00"}])
    )
    gemini = supabase.post(url__regex=GEMINI_ANY).mock(return_value=httpx.Response(500))
    response = client.post(
        "/api/entries", headers=AUTH, data={"challenge_id": CHALLENGE_ID, "outfit_id": OUTFIT_ID},
        files={"worn_photo": photo(jpeg)},
    )
    assert response.status_code == 422 and "erased" in response.json()["detail"]
    assert entry_env.upload.call_count == 0 and entry_env.submit.call_count == 0 and gemini.call_count == 0


def test_no_pieces_is_refused_before_upload_or_gemini(client, supabase, entry_env, jpeg):
    gemini = supabase.post(url__regex=GEMINI_ANY).mock(return_value=httpx.Response(500))
    response = client.post(
        "/api/entries", headers=AUTH, data={"challenge_id": CHALLENGE_ID}, files={"worn_photo": photo(jpeg)}
    )
    assert response.status_code == 422 and "at least two pieces" in response.json()["detail"]
    assert response.json()["closet"]["issue"] == "empty"
    assert entry_env.upload.call_count == 0 and entry_env.submit.call_count == 0 and gemini.call_count == 0


def test_entry_that_fails_verification_is_rejected_and_photo_removed(client, supabase, entry_env, jpeg):
    supabase.post(url__regex=GEMINI_ANY).mock(
        return_value=gemini_reply(
            {"verdict": "fail", "reason": "Nice jacket.", "matched_pieces": [2], "unlisted_items": ["denim jacket"]}
        )
    )
    response = enter(client, jpeg)
    assert response.status_code == 422
    body = response.json()
    assert body["verification"]["status"] == "fail" and "denim jacket" in body["detail"]
    assert body["closet"]["verdict"] == "mismatch" and body["closet"]["slots"] == [0]
    (worn,) = uploaded_paths(entry_env.upload)
    assert worn.startswith(f"{USER_ID}/worn/")
    assert body_of(entry_env.remove) == {"prefixes": [worn]}
    assert entry_env.submit.call_count == 0


def test_entry_pass_uses_service_key_and_auth_user_id(client, supabase, entry_env, jpeg):
    supabase.post(url__regex=GEMINI_ANY).mock(
        return_value=gemini_reply({"verdict": "pass", "reason": "Matches.", "matched_pieces": [1, 2], "unlisted_items": []})
    )
    # A hostile form tries to enter as someone else; it must be ignored.
    response = enter(client, jpeg, user_id=OTHER_USER, p_user_id=OTHER_USER, outfit_name="  My   look ")
    assert response.status_code == 200
    assert response.json()["entry"] == {"id": "e1"} and response.json()["verification"]["status"] == "pass"
    assert response.json()["closet"]["verdict"] == "verified"

    request = entry_env.submit.calls.last.request
    assert request.headers["authorization"] == "Bearer service"
    args = json.loads(request.content)
    assert args["p_user_id"] == USER_ID != OTHER_USER
    assert args["p_clash_id"] == CHALLENGE_ID and args["p_item_ids"] == [ITEM_ID, ITEM2_ID] and args["p_outfit_id"] is None
    assert args["p_outfit_name"] == "My look"
    assert args["p_worn_photo_path"] == uploaded_paths(entry_env.upload)[0]
    assert args["p_verification"]["matched"] == ["white Tee (top)", "blue Jeans (bottom)"]
    assert args["p_verification"]["photo_check"]["status"] == "ok"
    # Reads of the player's own data used the player's token, never the service key.
    assert entry_env.items.calls.last.request.headers["authorization"] == "Bearer player-jwt"
    assert entry_env.remove.call_count == 0


def test_entry_with_outfit_sends_outfit_id_not_items(client, supabase, entry_env, jpeg):
    outfit_id = "55555555-5555-4555-8555-555555555555"
    supabase.get(f"{REST}/outfits").mock(
        return_value=httpx.Response(200, json=[{"id": outfit_id, "item_ids": [ITEM_ID, ITEM2_ID]}])
    )
    supabase.post(url__regex=GEMINI_ANY).mock(
        return_value=gemini_reply({"verdict": "pass", "reason": "Matches.", "matched_pieces": [1, 2], "unlisted_items": []})
    )
    response = client.post(
        "/api/entries", headers=AUTH, data={"challenge_id": CHALLENGE_ID, "outfit_id": outfit_id},
        files={"worn_photo": photo(jpeg)},
    )
    assert response.status_code == 200 and response.json()["verification"]["status"] == "pass"
    args = body_of(entry_env.submit)
    assert args["p_outfit_id"] == outfit_id and args["p_item_ids"] is None


def test_entry_with_an_erased_look_is_refused_before_upload(client, supabase, entry_env, jpeg):
    outfit_id = "55555555-5555-4555-8555-555555555555"
    supabase.get(f"{REST}/outfits").mock(
        return_value=httpx.Response(
            200, json=[{"id": outfit_id, "item_ids": [ITEM_ID, ITEM2_ID], "removed_at": "2026-11-22T10:00:00Z"}]
        )
    )
    response = client.post(
        "/api/entries", headers=AUTH, data={"challenge_id": CHALLENGE_ID, "outfit_id": outfit_id},
        files={"worn_photo": photo(jpeg)},
    )
    assert response.status_code == 422 and "erased" in response.json()["detail"]
    assert entry_env.upload.call_count == 0 and entry_env.submit.call_count == 0


def test_entry_database_error_removes_worn_photo(client, supabase, entry_env, jpeg):
    supabase.post(url__regex=GEMINI_ANY).mock(
        return_value=gemini_reply({"verdict": "unsure", "reason": "Dark.", "matched_pieces": [], "unlisted_items": []})
    )
    entry_env.submit.mock(return_value=httpx.Response(400, json={"message": "This challenge is full.", "code": "P0001"}))
    response = enter(client, jpeg)
    assert response.status_code == 400 and response.json()["detail"] == "This challenge is full."
    assert body_of(entry_env.remove) == {"prefixes": uploaded_paths(entry_env.upload)}


def test_entry_without_service_key_is_503(settings, supabase, entry_env, jpeg):
    with TestClient(create_app(replace(settings, service_role_key=""), start_jobs=False)) as client:
        response = enter(client, jpeg)
    assert response.status_code == 503 and "SUPABASE_SERVICE_ROLE_KEY" in response.json()["detail"]
    assert entry_env.upload.call_count == 0


def test_busy_verification_refuses_entry_instead_of_letting_it_in(client, supabase, entry_env, jpeg):
    """With Gemini switched on, "skipped" must not become a bypass."""
    supabase.post(url__regex=GEMINI_ANY).mock(return_value=httpx.Response(429))
    response = enter(client, jpeg)
    assert response.status_code == 503 and "Try again" in response.json()["detail"]
    assert response.json()["closet"]["verdict"] == "busy"
    assert entry_env.submit.call_count == 0
    assert body_of(entry_env.remove) == {"prefixes": uploaded_paths(entry_env.upload)}


def test_unsure_verification_lets_entry_in(client, supabase, entry_env, jpeg):
    supabase.post(url__regex=GEMINI_ANY).mock(
        return_value=gemini_reply({"verdict": "unsure", "reason": "Dark.", "matched_pieces": [], "unlisted_items": []})
    )
    response = enter(client, jpeg)
    assert response.status_code == 200 and response.json()["verification"]["status"] == "unsure"


def test_piece_without_photo_is_refused_before_any_upload(client, entry_env, jpeg):
    entry_env.items.mock(return_value=httpx.Response(200, json=[{**STORED_ITEM, "image_url": None}, STORED_ITEM2]))
    response = enter(client, jpeg)
    assert response.status_code == 422 and "photo to every piece" in response.json()["detail"]
    assert entry_env.upload.call_count == 0


def test_no_gemini_key_accepts_entry_unverified(settings, supabase, entry_env, jpeg):
    with TestClient(create_app(replace(settings, gemini_api_key=""), start_jobs=False)) as client:
        response = enter(client, jpeg)
    assert response.status_code == 200 and response.json()["verification"]["status"] == "skipped"


def test_entry_blurs_detected_head_into_separate_display_photo(client, supabase, entry_env, jpeg):
    supabase.post(url__regex=GEMINI_ANY).mock(
        side_effect=[
            gemini_reply({"verdict": "pass", "reason": "Matches.", "matched_pieces": [1, 2], "unlisted_items": []}),
            gemini_reply([{"box_2d": [100, 200, 300, 400]}]),
        ]
    )
    response = enter(client, jpeg)
    assert response.status_code == 200
    worn, display = uploaded_paths(entry_env.upload)
    assert worn != display and worn.startswith(f"{USER_ID}/worn/") and display.startswith(f"{USER_ID}/worn/")
    args = body_of(entry_env.submit)
    assert args["p_worn_photo_path"] == worn and args["p_display_photo_path"] == display


def test_entry_blurs_via_opencv_when_gemini_is_off(settings, supabase, entry_env, jpeg, monkeypatch):
    from aura import blur_heads

    monkeypatch.setattr(blur_heads, "detect_heads_opencv", lambda data: [(0.1, 0.1, 0.4, 0.4)])
    with TestClient(create_app(replace(settings, gemini_api_key=""), start_jobs=False)) as client:
        response = enter(client, jpeg)
    assert response.status_code == 200
    worn, display = uploaded_paths(entry_env.upload)
    assert worn != display and body_of(entry_env.submit)["p_display_photo_path"] == display


def test_entry_database_error_removes_both_worn_and_display_photos(client, supabase, entry_env, jpeg):
    supabase.post(url__regex=GEMINI_ANY).mock(
        side_effect=[
            gemini_reply({"verdict": "pass", "reason": "Matches.", "matched_pieces": [1, 2], "unlisted_items": []}),
            gemini_reply([{"box_2d": [100, 200, 300, 400]}]),
        ]
    )
    entry_env.submit.mock(return_value=httpx.Response(400, json={"message": "This challenge is full.", "code": "P0001"}))
    response = enter(client, jpeg)
    assert response.status_code == 400
    removed = [json.loads(call.request.content)["prefixes"][0] for call in entry_env.remove.calls]
    assert set(removed) == set(uploaded_paths(entry_env.upload)) and len(removed) == 2


@pytest.mark.parametrize(
    "clash, existing, message",
    [
        ({**OPEN_CLASH, "status": "voting"}, [], "closed"),
        ({**OPEN_CLASH, "entries_close_at": "2000-01-01T00:00:00+00:00"}, [], "closed"),
        ({**OPEN_CLASH, "ends_at": "2000-01-01T00:00:00+00:00"}, [], "ended"),
        (OPEN_CLASH, [{"id": "a"}, {"id": "b"}], "already entered"),
    ],
)
def test_doomed_entries_stop_before_upload_or_gemini(client, entry_env, jpeg, clash, existing, message):
    """Cheap checks run first, so a doomed entry never spends Gemini quota."""
    entry_env.clash.mock(return_value=httpx.Response(200, json=[clash]))
    entry_env.entries.mock(return_value=httpx.Response(200, json=existing))
    response = enter(client, jpeg)
    assert response.status_code == 409 and message in response.json()["detail"]
    assert entry_env.upload.call_count == 0


def test_unknown_challenge_is_404(client, entry_env, jpeg):
    entry_env.clash.mock(return_value=httpx.Response(200, json=[]))
    assert enter(client, jpeg).status_code == 404


# -- votes, critiques, error pass-through ------------------------------------------


def test_vote_calls_rpc_as_the_player(client, supabase):
    rpc = supabase.post(f"{REST}/rpc/aura_cast_vote").mock(return_value=httpx.Response(200, json={"id": "v1"}))
    split = supabase.post(f"{REST}/rpc/aura_pair_split").mock(return_value=httpx.Response(200, json={"picked": 3, "total": 4}))
    response = client.post("/api/votes", headers=AUTH, json={"left": ITEM_ID, "right": ITEM2_ID, "winner": ITEM2_ID})
    assert response.json() == {"vote": {"id": "v1"}, "split": {"picked": 3, "total": 4, "percent": 75, "verdict": "with"}}
    assert body_of(rpc) == {"p_left": ITEM_ID, "p_right": ITEM2_ID, "p_winner": ITEM2_ID}
    assert rpc.calls.last.request.headers["authorization"] == "Bearer player-jwt"
    # the split is read as the player too, and only after the vote
    assert body_of(split) == {"p_left": ITEM_ID, "p_right": ITEM2_ID}
    assert split.calls.last.request.headers["authorization"] == "Bearer player-jwt"


@pytest.mark.parametrize("reply", [httpx.Response(404, json={"message": "no such function"}), httpx.ConnectError("down")])
def test_vote_stands_when_the_split_cannot_be_read(client, supabase, reply):
    supabase.post(f"{REST}/rpc/aura_cast_vote").mock(return_value=httpx.Response(200, json={"id": "v1"}))
    supabase.post(f"{REST}/rpc/aura_pair_split").mock(side_effect=[reply])
    response = client.post("/api/votes", headers=AUTH, json={"left": ITEM_ID, "right": ITEM2_ID, "winner": ITEM2_ID})
    assert response.status_code == 200
    assert response.json() == {"vote": {"id": "v1"}, "split": None}


def test_vote_with_invalid_id_is_422(client):
    response = client.post("/api/votes", headers=AUTH, json={"left": "x", "right": ITEM2_ID, "winner": ITEM2_ID})
    assert response.status_code == 422


def test_critique_tags_are_filtered_and_deduped(client, supabase):
    rpc = supabase.post(f"{REST}/rpc/aura_add_vote_critique").mock(return_value=httpx.Response(200, json={"id": "k"}))
    response = client.post(
        "/api/critiques", headers=AUTH,
        json={"vote_id": ITEM_ID, "tags": ["Color", "color", "bogus"], "body": "  Nice   palette "},
    )
    assert response.status_code == 200
    assert body_of(rpc) == {"p_vote_id": ITEM_ID, "p_tags": ["color"], "p_body": "Nice palette"}


def test_critique_allows_at_most_three_tags(client):
    response = client.post("/api/critiques", headers=AUTH, json={"vote_id": ITEM_ID, "tags": ["a", "b", "c", "d"]})
    assert response.status_code == 422


@pytest.mark.parametrize("status", [400, 404, 409])
def test_supabase_messages_pass_through_verbatim(client, supabase, status):
    supabase.post(f"{REST}/rpc/aura_cast_vote").mock(
        return_value=httpx.Response(status, json={"message": "You already voted on this pair.", "code": "P0001"})
    )
    response = client.post("/api/votes", headers=AUTH, json={"left": ITEM_ID, "right": ITEM2_ID, "winner": ITEM_ID})
    assert response.status_code == status
    assert response.json() == {"detail": "You already voted on this pair.", "code": "P0001"}


def test_supabase_outage_is_503(client, supabase):
    supabase.post(f"{REST}/rpc/aura_cast_vote").mock(side_effect=httpx.ConnectError("down"))
    response = client.post("/api/votes", headers=AUTH, json={"left": ITEM_ID, "right": ITEM2_ID, "winner": ITEM_ID})
    assert response.status_code == 503


# -- job trigger -------------------------------------------------------------------


def test_tick_is_404_without_a_configured_secret(client):
    assert client.post("/internal/jobs/tick", headers={"X-Aura-Job-Secret": "x"}).status_code == 404


def test_tick_wrong_or_missing_secret_is_403(settings, supabase):
    with TestClient(create_app(replace(settings, job_secret="s3cret"), start_jobs=False)) as client:
        assert client.post("/internal/jobs/tick").status_code == 403
        assert client.post("/internal/jobs/tick", headers={"X-Aura-Job-Secret": "wrong"}).status_code == 403


def test_tick_with_right_secret_runs_the_job(settings, supabase):
    supabase.get(f"{REST}/clashes").mock(return_value=httpx.Response(200, json=[]))
    rpc = supabase.post(f"{REST}/rpc/aura_create_themed_challenge").mock(return_value=httpx.Response(200, json={}))
    supabase.post(url__regex=GEMINI_ANY).mock(return_value=httpx.Response(429))  # Gemini busy -> built-in themes
    with TestClient(create_app(replace(settings, job_secret="s3cret"), start_jobs=False)) as client:
        response = client.post("/internal/jobs/tick", headers={"X-Aura-Job-Secret": "s3cret"})
    assert response.status_code == 200
    report = response.json()
    assert len(report["created"]) == 2 and report["themes_from"] == "built-in"
    assert rpc.calls.last.request.headers["authorization"] == "Bearer service"


# -- the website ---------------------------------------------------------------------


@pytest.fixture
def built(settings, tmp_path):
    dist = settings.static_dir
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<html>AURA</html>")
    (dist / "assets" / "x.js").write_text("console.log(1)")
    (dist / "robots.txt").write_text("User-agent: *")
    (tmp_path / "secret.txt").write_text("TOP SECRET")
    (settings.catalog_dir / "images").mkdir(parents=True)
    (settings.catalog_dir / "images" / "tee.png").write_bytes(b"png-bytes")


def test_unknown_api_path_is_json_404(built, client):
    for path in ("/api/unknown", "/internal/nothing"):
        response = client.get(path)
        assert response.status_code == 404 and response.json() == {"detail": "Not found."}


def test_index_is_served_without_cache(built, client):
    for path in ("/", "/battle/anything"):
        response = client.get(path)
        assert response.status_code == 200 and "AURA" in response.text
        assert response.headers["cache-control"] == "no-cache"


@pytest.mark.parametrize("path", ["/llms-full.txt", "/.well-known/ard.json", "/favicon.ico"])
def test_missing_files_are_404_not_the_app_page(built, client, path):
    """Crawlers and Lighthouse read a 200 HTML page here as a broken robots/llms/ARD file."""
    assert client.get(path).status_code == 404


def test_hashed_assets_are_immutable(built, client):
    response = client.get("/assets/x.js")
    assert response.text == "console.log(1)"
    assert "immutable" in response.headers["cache-control"] and "max-age=31536000" in response.headers["cache-control"]


def test_other_static_files_are_not_cached(built, client):
    response = client.get("/robots.txt")
    assert response.text == "User-agent: *" and response.headers["cache-control"] == "no-cache"


@pytest.mark.parametrize("path", ["/../secret.txt", "/%2e%2e/secret.txt", "/assets/../../secret.txt", "/..%2fsecret.txt"])
def test_path_traversal_is_refused(built, client, path):
    response = client.get(path)
    assert "TOP SECRET" not in response.text


def test_site_not_built_message(client):
    response = client.get("/")
    assert response.status_code == 404 and "not built yet" in response.json()["detail"]


def test_catalog_images_are_served(built, client):
    response = client.get("/catalog/tee.png")
    assert response.status_code == 200 and response.content == b"png-bytes"


def test_catalog_not_mounted_without_images(client):
    assert client.get("/catalog/tee.png").status_code == 404


# -- Clean Fit AI tidy photos (1 coin per garment, server Gemini key) ------------------


def test_tidy_image_spends_one_coin_and_returns_a_checked_image(client, supabase, jpeg):
    import base64

    spend = supabase.post(f"{SUPABASE}/rest/v1/rpc/aura_spend_tidy_coin").mock(
        return_value=httpx.Response(200, json={"source": "daily", "free_today": 0, "paid": 2, "total": 2})
    )
    route = supabase.post(url__regex=GEMINI_ANY).mock(return_value=httpx.Response(200, json={
        "candidates": [{"content": {"parts": [{"inlineData": {"mimeType": "image/jpeg", "data": base64.b64encode(jpeg).decode()}}]}}]
    }))
    response = client.post("/api/items/tidy-image", headers=AUTH, files={"image": photo(jpeg)})
    assert response.status_code == 200 and response.headers["content-type"] == "image/webp"
    assert response.headers["x-coins-total"] == "2"
    assert response.headers["x-coins-free-today"] == "0"
    assert response.headers["x-coins-paid"] == "2"
    assert spend.call_count == 1
    assert route.calls.last.request.headers["x-goog-api-key"] == "g"


@pytest.mark.parametrize("status", [401, 403, 429, 500])
def test_tidy_image_provider_errors_refund_coin_and_never_echo_key(client, supabase, jpeg, status):
    supabase.post(f"{SUPABASE}/rest/v1/rpc/aura_spend_tidy_coin").mock(
        return_value=httpx.Response(200, json={"source": "daily", "free_today": 0, "paid": 0, "total": 0})
    )
    refund = supabase.post(f"{SUPABASE}/rest/v1/rpc/aura_refund_tidy_coin").mock(
        return_value=httpx.Response(200, json={"refunded": True, "free_today": 1, "paid": 0, "total": 1})
    )
    supabase.post(url__regex=GEMINI_ANY).mock(return_value=httpx.Response(status, text="secret server-key-g"))
    response = client.post("/api/items/tidy-image", headers=AUTH, files={"image": photo(jpeg)})
    assert response.status_code == 503 and "server-key-g" not in response.text
    assert refund.call_count == 1


def test_tidy_image_returns_402_when_out_of_coins(client, supabase, jpeg):
    supabase.post(f"{SUPABASE}/rest/v1/rpc/aura_spend_tidy_coin").mock(
        return_value=httpx.Response(400, json={"message": "No Clean Fit coins left. Buy a pack or come back tomorrow."})
    )
    response = client.post("/api/items/tidy-image", headers=AUTH, files={"image": photo(jpeg)})
    assert response.status_code == 402
    assert "coin" in response.json()["detail"].lower()


def test_add_item_with_ai_image_keeps_the_real_photo(no_gemini_client, add_item_rpc, upload, jpeg):
    response = no_gemini_client.post(
        "/api/items", headers=AUTH, data={"name": "Tee", "category": "top"},
        files={"image": photo(jpeg, "ai.jpg"), "photo": photo(jpeg, "real.jpg")},
    )
    assert response.status_code == 200 and upload.call_count == 2
    shown, real = uploaded_paths(upload)
    args = body_of(add_item_rpc)
    assert args["p_image_url"] == shown and args["p_photo_url"] == real


def test_add_item_without_ai_image_sends_four_arguments(no_gemini_client, add_item_rpc, upload, jpeg):
    """Plain saves keep working against the older four-argument function during a rollout."""
    no_gemini_client.post("/api/items", headers=AUTH, data={"name": "Tee", "category": "top"}, files={"image": photo(jpeg)})
    assert "p_photo_url" not in body_of(add_item_rpc)


def test_delete_item_always_removes_the_real_photo(client, supabase, storage_remove):
    shown, real = f"{USER_ID}/wardrobe/ai.jpg", f"{USER_ID}/wardrobe/real.jpg"
    supabase.delete(f"{REST}/items").mock(
        return_value=httpx.Response(200, json=[{"id": ITEM_ID, "image_url": shown, "photo_url": real}])
    )
    supabase.get(f"{REST}/submissions").mock(return_value=httpx.Response(200, json=[{"id": "s1"}]))  # AI image in an entry
    client.delete(f"/api/items/{ITEM_ID}", headers=AUTH)
    assert [json.loads(call.request.content) for call in storage_remove.calls] == [{"prefixes": [real]}]


# -- practice votes ----------------------------------------------------------------

PRACTICE = [
    {"id": "met-01", "file": "met-01.webp", "title": "A", "event": "Met Gala"},
    {"id": "met-02", "file": "met-02.webp", "title": "B", "event": "Met Gala"},
]


@pytest.fixture
def practice_looks(monkeypatch):
    monkeypatch.setattr("aura.practice.load_manifest", lambda path=None: PRACTICE)


def test_practice_vote_calls_rpcs_as_the_player(client, supabase, practice_looks):
    rpc = supabase.post(f"{REST}/rpc/aura_cast_practice_vote").mock(
        return_value=httpx.Response(200, json={"id": "p1", "pair_key": "met-01:met-02"})
    )
    split = supabase.post(f"{REST}/rpc/aura_practice_split").mock(return_value=httpx.Response(200, json={"picked": 1, "total": 4}))
    response = client.post("/api/practice-votes", headers=AUTH, json={"left": "met-01", "right": "met-02", "winner": "met-02"})
    assert response.json() == {
        "vote": {"id": "p1", "pair_key": "met-01:met-02"},
        "split": {"picked": 1, "total": 4, "percent": 25, "verdict": "against"},
    }
    # the vote runs with the service key and the token's user id; the split reads as the player
    assert body_of(rpc) == {"p_user_id": USER_ID, "p_left": "met-01", "p_right": "met-02", "p_winner": "met-02"}
    assert rpc.calls.last.request.headers["authorization"] == "Bearer service"
    assert split.calls.last.request.headers["authorization"] == "Bearer player-jwt"
    assert body_of(split) == {"p_pair_key": "met-01:met-02"}


def test_practice_vote_stands_when_the_split_cannot_be_read(client, supabase, practice_looks):
    supabase.post(f"{REST}/rpc/aura_cast_practice_vote").mock(return_value=httpx.Response(200, json={"id": "p1"}))
    supabase.post(f"{REST}/rpc/aura_practice_split").mock(return_value=httpx.Response(404, json={"message": "nope"}))
    response = client.post("/api/practice-votes", headers=AUTH, json={"left": "met-01", "right": "met-02", "winner": "met-01"})
    assert response.status_code == 200 and response.json()["split"] is None


@pytest.mark.parametrize(
    "body",
    [
        {"left": "met-01", "right": "met-01", "winner": "met-01"},
        {"left": "met-01", "right": "met-02", "winner": "met-03"},
        {"left": "met-01", "right": "met-99", "winner": "met-01"},
    ],
)
def test_practice_vote_rejects_bad_pairs_with_400(client, practice_looks, body):
    assert client.post("/api/practice-votes", headers=AUTH, json=body).status_code == 400


def test_practice_vote_without_service_key_is_503(settings, supabase, practice_looks):
    with TestClient(create_app(replace(settings, service_role_key=""), start_jobs=False)) as client:
        response = client.post("/api/practice-votes", headers=AUTH, json={"left": "met-01", "right": "met-02", "winner": "met-01"})
    assert response.status_code == 503


# -- POST /api/account/erase -------------------------------------------------------


@pytest.fixture
def erase_mocks(supabase):
    class Mocks:
        pass

    m = Mocks()
    m.listing = supabase.post(url__regex=rf"{re.escape(STORAGE)}/object/list/aura-media").mock(
        side_effect=lambda req: httpx.Response(
            200, json=[{"name": "a.jpg", "id": "1"}, {"name": "folder", "id": None}]
        )
    )
    m.remove = supabase.delete(f"{STORAGE}/object/aura-media").mock(return_value=httpx.Response(200, json=[]))
    m.outfits = supabase.patch(f"{REST}/outfits").mock(return_value=httpx.Response(200, json=[]))
    m.royalties = supabase.delete(f"{REST}/royalties").mock(return_value=httpx.Response(200, json=[]))
    m.user = supabase.delete(f"{SUPABASE}/auth/v1/admin/users/{USER_ID}").mock(return_value=httpx.Response(200, json={}))
    return m


def test_erase_requires_confirm_word(client, erase_mocks):
    response = client.post("/api/account/erase", json={"confirm": "nope"}, headers=AUTH)
    assert response.status_code == 422 and response.json()["detail"] == "Type ERASE to confirm."
    assert erase_mocks.user.call_count == 0


def test_erase_unavailable_without_service_key(settings, supabase):
    with TestClient(create_app(replace(settings, service_role_key=""), start_jobs=False)) as c:
        response = c.post("/api/account/erase", json={"confirm": "ERASE"}, headers=AUTH)
    assert response.status_code == 503


def test_erase_happy_path_ignores_body_user(client, erase_mocks):
    response = client.post(
        "/api/account/erase", json={"confirm": " erase ", "user_id": OTHER_USER}, headers=AUTH
    )
    assert response.status_code == 200 and response.json() == {"erased": True}
    prefixes = [json.loads(c.request.content)["prefix"] for c in erase_mocks.listing.calls]
    assert prefixes == [f"{USER_ID}/wardrobe", f"{USER_ID}/avatar", f"{USER_ID}/worn"]
    removed = [json.loads(c.request.content)["prefixes"] for c in erase_mocks.remove.calls]
    assert removed == [[f"{p}/a.jpg"] for p in prefixes]
    assert erase_mocks.outfits.calls.last.request.url.params["original_creator_id"] == f"eq.{USER_ID}"
    assert body_of(erase_mocks.outfits) == {"original_creator_id": None}
    assert erase_mocks.royalties.calls.last.request.url.params["earner_id"] == f"eq.{USER_ID}"
    assert erase_mocks.user.call_count == 1
    assert erase_mocks.user.calls.last.request.headers["apikey"] == "service"


def test_erase_delete_user_failure_is_502(client, supabase, erase_mocks):
    erase_mocks.user.mock(return_value=httpx.Response(500, json={"message": "boom"}))
    response = client.post("/api/account/erase", json={"confirm": "ERASE"}, headers=AUTH)
    assert response.status_code == 502
    assert response.json()["detail"] == "We couldn't erase your account. Try again."


def test_erase_storage_failure_still_erases(client, erase_mocks):
    erase_mocks.listing.mock(return_value=httpx.Response(500, json={"message": "down"}))
    response = client.post("/api/account/erase", json={"confirm": "ERASE"}, headers=AUTH)
    assert response.status_code == 200
    assert erase_mocks.remove.call_count == 0 and erase_mocks.user.call_count == 1


# -- POST /api/mirror ------------------------------------------------------------


def test_mirror_photo_needs_a_photo(client, supabase):
    response = client.post("/api/mirror", headers=AUTH)
    assert response.status_code == 422 and "mirror photo" in response.json()["detail"]


def test_mirror_photo_is_stored_and_recorded_for_the_token_user(client, supabase, upload, jpeg):
    record = supabase.post(f"{REST}/rpc/aura_record_mirror").mock(return_value=httpx.Response(200, json=3))
    response = client.post("/api/mirror", headers=AUTH, data={"p_user_id": OTHER_USER}, files={"photo": photo(jpeg)})
    assert response.status_code == 200 and response.json()["streak"] == 3
    (path,) = uploaded_paths(upload)
    assert path.startswith(f"{USER_ID}/worn/")
    request = record.calls.last.request
    assert request.headers["authorization"] == "Bearer service"
    assert json.loads(request.content) == {"p_user_id": USER_ID, "p_image_path": path}


def test_mirror_photo_is_removed_when_recording_fails(client, supabase, upload, storage_remove, jpeg):
    supabase.post(f"{REST}/rpc/aura_record_mirror").mock(return_value=httpx.Response(400, json={"message": "No.", "code": "P0001"}))
    assert client.post("/api/mirror", headers=AUTH, files={"photo": photo(jpeg)}).status_code == 400
    assert body_of(storage_remove) == {"prefixes": uploaded_paths(upload)}


# -- C.L.O.S.E.T.: today's outfit and "Wearing this" ------------------------------

PIECE = "22222222-2222-4222-8222-222222222222"


def test_today_works_before_the_wear_table_exists(client, supabase):
    rows = [{"id": "t", "name": "Tee", "category": "top"}, {"id": "b", "name": "Jean", "category": "bottom"}]
    supabase.get(f"{REST}/items").mock(return_value=httpx.Response(200, json=rows))
    supabase.get(f"{REST}/aura_wears").mock(return_value=httpx.Response(404, json={"code": "PGRST205", "message": "no table"}))
    response = client.get("/api/closet/today", headers=AUTH)
    assert response.status_code == 200 and sorted(response.json()["itemIds"]) == ["b", "t"]


def test_wear_records_only_the_players_own_pieces(client, supabase):
    owned = supabase.get(f"{REST}/items").mock(return_value=httpx.Response(200, json=[]))
    record = supabase.post(f"{REST}/rpc/aura_record_wear").mock(return_value=httpx.Response(204))
    assert client.post("/api/wears", json={"item_ids": [PIECE]}, headers=AUTH).status_code == 422
    assert record.call_count == 0
    owned.mock(return_value=httpx.Response(200, json=[{"id": PIECE}]))
    assert client.post("/api/wears", json={"item_ids": [PIECE]}, headers=AUTH).status_code == 200
    assert json.loads(record.calls.last.request.content) == {"p_user_id": USER_ID, "p_item_ids": [PIECE]}


def test_wear_says_so_before_the_wear_table_exists(client, supabase):
    supabase.get(f"{REST}/items").mock(return_value=httpx.Response(200, json=[{"id": PIECE}]))
    supabase.post(f"{REST}/rpc/aura_record_wear").mock(return_value=httpx.Response(404, json={"code": "PGRST202", "message": "no function"}))
    response = client.post("/api/wears", json={"item_ids": [PIECE]}, headers=AUTH)
    assert response.status_code == 503
    assert "I can't remember outfits yet. Try again later." in response.text


# -- the /about landing page ---------------------------------------------------------

from aura.landing import CHALLENGE_TABLE  # noqa: E402

CID = "7f0e9c1a-3b5d-4e6f-8a1b-2c3d4e5f6a7b"


def _challenge_calls(supabase):
    return [c for c in supabase.calls if c.request.url.path.endswith(f"/rest/v1/{CHALLENGE_TABLE}")]


@pytest.mark.parametrize("path", ["/about", f"/about/?c={CID}"])
def test_about_hidden_redirects_to_app(settings, supabase, path):
    from dataclasses import replace

    from fastapi.testclient import TestClient

    from aura.main import create_app

    with TestClient(create_app(replace(settings, landing=False), start_jobs=False)) as hidden:
        response = hidden.get(path, follow_redirects=False)
    assert response.status_code == 302 and response.headers["location"] == "/"
    assert _challenge_calls(supabase) == []


@pytest.mark.parametrize("path", ["/about", "/about/"])
def test_about_renders_generic_page(client, path):
    response = client.get(path)
    assert response.status_code == 200 and response.headers["content-type"].startswith("text/html")
    assert response.headers["cache-control"] == "no-cache"
    assert "Which look wins?" in response.text


def test_about_with_shared_challenge(client, supabase):
    route = supabase.get(f"{REST}/{CHALLENGE_TABLE}").mock(
        return_value=httpx.Response(200, json=[{"id": CID, "title": "Denim Day"}])
    )
    response = client.get(f"/about?c={CID}")
    assert "Shared with you: Denim Day" in response.text and f'data-challenge="{CID}"' in response.text
    request = route.calls.last.request
    assert request.headers["apikey"] == "service" and request.url.params["id"] == f"eq.{CID}"


def test_about_duel_uses_capitalised_theme(client, supabase):
    supabase.get(f"{REST}/{CHALLENGE_TABLE}").mock(
        return_value=httpx.Response(
            200, json=[{"id": CID, "title": None, "theme": "denim day", "challenge_type": "duel"}]
        )
    )
    assert "Shared with you: Denim day" in client.get(f"/about?c={CID}").text


def test_about_without_service_key_is_generic(settings, supabase):
    from dataclasses import replace

    from fastapi.testclient import TestClient

    from aura.main import create_app

    with TestClient(create_app(replace(settings, service_role_key=""), start_jobs=False)) as bare:
        response = bare.get(f"/about?c={CID}")
    assert response.status_code == 200 and "data-challenge" not in response.text
    assert _challenge_calls(supabase) == []


def test_about_og_url_follows_challenge(client, supabase):
    supabase.get(f"{REST}/{CHALLENGE_TABLE}").mock(
        return_value=httpx.Response(200, json=[{"id": CID, "title": "Denim Day"}])
    )
    text = client.get(f"/about?c={CID}", headers={"host": "aura.example"}).text
    assert f'content="http://aura.example/about?c={CID}"' in text
    assert 'content="http://aura.example/about"' in client.get("/about", headers={"host": "aura.example"}).text


def test_about_ignores_bad_or_unknown_challenge(client, supabase):
    response = client.get("/about?c=abc")
    assert response.status_code == 200 and "data-challenge" not in response.text
    assert _challenge_calls(supabase) == []
    supabase.get(f"{REST}/{CHALLENGE_TABLE}").mock(return_value=httpx.Response(200, json=[]))
    response = client.get("/about?c=11111111-2222-4333-8444-555555555555")
    assert response.status_code == 200 and "data-challenge" not in response.text


def test_about_survives_supabase_error(client, supabase):
    supabase.get(f"{REST}/{CHALLENGE_TABLE}").mock(return_value=httpx.Response(500, json={"message": "boom"}))
    response = client.get(f"/about?c={CID}")
    assert response.status_code == 200 and "data-challenge" not in response.text


def test_about_og_uses_forwarded_proto(client):
    response = client.get("/about", headers={"x-forwarded-proto": "https", "host": "aura.example"})
    assert "https://aura.example/media/og-landing.jpg" in response.text


def _built(settings):
    manifest = settings.static_dir / ".vite"
    manifest.mkdir(parents=True, exist_ok=True)
    (manifest / "manifest.json").write_text(
        '{"src/landing/landing.js": {"file": "assets/l.js", "css": ["assets/l.css"]}}'
    )


def test_about_dev_header_loads_vite_for_local_proxy(settings, app):
    # The Vite dev proxy connects from loopback; a stale dist/ must not win over it.
    _built(settings)
    with TestClient(app, client=("127.0.0.1", 50000)) as local:
        text = local.get("/about", headers={"x-aura-dev": "1"}).text
    assert "/@vite/client" in text and "/assets/l.js" not in text


def test_about_dev_header_ignored_from_remote_client(settings, client):
    _built(settings)
    text = client.get("/about", headers={"x-aura-dev": "1"}).text
    assert "/@vite/client" not in text and "/assets/l.js" in text


def test_app_routes_still_get_index(built, client):
    response = client.get("/explore")
    assert response.status_code == 200 and "AURA" in response.text


def test_about_ignores_unknown_forwarded_proto(client):
    response = client.get("/about", headers={"x-forwarded-proto": "javascript", "host": "aura.example"})
    assert "javascript://" not in response.text and "http://aura.example/about" in response.text


def test_empty_uuids_rejected_on_vote_and_critique(client, supabase):
    vote_rpc = supabase.post(f"{REST}/rpc/aura_cast_vote").mock(return_value=httpx.Response(200, json={}))
    critique_rpc = supabase.post(f"{REST}/rpc/aura_add_vote_critique").mock(return_value=httpx.Response(200, json={}))
    assert client.post("/api/votes", headers=AUTH, json={"left": "", "right": ITEM_ID, "winner": ITEM_ID}).status_code == 422
    assert client.post("/api/critiques", headers=AUTH, json={"vote_id": "", "tags": ["color"]}).status_code == 422
    assert vote_rpc.call_count == 0 and critique_rpc.call_count == 0
