"""Tests for deterministic garment color extraction, naming, and harmony scoring."""

from __future__ import annotations

import io

from PIL import Image

from aura.colors import color_harmony, extract_garment_color, nearest_fashion_color
from aura.images import HEIF_ENABLED, prepare_upload


def _png_bytes(rgb: tuple[int, int, int], size: tuple[int, int] = (80, 80), bg: tuple[int, int, int, int] | None = None) -> bytes:
    if bg is None:
        im = Image.new("RGB", size, rgb)
    else:
        im = Image.new("RGBA", size, bg)
        # Draw garment in the middle 50%
        x0, y0 = size[0] // 4, size[1] // 4
        x1, y1 = size[0] - x0, size[1] - y0
        for y in range(y0, y1):
            for x in range(x0, x1):
                im.putpixel((x, y), (*rgb, 255))
    buf = io.BytesIO()
    im.save(buf, format="PNG")
    return buf.getvalue()


def test_extract_garment_color_ignores_transparent_cutout_background():
    # Burgundy garment floating on a transparent background
    data = _png_bytes((112, 26, 44), bg=(0, 0, 0, 0))
    info = extract_garment_color(data)
    assert info is not None
    assert info.name == "Burgundy"
    assert info.base == "burgundy"
    assert info.hex.startswith("#")


def test_extract_garment_color_ignores_white_studio_backdrop():
    # Navy jacket centered on a pure white studio background
    data = _png_bytes((28, 44, 78), bg=(255, 255, 255, 255))
    info = extract_garment_color(data)
    assert info is not None
    assert info.name == "Navy"
    assert info.neutral is True


def test_extract_garment_color_keeps_white_garment_when_all_white():
    data = _png_bytes((246, 245, 242))
    info = extract_garment_color(data)
    assert info is not None
    assert info.name in ("White", "Ivory")


def test_nearest_fashion_color_matches_expected_shades():
    assert nearest_fashion_color(184, 138, 86).name == "Camel"
    assert nearest_fashion_color(93, 107, 56).name == "Olive"
    assert nearest_fashion_color(216, 140, 164).name == "Pink"


def test_color_harmony_rules():
    neutral_pair = color_harmony("#161414", "#efe8da")
    assert neutral_pair["rule"] == "neutral" and neutral_pair["score"] >= 90

    anchor = color_harmony("#1d2b4a", "#a41c34")
    assert anchor["rule"] == "neutral-anchor" and anchor["score"] >= 88

    mono = color_harmony("#a41c34", "#b8253f")
    assert mono["rule"] == "monochrome"

    comp = color_harmony("#2e6b4a", "#a41c34")
    assert comp["rule"] == "complementary"


def test_heic_upload_decodes_to_webp_when_pillow_heif_installed():
    if not HEIF_ENABLED:
        return
    im = Image.new("RGB", (64, 64), (184, 138, 86))
    buf = io.BytesIO()
    im.save(buf, format="HEIF")
    prepared = prepare_upload(buf.getvalue(), max_bytes=5 * 1024 * 1024)
    assert prepared.content_type == "image/webp"
    assert prepared.width == 64 and prepared.height == 64
    info = extract_garment_color(prepared.data)
    assert info is not None and info.name == "Camel"


def test_evaluate_outfit_harmony_suggests_neutral_swap_when_clashing():
    from aura.colors import evaluate_outfit_harmony, resolve_color_info

    assert resolve_color_info("burgundy").name == "Burgundy"
    assert resolve_color_info("#161414").name == "Black"

    top = {"id": "t1", "name": "Rust Silk Shirt", "category": "top", "color": "Rust"}
    bottom = {"id": "b1", "name": "Purple Trousers", "category": "bottom", "color": "Purple"}
    neutral_bottom = {"id": "b2", "name": "Black Trousers", "category": "bottom", "color": "Black"}

    verdict = evaluate_outfit_harmony([top, bottom], [top, bottom, neutral_bottom])
    assert verdict["ok"] is True
    assert verdict["score"] < 72
    assert verdict["swap"] is not None
    assert verdict["swap"]["replaceId"] == "b1"
    assert verdict["swap"]["withId"] == "b2"

    fixed = evaluate_outfit_harmony([top, neutral_bottom], [top, bottom, neutral_bottom])
    assert fixed["score"] >= 85
    assert fixed["swap"] is None
