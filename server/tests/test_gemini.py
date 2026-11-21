"""Gemini reply parsing and the HTTP call."""

from __future__ import annotations

import base64
import json
import re

import httpx
import pytest
import respx

from aura.ai.gemini import (
    API_ROOT,
    FIT_SCHEMA,
    Gemini,
    GeminiUnavailable,
    Part,
    fit_from_json,
    parse_reply,
    pieces_from_json,
    themes_from_json,
    tidy_from_json,
)


def reply(text: str) -> dict:
    return {"candidates": [{"content": {"parts": [{"text": text}]}}]}


# -- parse_reply -------------------------------------------------------------


def test_parse_plain_json():
    assert parse_reply(reply('{"a": 1}')) == {"a": 1}


def test_parse_joins_parts():
    payload = {"candidates": [{"content": {"parts": [{"text": '{"a":'}, {"text": " 2}"}]}}]}
    assert parse_reply(payload) == {"a": 2}


@pytest.mark.parametrize("fence", ["```json\n{\"a\": 1}\n```", "```\n{\"a\": 1}\n```"])
def test_parse_strips_code_fences(fence):
    assert parse_reply(reply(fence)) == {"a": 1}


def test_parse_block_reason():
    with pytest.raises(GeminiUnavailable, match="SAFETY"):
        parse_reply({"promptFeedback": {"blockReason": "SAFETY"}})


def test_parse_no_candidates():
    with pytest.raises(GeminiUnavailable, match="no candidates"):
        parse_reply({})


def test_parse_non_json():
    with pytest.raises(GeminiUnavailable, match="not JSON"):
        parse_reply(reply("Sorry, I can't help."))


# -- tidy_from_json ---------------------------------------------------------


def test_tidy_parses_and_limits():
    verdict = tidy_from_json(
        {"is_clothing": True, "messy": 1, "category": "TOP", "description": "x" * 500,
         "reasons": ["a", "", "b", "c", "d", "e"]}
    )
    assert verdict.is_clothing and verdict.messy and verdict.category == "top"
    assert len(verdict.description) == 120
    assert verdict.reasons == ("a", "b", "c")  # blanks dropped, at most 4 read


def test_tidy_unknown_category_is_none():
    assert tidy_from_json({"category": "unknown"}).category is None
    assert tidy_from_json({"category": "hat"}).category is None


def test_tidy_rejects_non_object():
    with pytest.raises(GeminiUnavailable):
        tidy_from_json([])


# -- fit_from_json ----------------------------------------------------------


def test_fit_drops_out_of_range_and_duplicate_pieces():
    verdict = fit_from_json({"verdict": "pass", "reason": "ok", "matched_pieces": [1, 5, 0, "2", 2, "x"]}, 3)
    assert verdict.matched == (1, 2) and verdict.verdict == "pass"


def test_fit_pass_without_matches_is_unsure():
    verdict = fit_from_json({"verdict": "pass", "reason": "ok", "matched_pieces": [9]}, 3)
    assert verdict.verdict == "unsure"


def test_fit_unknown_verdict_is_unsure():
    assert fit_from_json({"verdict": "maybe", "reason": "?"}, 2).verdict == "unsure"


def test_fit_fail_is_rejected_and_keeps_unlisted():
    verdict = fit_from_json({"verdict": "FAIL", "reason": "", "unlisted_items": ["denim jacket", ""]}, 2)
    assert verdict.rejected and verdict.unlisted == ("denim jacket",)
    assert verdict.reason == "No reason given."


def test_fit_rejects_non_object():
    with pytest.raises(GeminiUnavailable):
        fit_from_json("pass", 1)


# -- themes_from_json -------------------------------------------------------


def test_themes_dedupe_and_limit():
    data = [
        {"title": "One", "theme": "Denim"},
        {"title": "Dup", "theme": "denim"},
        {"title": "", "theme": "empty"},
        "junk",
        {"title": "Two", "theme": "night out"},
        {"title": "Three", "theme": "brunch"},
    ]
    ideas = themes_from_json(data, 2)
    assert [(i.title, i.theme) for i in ideas] == [("One", "denim"), ("Two", "night out")]


def test_themes_truncate_and_ignore_non_list():
    (idea,) = themes_from_json([{"title": "T" * 100, "theme": "x" * 50}], 3)
    assert len(idea.title) == 40 and len(idea.theme) == 24
    assert themes_from_json({"title": "x"}, 3) == []


# -- Gemini.generate --------------------------------------------------------

ENDPOINT = f"{API_ROOT}/models/gemini-flash-latest:generateContent"
ENDPOINT_ANY = rf"{re.escape(API_ROOT)}/models/[^/:]+:generateContent"


async def test_generate_request_shape_and_key_header():
    gemini = Gemini("secret-key")
    with respx.mock(assert_all_mocked=True) as mock:
        route = mock.post(url__regex=ENDPOINT_ANY).mock(return_value=httpx.Response(200, json=reply('{"verdict": "pass"}')))
        result = await gemini.generate([Part(text="hello"), Part(image=b"\xff\xd8img")], FIT_SCHEMA)
    assert result == {"verdict": "pass"}
    request = route.calls.last.request
    assert request.headers["x-goog-api-key"] == "secret-key"
    assert "secret-key" not in str(request.url) and "key=" not in str(request.url)
    body = json.loads(request.content)
    parts = body["contents"][0]["parts"]
    assert parts[0] == {"text": "hello"}
    assert parts[1]["inline_data"] == {"mime_type": "image/jpeg", "data": base64.b64encode(b"\xff\xd8img").decode()}
    config = body["generationConfig"]
    assert config["responseSchema"] == FIT_SCHEMA and config["responseMimeType"] == "application/json"


