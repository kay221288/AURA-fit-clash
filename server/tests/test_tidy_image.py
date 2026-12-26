"""Tests for the Clean Fit Gemini tidy image API: prompt rules, 3:4 config, and model fallback."""

from __future__ import annotations

import base64
import io
import json

import httpx
import numpy as np
import pytest
import respx
from PIL import Image

from aura.ai.tidy_image import (
    ACCESSORY_PROMPT,
    GEMINI_FALLBACK_MODELS,
    GEMINI_MODEL,
    PROMPT,
    SHOES_PROMPT,
    TidyImageError,
    generate_with_server_key,
    prompt_for,
    strip_studio_background,
    strip_studio_to_webp,
)
from aura.config import Settings
from aura.images import FORMAT_MAX_PIXELS, STORE_MAX_SIDE, ImageError, prepare_upload
from conftest import AUTH, SUPABASE, USER_ID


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


def _studio_garment_png(size: tuple[int, int] = (120, 160)) -> bytes:
    w, h = size
    arr = np.full((h, w, 3), 255, dtype=np.uint8)
    y0, y1 = h // 6, (5 * h) // 6
    x0, x1 = w // 5, (4 * w) // 5
    arr[y0:y1, x0:x1] = (130, 20, 45)
    # Interior white logo
    ly0, ly1 = (3 * h) // 8, (4 * h) // 8
    lx0, lx1 = (3 * w) // 8, (5 * w) // 8
    arr[ly0:ly1, lx0:lx1] = 255
    buf = io.BytesIO()
    Image.fromarray(arr, mode="RGB").save(buf, format="PNG")
    return buf.getvalue()


def test_strip_studio_background_edge_cases_and_guardrails():
    # 1. Corrupt/unreadable bytes returned untouched.
    bad = b"not-an-image"
    assert strip_studio_background(bad) is bad

    # 2. Image smaller than 16x16 returned untouched.
    tiny = io.BytesIO()
    Image.new("RGB", (12, 12), (255, 255, 255)).save(tiny, format="PNG")
    tiny_raw = tiny.getvalue()
    assert strip_studio_background(tiny_raw) is tiny_raw

    # 3. Already transparent (>10% alpha < 16) returned untouched.
    trans = Image.new("RGBA", (60, 80), (255, 255, 255, 0))
    trans_arr = np.array(trans)
    trans_arr[15:65, 15:45] = (120, 30, 50, 255)
    trans_buf = io.BytesIO()
    Image.fromarray(trans_arr, mode="RGBA").save(trans_buf, format="PNG")
    trans_raw = trans_buf.getvalue()
    assert strip_studio_background(trans_raw) is trans_raw

    # 4. Solid white (fg_ratio < 0.06) returned untouched.
    solid_white = io.BytesIO()
    Image.new("RGB", (60, 80), (255, 255, 255)).save(solid_white, format="PNG")
    white_raw = solid_white.getvalue()
    assert strip_studio_background(white_raw) is white_raw

    # 5. Thin 4px white border on a large dark image (fg_ratio > 0.99) returned untouched.
    large_fg = np.full((2000, 2000, 3), (30, 40, 50), dtype=np.uint8)
    large_fg[:4, :] = 255
    large_fg[-4:, :] = 255
    large_fg[:, :4] = 255
    large_fg[:, -4:] = 255
    large_buf = io.BytesIO()
    Image.fromarray(large_fg, mode="RGB").save(large_buf, format="PNG")
    large_raw = large_buf.getvalue()
    assert strip_studio_background(large_raw) is large_raw

    # 6. Grayscale ("L") and palette ("P") PNG inputs work cleanly.
    l_buf = io.BytesIO()
    Image.fromarray(_studio_garment_png_arr((80, 100))).convert("L").save(l_buf, format="PNG")
    l_out = Image.open(io.BytesIO(strip_studio_background(l_buf.getvalue()))).convert("RGBA")
    assert l_out.getpixel((2, 2))[3] == 0
    assert l_out.getpixel((40, 50))[3] == 255

    p_buf = io.BytesIO()
    Image.fromarray(_studio_garment_png_arr((80, 100))).convert("P").save(p_buf, format="PNG")
    p_out = Image.open(io.BytesIO(strip_studio_background(p_buf.getvalue()))).convert("RGBA")
    assert p_out.getpixel((2, 2))[3] == 0
    assert p_out.getpixel((40, 50))[3] == 255


