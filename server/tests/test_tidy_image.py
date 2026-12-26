"""Tests for the Clean Fit Gemini tidy image API: prompt rules, 3:4 config, and model fallback."""

from __future__ import annotations

import base64
import io
import json

import httpx
import pytest
import respx
from PIL import Image

from aura.ai.tidy_image import (
    GEMINI_FALLBACK_MODELS,
    GEMINI_MODEL,
    PROMPT,
    TidyImageError,
    generate_with_server_key,
    strip_studio_background,
)
from aura.config import Settings


def test_prompt_pins_the_design_and_only_cleans_temporary_mess():
    text = PROMPT.lower()
    # v1-style prompts invented an exposed button fly on jeans
    assert "never invent visible buttons" in text and "do not add, remove or move any design detail" in text
    # ... and kept the mud on muddy boots
    assert "temporary mess only" in text and "mud" in text
    # framing matches the 3:4 wardrobe cards and the rack hangers
    assert "3:4" in text


async def test_server_tidy_uses_ga_model_and_3_by_4_aspect_ratio(jpeg):
    settings = Settings(supabase_url="https://x.supabase.co", anon_key="a", gemini_tidy_api_key="tidy-secret-key")
    with respx.mock(assert_all_called=True, assert_all_mocked=True) as mock:
        route = mock.post(
            f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent"
        ).mock(return_value=httpx.Response(200, json={
            "candidates": [{"content": {"parts": [{"inlineData": {"mimeType": "image/jpeg", "data": base64.b64encode(jpeg).decode()}}]}}]
        }))
        async with httpx.AsyncClient() as http:
            out = await generate_with_server_key(http, settings, jpeg)

    assert out == jpeg
    req = route.calls.last.request
    assert req.headers["x-goog-api-key"] == "tidy-secret-key"
    body = json.loads(req.content)
    parts = body["contents"][0]["parts"]
    assert "inline_data" in parts[0] and "text" in parts[1]
    assert body["generationConfig"]["responseModalities"] == ["IMAGE"]
    assert body["generationConfig"]["temperature"] == pytest.approx(0.15)
    assert body["generationConfig"]["imageConfig"] == {"aspectRatio": "3:4"}


async def test_server_tidy_falls_back_when_primary_model_is_404_or_503(jpeg):
    settings = Settings(supabase_url="https://x.supabase.co", anon_key="a", gemini_tidy_api_key="tidy-secret-key")
    first, second = GEMINI_FALLBACK_MODELS[0], GEMINI_FALLBACK_MODELS[1]
    with respx.mock(assert_all_called=True, assert_all_mocked=True) as mock:
        r1 = mock.post(f"https://generativelanguage.googleapis.com/v1beta/models/{first}:generateContent").mock(
            return_value=httpx.Response(503, text="overloaded")
        )
        r2 = mock.post(f"https://generativelanguage.googleapis.com/v1beta/models/{second}:generateContent").mock(
            return_value=httpx.Response(200, json={
                "candidates": [{"content": {"parts": [{"inlineData": {"mimeType": "image/jpeg", "data": base64.b64encode(jpeg).decode()}}]}}]
            })
        )
        async with httpx.AsyncClient() as http:
            out = await generate_with_server_key(http, settings, jpeg)

    assert out == jpeg and r1.call_count == 1 and r2.call_count == 1


async def test_server_tidy_missing_key_raises_503_with_refund_message(jpeg):
    settings = Settings(supabase_url="https://x.supabase.co", anon_key="a")
    async with httpx.AsyncClient() as http:
        with pytest.raises(TidyImageError) as exc:
            await generate_with_server_key(http, settings, jpeg)
    assert exc.value.status == 503
    assert "not connected" in str(exc.value).lower()


def test_strip_studio_background_removes_white_backdrop_but_keeps_interior_white_logo():
    # White studio canvas with a burgundy garment and a white logo inside the garment.
    img = Image.new("RGB", (120, 160), (255, 255, 255))
    for x in range(25, 95):
        for y in range(25, 135):
            img.putpixel((x, y), (130, 20, 45))
    for x in range(50, 70):
        for y in range(60, 80):
            img.putpixel((x, y), (255, 255, 255))
    buf = io.BytesIO()
    img.save(buf, format="PNG")

    out = Image.open(io.BytesIO(strip_studio_background(buf.getvalue()))).convert("RGBA")
    # Outer studio corners become fully transparent.
    assert out.getpixel((2, 2))[3] == 0
    assert out.getpixel((117, 157))[3] == 0
    # Garment body and interior white logo stay fully opaque.
    assert out.getpixel((40, 40))[3] == 255
    assert out.getpixel((60, 70))[3] == 255


def test_strip_studio_background_preserves_image_when_border_is_not_white():
    img = Image.new("RGB", (80, 80), (40, 50, 60))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    raw = buf.getvalue()
    assert strip_studio_background(raw) == raw


def test_strip_studio_background_tight_frames_small_garment():
    # A small garment centered in a large white studio frame gets scaled up to fill ~90%.
    img = Image.new("RGB", (120, 160), (255, 255, 255))
    for x in range(36, 84):
        for y in range(44, 116):
            img.putpixel((x, y), (90, 30, 50))
    buf = io.BytesIO()
    img.save(buf, format="PNG")

    out = Image.open(io.BytesIO(strip_studio_background(buf.getvalue()))).convert("RGBA")
    bbox = out.getchannel("A").getbbox()
    assert bbox is not None
    bw, bh = bbox[2] - bbox[0], bbox[3] - bbox[1]
    assert max(bw / out.width, bh / out.height) >= 0.86
