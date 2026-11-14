"""The Supabase client: error mapping, filters, signing and guards."""

from __future__ import annotations

import httpx
import pytest
import respx

from aura.supabase import Supabase, SupabaseError, error_from_response, is_storage_path, object_path

URL = "https://example.supabase.co"


@pytest.fixture
async def db(settings):
    async with httpx.AsyncClient() as http:
        yield Supabase(settings, http)


@pytest.fixture
def mock():
    with respx.mock(assert_all_called=False, assert_all_mocked=True) as router:
        yield router


# -- error_from_response -----------------------------------------------------


def test_postgrest_message_passes_through():
    error = error_from_response(httpx.Response(400, json={"message": "This challenge is full.", "code": "P0001"}))
    assert (error.message, error.status, error.code) == ("This challenge is full.", 400, "P0001")


def test_not_signed_in_code_becomes_401():
    error = error_from_response(httpx.Response(400, json={"message": "no", "code": "28000"}))
    assert error.status == 401


def test_permission_code_becomes_403():
    assert error_from_response(httpx.Response(400, json={"message": "no", "code": "42501"})).status == 403


def test_server_errors_become_502():
    assert error_from_response(httpx.Response(500, json={"message": "boom"})).status == 502


def test_unusual_client_status_becomes_400():
    assert error_from_response(httpx.Response(418, json={"message": "tea"})).status == 400


def test_known_client_status_is_kept():
    assert error_from_response(httpx.Response(404, json={"message": "gone"})).status == 404


def test_non_json_body_uses_reason_phrase():
    error = error_from_response(httpx.Response(400, text="<html>"))
    assert error.message == "Bad Request"


def test_alternative_message_keys():
    assert error_from_response(httpx.Response(400, json={"msg": "from auth"})).message == "from auth"
    assert error_from_response(httpx.Response(400, json={"error_description": "desc"})).message == "desc"


def test_json_list_body_is_tolerated():
    assert error_from_response(httpx.Response(400, json=[1, 2])).status == 400


# -- filters -----------------------------------------------------------------


async def test_select_filters(db, mock):
    route = mock.get(f"{URL}/rest/v1/items").mock(return_value=httpx.Response(200, json=[{"id": "a"}]))
    rows = await db.select(
        "items", "tok", "id", {"user_id": "u1", "id": ["a", "b"], "gone": None}, order="created_at.desc"
    )
    assert rows == [{"id": "a"}]
    params = route.calls.last.request.url.params
    assert params["user_id"] == "eq.u1"
    assert params["id"] == 'in.("a","b")'
    assert params["gone"] == "is.null"
    assert params["order"] == "created_at.desc"
    assert params["select"] == "id"
    headers = route.calls.last.request.headers
    assert headers["authorization"] == "Bearer tok" and headers["apikey"] == "anon"


async def test_select_non_list_is_empty(db, mock):
    mock.get(f"{URL}/rest/v1/items").mock(return_value=httpx.Response(200, json={"x": 1}))
    assert await db.select("items", "tok") == []


async def test_delete_without_filters_is_refused(db):
    with pytest.raises(ValueError):
        await db.delete("items", "tok", {})


async def test_delete_returns_removed_rows(db, mock):
    route = mock.delete(f"{URL}/rest/v1/items").mock(return_value=httpx.Response(200, json=[{"id": "a"}]))
    assert await db.delete("items", "tok", {"id": "a"}) == [{"id": "a"}]
    assert route.calls.last.request.headers["prefer"] == "return=representation"


async def test_rpc_empty_body_is_none(db, mock):
    mock.post(f"{URL}/rest/v1/rpc/f").mock(return_value=httpx.Response(204))
    assert await db.rpc("f", "tok") is None


# -- failures ----------------------------------------------------------------


async def test_error_response_raises_supabase_error(db, mock):
    mock.post(f"{URL}/rest/v1/rpc/f").mock(return_value=httpx.Response(400, json={"message": "Nope."}))
    with pytest.raises(SupabaseError) as caught:
        await db.rpc("f", "tok")
    assert caught.value.message == "Nope."


async def test_network_error_becomes_503(db, mock):
    mock.get(f"{URL}/rest/v1/items").mock(side_effect=httpx.ConnectError("down"))
    with pytest.raises(SupabaseError) as caught:
        await db.select("items", "tok")
    assert caught.value.status == 503


async def test_get_user_requires_an_id(db, mock):
    mock.get(f"{URL}/auth/v1/user").mock(return_value=httpx.Response(200, json={}))
    with pytest.raises(SupabaseError) as caught:
        await db.get_user("tok")
    assert caught.value.status == 401


# -- storage -----------------------------------------------------------------


def test_is_storage_path():
    assert is_storage_path("uid/wardrobe/a.jpg")
    assert not is_storage_path("/catalog/a.png")
    assert not is_storage_path("https://x/y.png")
    assert not is_storage_path("HTTP://x/y.png")
    assert not is_storage_path("")
    assert not is_storage_path(None)


def test_object_path_encodes_each_segment():
    assert object_path("u/a b/c#.jpg") == "u/a%20b/c%23.jpg"


async def test_sign_many_builds_absolute_urls_and_skips_errors(db, mock):
    route = mock.post(f"{URL}/storage/v1/object/sign/aura-media").mock(
        return_value=httpx.Response(
            200,
            json=[
                {"path": "u/a.jpg", "signedURL": "/object/sign/aura-media/u/a.jpg?token=1"},
                {"path": "u/b.jpg", "signedURL": None, "error": "Object not found"},
                {"path": "u/c.jpg", "signedUrl": "/object/sign/aura-media/u/c.jpg?token=3"},
            ],
        )
    )
    signed = await db.sign_many(["u/a.jpg", "u/b.jpg", "u/c.jpg", "u/a.jpg", "/catalog/x.png", "https://x/y.png"], "tok")
    assert signed == {
        "u/a.jpg": f"{URL}/storage/v1/object/sign/aura-media/u/a.jpg?token=1",
        "u/c.jpg": f"{URL}/storage/v1/object/sign/aura-media/u/c.jpg?token=3",
    }
    # One batched request; duplicates and non-storage paths are not sent.
    assert route.call_count == 1
    import json

    assert json.loads(route.calls.last.request.content)["paths"] == ["u/a.jpg", "u/b.jpg", "u/c.jpg"]


async def test_sign_many_skips_request_when_nothing_to_sign(db, mock):
    assert await db.sign_many(["/catalog/a.png", "", "https://x"], "tok") == {}
    assert mock.calls.call_count == 0


async def test_remove_ignores_empty(db, mock):
    await db.remove([], "tok")
    await db.remove(["", None], "tok")  # type: ignore[list-item]
    assert mock.calls.call_count == 0


def test_new_format_secret_key_goes_only_in_apikey(settings):
    """sb_secret_ keys are not JWTs, so they must not be sent as a bearer token."""
    from dataclasses import replace

    import httpx as _httpx

    from aura.supabase import Supabase as _Supabase

    db = _Supabase(replace(settings, service_role_key="sb_secret_abc"), _httpx.AsyncClient())
    assert db.headers("sb_secret_abc") == {"apikey": "sb_secret_abc"}
    assert db.headers("player-jwt") == {"apikey": "anon", "Authorization": "Bearer player-jwt"}


def test_paths_with_dot_segments_are_not_storage_paths():
    from aura.supabase import is_storage_path as _is

    assert not _is("uid/../../auth/v1/admin")
    assert _is("uid/wardrobe/a.jpg")