def _studio_garment_png_arr(size: tuple[int, int]) -> np.ndarray:
    w, h = size
    arr = np.full((h, w, 3), 255, dtype=np.uint8)
    arr[h // 6 : (5 * h) // 6, w // 5 : (4 * w) // 5] = (130, 20, 45)
    return arr


def test_strip_studio_background_uses_4_connectivity_only():
    # Diagonal gap in the garment wall must NOT let exterior floodfill leak inside.
    arr = np.full((80, 80, 3), 255, dtype=np.uint8)
    arr[15:65, 15:65] = (40, 30, 50)
    # Interior white pocket
    arr[25:55, 25:55] = 255
    # Diagonal chain touching outer white only diagonally at (15, 15) -> (16, 16) ... (24, 24)
    for k in range(15, 25):
        arr[k, k] = 255
    buf = io.BytesIO()
    Image.fromarray(arr, mode="RGB").save(buf, format="PNG")

    out = Image.open(io.BytesIO(strip_studio_background(buf.getvalue()))).convert("RGBA")
    assert out.getpixel((2, 2))[3] == 0
    # Center of interior white pocket stays opaque because 4-connectivity cannot cross diagonals.
    assert out.getpixel((40, 40))[3] == 255


def test_strip_studio_to_webp_matches_strip_plus_prepare_upload():
    raw = _studio_garment_png((120, 160))
    via_two_step = prepare_upload(strip_studio_background(raw), 10 * 1024 * 1024)
    via_direct = strip_studio_to_webp(raw, 10 * 1024 * 1024)

    assert via_direct.content_type == "image/webp"
    assert (via_direct.width, via_direct.height) == (via_two_step.width, via_two_step.height)

    img_a = Image.open(io.BytesIO(via_two_step.data)).convert("RGBA")
    img_b = Image.open(io.BytesIO(via_direct.data)).convert("RGBA")
    assert img_a.size == img_b.size == (120, 160)
    assert img_b.getpixel((2, 2))[3] == 0
    assert img_b.getpixel((60, 80))[3] == 255  # interior white logo kept opaque
    diff = np.abs(np.asarray(img_a, dtype=np.int16) - np.asarray(img_b, dtype=np.int16))
    assert float(diff.mean()) < 1.0


def test_strip_studio_to_webp_downscales_1536x2048_to_1200x1600():
    raw = _studio_garment_png((1536, 2048))
    prepared = strip_studio_to_webp(raw, 10 * 1024 * 1024, max_side=STORE_MAX_SIDE)
    assert prepared.content_type == "image/webp"
    assert (prepared.width, prepared.height) == (1200, 1600)
    out = Image.open(io.BytesIO(prepared.data))
    assert out.format == "WEBP" and out.mode == "RGBA"
    assert out.getpixel((4, 4))[3] == 0
    assert out.getpixel((600, 800))[3] == 255


def test_strip_studio_to_webp_fallback_respects_exif_when_border_not_white(make_exif_jpeg):
    raw = make_exif_jpeg(orientation=6)  # 60x30 dark blue rotated 90 deg -> 30x60
    prepared = strip_studio_to_webp(raw, 10 * 1024 * 1024)
    assert prepared.content_type == "image/webp"
    assert (prepared.width, prepared.height) == (30, 60)


def test_strip_studio_to_webp_validation_errors(monkeypatch, garbage):
    with pytest.raises(ImageError, match="Choose an image file"):
        strip_studio_to_webp(b"", 1024 * 1024)

    raw = _studio_garment_png((40, 40))
    with pytest.raises(ImageError, match="smaller than"):
        strip_studio_to_webp(raw, 10)

    gif_buf = io.BytesIO()
    Image.new("RGB", (32, 32), (10, 20, 30)).save(gif_buf, format="GIF")
    with pytest.raises(ImageError, match="JPEG, PNG, WebP or HEIC"):
        strip_studio_to_webp(gif_buf.getvalue(), 1024 * 1024)

    monkeypatch.setitem(FORMAT_MAX_PIXELS, "PNG", 1000)
    with pytest.raises(ImageError, match="too large"):
        strip_studio_to_webp(raw, 1024 * 1024)

    with pytest.raises(ImageError, match="not a photo"):
        strip_studio_to_webp(garbage, 1024 * 1024)


def test_tidy_image_route_returns_422_and_refunds_when_gemini_returns_invalid_image(client, supabase, jpeg):
    spend = supabase.post(f"{SUPABASE}/rest/v1/rpc/aura_spend_tidy_coin").mock(
        return_value=httpx.Response(200, json={"source": "daily", "free_today": 0, "paid": 1, "total": 1})
    )
    refund = supabase.post(f"{SUPABASE}/rest/v1/rpc/aura_refund_tidy_coin").mock(
        return_value=httpx.Response(200, json={"refunded": True, "free_today": 1, "paid": 1, "total": 2})
    )
    bad_bytes = base64.b64encode(b"not-a-valid-image").decode()
    supabase.post(url__regex=r"https://generativelanguage\.googleapis\.com/v1beta/models/[^/:]+:generateContent").mock(
        return_value=httpx.Response(200, json={
            "candidates": [{"content": {"parts": [{"inlineData": {"mimeType": "image/png", "data": bad_bytes}}]}}]
        })
    )
    res = client.post("/api/items/tidy-image", headers=AUTH, files={"image": ("a.jpg", jpeg, "image/jpeg")})
    assert res.status_code == 422
    assert "not a photo" in res.json()["detail"].lower()
    assert spend.call_count == 1 and refund.call_count == 1


def test_tidy_existing_item_route_returns_422_and_refunds_on_invalid_image(client, supabase, jpeg):
    item_id = "22222222-2222-4222-8222-222222222222"
    supabase.get(f"{SUPABASE}/rest/v1/profiles").mock(return_value=httpx.Response(200, json=[{"aura_points": 200}]))
    supabase.get(f"{SUPABASE}/rest/v1/items").mock(
        return_value=httpx.Response(200, json=[{
            "id": item_id,
            "name": "Jacket",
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
    refund = supabase.post(f"{SUPABASE}/rest/v1/rpc/aura_refund_tidy_coin").mock(
        return_value=httpx.Response(200, json={"refunded": True, "free_today": 1, "paid": 0, "total": 1})
    )
    bad_bytes = base64.b64encode(b"corrupt-png").decode()
    supabase.post(url__regex=r"https://generativelanguage\.googleapis\.com/v1beta/models/[^/:]+:generateContent").mock(
        return_value=httpx.Response(200, json={
            "candidates": [{"content": {"parts": [{"inlineData": {"mimeType": "image/png", "data": bad_bytes}}]}}]
        })
    )
    res = client.post(f"/api/items/{item_id}/tidy", headers=AUTH)
    assert res.status_code == 422
    assert spend.call_count == 1 and refund.call_count == 1


def test_category_prompts_cover_shoes_accessories_and_garments():
    assert prompt_for(None) == PROMPT
    assert prompt_for("top") == PROMPT
    assert prompt_for("shoes") == SHOES_PROMPT
    assert prompt_for("SHOES") == SHOES_PROMPT
    assert prompt_for("accessory") == ACCESSORY_PROMPT
    assert "invisible mannequin" not in SHOES_PROMPT.lower()
    assert "invisible mannequin" not in ACCESSORY_PROMPT.lower()
    assert "3/4" in SHOES_PROMPT and "footwear" in SHOES_PROMPT.lower()
    assert "sunglasses" in ACCESSORY_PROMPT.lower() and "bag" in ACCESSORY_PROMPT.lower()


def test_strip_studio_background_keeps_slender_accessories():
    # A slender necklace/sunglasses occupies ~3% of the 3:4 canvas and must still strip cleanly.
    arr = np.full((200, 150, 3), 255, dtype=np.uint8)
    arr[92:108, 45:105] = (40, 35, 30)  # 16x60 = 960 / 30000 = 3.2% foreground
    buf = io.BytesIO()
    Image.fromarray(arr, mode="RGB").save(buf, format="PNG")
    out = Image.open(io.BytesIO(strip_studio_background(buf.getvalue()))).convert("RGBA")
    assert out.getpixel((2, 2))[3] == 0
    assert out.getpixel((75, 100))[3] == 255


def test_tidy_existing_accessory_uses_accessory_prompt_and_regenerates_from_original_photo(client, supabase, jpeg):
    item_id = "33333333-3333-4333-8333-333333333333"
    orig_path = f"{USER_ID}/wardrobe/orig-necklace.webp"
    prior_ai_path = f"{USER_ID}/wardrobe/old-ai-necklace.webp"
    supabase.get(f"{SUPABASE}/rest/v1/profiles").mock(return_value=httpx.Response(200, json=[{"aura_points": 200}]))
    supabase.get(f"{SUPABASE}/rest/v1/items").mock(
        return_value=httpx.Response(200, json=[{
            "id": item_id,
            "name": "Yellow statement necklace",
            "category": "accessory",
            "color": "Yellow",
            "image_url": prior_ai_path,
            "photo_url": orig_path,
        }])
    )
    # Must download the saved original photo (photo_url), NOT the prior AI image.
    orig_dl = supabase.get(f"{SUPABASE}/storage/v1/object/authenticated/aura-media/{orig_path}").mock(
        return_value=httpx.Response(200, content=jpeg)
    )
    supabase.post(f"{SUPABASE}/rest/v1/rpc/aura_spend_tidy_coin").mock(
        return_value=httpx.Response(200, json={"source": "daily", "free_today": 0, "paid": 1, "total": 1})
    )
    gemini_route = supabase.post(url__regex=r"https://generativelanguage\.googleapis\.com/v1beta/models/[^/:]+:generateContent").mock(
        return_value=httpx.Response(200, json={
            "candidates": [{"content": {"parts": [{"inlineData": {"mimeType": "image/jpeg", "data": base64.b64encode(jpeg).decode()}}]}}]
        })
    )
    supabase.post(url__regex=rf"{SUPABASE}/storage/v1/object/aura-media/{USER_ID}/wardrobe/.*").mock(
        return_value=httpx.Response(200, json={"Key": "ok"})
    )
    patch_route = supabase.patch(f"{SUPABASE}/rest/v1/items").mock(
        return_value=httpx.Response(200, json=[{"id": item_id}])
    )
    supabase.get(f"{SUPABASE}/rest/v1/submissions").mock(return_value=httpx.Response(200, json=[]))
    supabase.delete(f"{SUPABASE}/storage/v1/object/aura-media").mock(return_value=httpx.Response(200, json=[]))
    supabase.post(f"{SUPABASE}/storage/v1/object/sign/aura-media").mock(
        return_value=httpx.Response(200, json=[{"path": "x", "signedURL": "/object/sign/aura-media/new?token=t"}])
    )

    res = client.post(f"/api/items/{item_id}/tidy", headers=AUTH)
    assert res.status_code == 200
    assert orig_dl.call_count == 1
    sent_prompt = json.loads(gemini_route.calls.last.request.content)["contents"][0]["parts"][1]["text"]
    assert sent_prompt == ACCESSORY_PROMPT
    patched = json.loads(patch_route.calls.last.request.content)
    assert patched["photo_url"] == orig_path
    assert patched["image_url"] != prior_ai_path and patched["image_url"] != orig_path


def test_tidy_image_route_forwards_shoes_category_prompt(client, supabase, jpeg):
    supabase.post(f"{SUPABASE}/rest/v1/rpc/aura_spend_tidy_coin").mock(
        return_value=httpx.Response(200, json={"source": "daily", "free_today": 0, "paid": 1, "total": 1})
    )
    gemini_route = supabase.post(url__regex=r"https://generativelanguage\.googleapis\.com/v1beta/models/[^/:]+:generateContent").mock(
        return_value=httpx.Response(200, json={
            "candidates": [{"content": {"parts": [{"inlineData": {"mimeType": "image/jpeg", "data": base64.b64encode(jpeg).decode()}}]}}]
        })
    )
    res = client.post(
        "/api/items/tidy-image",
        headers=AUTH,
        data={"category": "shoes"},
        files={"image": ("sneakers.jpg", jpeg, "image/jpeg")},
    )
    assert res.status_code == 200
    sent_prompt = json.loads(gemini_route.calls.last.request.content)["contents"][0]["parts"][1]["text"]
    assert sent_prompt == SHOES_PROMPT
