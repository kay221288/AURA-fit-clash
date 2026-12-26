from __future__ import annotations

from datetime import datetime, timezone

import httpx
import pytest
import respx

from aura.ai.removebg import API_URL, CutoutUnavailable, RemoveBg, start_of_next_month

PNG = b"\x89PNG\r\n\x1a\n" + b"x" * 10
NOW = datetime(2026, 12, 15, tzinfo=timezone.utc).timestamp()


def test_start_of_next_month_rolls_over_the_year():
    assert start_of_next_month(NOW) == datetime(2027, 1, 1, tzinfo=timezone.utc).timestamp()


@respx.mock
async def test_returns_png_and_asks_for_the_free_preview_size():
    route = respx.post(API_URL).mock(return_value=httpx.Response(200, content=PNG))
    async with httpx.AsyncClient() as http:
        assert await RemoveBg("k", http).remove(b"jpeg") == PNG
    body = route.calls.last.request.content
    assert b'name="size"\r\n\r\npreview' in body and b'name="format"\r\n\r\npng' in body


@respx.mock
async def test_no_credits_pauses_until_next_month():
    route = respx.post(API_URL).mock(return_value=httpx.Response(402))
    now = [NOW]
    async with httpx.AsyncClient() as http:
        client = RemoveBg("k", http, clock=lambda: now[0])
        with pytest.raises(CutoutUnavailable):
            await client.remove(b"jpeg")
        with pytest.raises(CutoutUnavailable):
            await client.remove(b"jpeg")  # paused: no second call
        assert route.call_count == 1
        now[0] = datetime(2027, 1, 1, 0, 1, tzinfo=timezone.utc).timestamp()
        route.mock(return_value=httpx.Response(200, content=PNG))
        assert await client.remove(b"jpeg") == PNG


@respx.mock
async def test_rate_limit_and_bad_replies_are_unavailable():
    async with httpx.AsyncClient() as http:
        respx.post(API_URL).mock(return_value=httpx.Response(200, content=b"<html>"))
        with pytest.raises(CutoutUnavailable):
            await RemoveBg("k", http).remove(b"jpeg")
        respx.post(API_URL).mock(return_value=httpx.Response(429, headers={"Retry-After": "30"}))
        client = RemoveBg("k", http, clock=lambda: 100.0)
        with pytest.raises(CutoutUnavailable):
            await client.remove(b"jpeg")
        assert client.paused_until == 130.0
        # Non-numeric HTTP-date Retry-After must fall back to 60s instead of crashing with ValueError.
        respx.post(API_URL).mock(return_value=httpx.Response(429, headers={"Retry-After": "Wed, 21 Oct 2026 07:28:00 GMT"}))
        client2 = RemoveBg("k", http, clock=lambda: 200.0)
        with pytest.raises(CutoutUnavailable):
            await client2.remove(b"jpeg")
        assert client2.paused_until == 260.0
