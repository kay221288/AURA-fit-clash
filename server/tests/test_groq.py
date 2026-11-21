"""Groq backup: request shape, failures, and the never-reject rule."""

import json

import httpx
import pytest
import respx

from aura.ai.gemini import API_ROOT, FIT_SCHEMA, PIECES_SCHEMA, TIDY_SCHEMA, Gemini, GeminiUnavailable, Part
from aura.ai.groq import URL, Groq

GEMINI_ANY = rf"{API_ROOT}/models/[^/:]+:generateContent"


def chat(text: str) -> httpx.Response:
    return httpx.Response(200, json={"choices": [{"message": {"content": text}}]})


async def test_request_shape_object_schema():
    with respx.mock(assert_all_mocked=True) as mock:
        route = mock.post(URL).mock(return_value=chat('{"verdict": "pass"}'))
        result = await Groq("gk").generate([Part(text="hi"), Part(image=b"img")], FIT_SCHEMA)
    assert result == {"verdict": "pass"}
    request = route.calls.last.request
    assert request.headers["authorization"] == "Bearer gk"
    body = json.loads(request.content)
    content = body["messages"][0]["content"]
    assert content[0] == {"type": "text", "text": "hi"}
    assert content[1]["image_url"]["url"].startswith("data:image/jpeg;base64,")
    assert content[-1]["text"].startswith("Reply with only a JSON value")
    assert body["response_format"] == {"type": "json_object"}


async def test_array_schema_has_no_response_format():
    with respx.mock() as mock:
        route = mock.post(URL).mock(return_value=chat("[]"))
        assert await Groq("gk").generate([Part(text="x")], PIECES_SCHEMA) == []
    assert "response_format" not in json.loads(route.calls.last.request.content)


async def test_rate_limit_and_non_json_are_unavailable():
    with respx.mock() as mock:
        mock.post(URL).mock(return_value=httpx.Response(429))
        with pytest.raises(GeminiUnavailable, match="limit"):
            await Groq("gk").generate([Part(text="x")], FIT_SCHEMA)
    with respx.mock() as mock:
        mock.post(URL).mock(return_value=chat("sorry"))
        with pytest.raises(GeminiUnavailable, match="not JSON"):
            await Groq("gk").generate([Part(text="x")], FIT_SCHEMA)


def gemini_down(mock, groq_text):
    mock.post(url__regex=GEMINI_ANY).mock(return_value=httpx.Response(429))
    return mock.post(URL).mock(return_value=chat(groq_text))


async def test_backup_answers_when_gemini_is_down():
    gemini = Gemini("k", backup=Groq("gk", "m"))
    with respx.mock() as mock:
        gemini_down(mock, '{"verdict": "pass"}')
        assert await gemini.generate([Part(text="x")], FIT_SCHEMA) == {"verdict": "pass"}
    assert gemini.last_model == "groq:m" and gemini.answered_by_backup


async def test_backup_fit_fail_becomes_unsure():
    gemini = Gemini("k", backup=Groq("gk"))
    with respx.mock() as mock:
        gemini_down(mock, '{"verdict": "fail", "reason": "no", "matched_pieces": [1]}')
        verdict = await gemini.verify_fit([("tee", b"a")], b"w")
    assert verdict.verdict == "unsure" and not verdict.rejected and verdict.matched == (1,)


async def test_backup_tidy_not_clothing_is_unavailable():
    gemini = Gemini("k", backup=Groq("gk"))
    with respx.mock() as mock:
        gemini_down(mock, '{"is_clothing": false, "messy": false, "category": "unknown", "description": ""}')
        with pytest.raises(GeminiUnavailable, match="can't reject"):
            await gemini.tidy_check(b"p")


async def test_gemini_success_never_calls_groq():
    gemini = Gemini("k", backup=Groq("gk"))
    with respx.mock(assert_all_mocked=True, assert_all_called=False) as mock:
        mock.post(url__regex=GEMINI_ANY).mock(
            return_value=httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": "{}"}]}}]})
        )
        groq = mock.post(URL).mock(return_value=chat("{}"))
        await gemini.generate([Part(text="x")], TIDY_SCHEMA)
    assert not groq.called and not gemini.answered_by_backup