@pytest.mark.parametrize("status", [429, 500])
async def test_generate_http_errors_are_unavailable(status):
    with respx.mock() as mock:
        mock.post(url__regex=ENDPOINT_ANY).mock(return_value=httpx.Response(status, text="nope"))
        with pytest.raises(GeminiUnavailable):
            await Gemini("k").generate([Part(text="x")], FIT_SCHEMA)


async def test_generate_network_error_is_unavailable():
    with respx.mock() as mock:
        mock.post(url__regex=ENDPOINT_ANY).mock(side_effect=httpx.ConnectError("down"))
        with pytest.raises(GeminiUnavailable):
            await Gemini("k").generate([Part(text="x")], FIT_SCHEMA)


async def test_generate_without_key_never_calls_out():
    with respx.mock(assert_all_mocked=True) as mock:
        with pytest.raises(GeminiUnavailable, match="not configured"):
            await Gemini("").generate([Part(text="x")], FIT_SCHEMA)
    assert mock.calls.call_count == 0


async def test_verify_fit_orders_prompt_parts():
    with respx.mock() as mock:
        route = mock.post(url__regex=ENDPOINT_ANY).mock(
            return_value=httpx.Response(200, json=reply('{"verdict":"pass","reason":"ok","matched_pieces":[1],"unlisted_items":[]}'))
        )
        verdict = await Gemini("k").verify_fit([("white tee (top)", b"a")], b"worn")
    assert verdict.verdict == "pass"
    parts = json.loads(route.calls.last.request.content)["contents"][0]["parts"]
    assert parts[1] == {"text": "Reference piece 1: white tee (top)"}
    assert "inline_data" in parts[2] and "inline_data" in parts[4]


@respx.mock
async def test_busy_main_model_falls_back_to_lite_model():
    """Each Gemini model has its own free quota, so a fallback often still answers."""
    import httpx as _httpx

    from aura.ai.gemini import Gemini as _Gemini

    main = respx.post(f"{API_ROOT}/models/gemini-flash-latest:generateContent").mock(return_value=_httpx.Response(429))
    lite = respx.post(f"{API_ROOT}/models/gemini-flash-lite-latest:generateContent").mock(
        return_value=_httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": '{"ok": true}'}]}}]})
    )
    async with _httpx.AsyncClient() as http:
        gemini = _Gemini("key", http=http)
        assert await gemini.generate([], {}) == {"ok": True}
    assert main.call_count == 1 and lite.call_count == 1
    assert gemini.last_model == "gemini-flash-lite-latest"


# -- pieces_from_json -------------------------------------------------------


def test_pieces_from_json_converts_and_clamps_boxes():
    pieces = pieces_from_json([
        {"name": "Red scarf", "category": "accessory", "color": "Red", "box_2d": [-20, 100, 400, 1200]},
        {"name": "Odd", "category": "hat", "color": "", "box_2d": [500, 600, 100, 200]},  # swapped corners, unknown category
    ])
    assert pieces[0].box == (0.1, 0.0, 1.0, 0.4) and pieces[0].category == "accessory"
    assert pieces[1].box == (0.2, 0.1, 0.6, 0.5) and pieces[1].category is None


def test_pieces_from_json_drops_malformed_and_tiny_and_caps_the_count():
    rows = [
        {"name": "No box", "category": "top", "color": "Blue"},
        {"name": "Sliver", "category": "top", "color": "Blue", "box_2d": [0, 0, 10, 900]},
        {"name": "Text box", "category": "top", "color": "Blue", "box_2d": ["a", 0, 1, 2]},
        "junk",
    ] + [{"name": f"Tee {i}", "category": "top", "color": "Blue", "box_2d": [0, 0, 500, 500]} for i in range(12)]
    pieces = pieces_from_json(rows)
    assert [p.name for p in pieces] == [f"Tee {i}" for i in range(8)]
    assert pieces_from_json({"not": "a list"}) == []


@respx.mock
async def test_quick_reads_try_the_lite_model_first_and_fall_back_to_main():
    """Finding pieces and Tidy Check go lite-first; a busy lite model still reaches the main one."""
    ok = httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": "[]"}]}}]})
    lite = respx.post(f"{API_ROOT}/models/gemini-flash-lite-latest:generateContent").mock(return_value=ok)
    main = respx.post(f"{API_ROOT}/models/gemini-flash-latest:generateContent").mock(return_value=ok)
    async with httpx.AsyncClient() as http:
        gemini = Gemini("key", http=http)
        assert await gemini.detect_pieces(b"photo") == []
        assert lite.call_count == 1 and main.call_count == 0 and gemini.last_model == "gemini-flash-lite-latest"
        lite.mock(return_value=httpx.Response(429))
        assert await gemini.detect_pieces(b"photo") == []
    assert main.call_count == 1 and gemini.last_model == "gemini-flash-latest"


async def test_fit_check_asks_the_fast_model_first():
    """The main model often stalls 40 s or answers 503; the 30 s entry budget then ran
    out before the lite model was tried, so most fit checks came back "busy"."""
    with respx.mock() as mock:
        route = mock.post(url__regex=ENDPOINT_ANY).mock(
            return_value=httpx.Response(200, json=reply('{"verdict":"pass","reason":"ok","matched_pieces":[1],"unlisted_items":[]}'))
        )
        await Gemini("k").verify_fit([("white tee (top)", b"a")], b"worn")
    assert "gemini-flash-lite-latest" in str(route.calls[0].request.url)
