"""The Style Academy art: looks, the one-third break, hotspots, slider frames and inert SVG."""

from __future__ import annotations

import re

import pytest

from aura import figures, lessons

TUCKED = {"top": {"kind": "shirt", "tuck": True}, "bottom": {"rise": 1 / 3}}
UNTUCKED = {"top": {"kind": "shirt", "length": 0.5}, "bottom": {"rise": 0.30}}


def test_normalize_fills_defaults_and_rejects_bad_parts():
    look = figures.normalize({})
    assert look["top"]["kind"] == "tee" and look["bottom"]["hem"] == 1 and look["shoes"]["kind"] == "sneaker"
    assert "layer" not in look and "belt" not in look
    for bad in ({"cape": {}}, {"top": {"kind": "cape"}}, {"top": {"length": 0.9}}, {"bottom": {"hem": 7}},
                {"bottom": {"hem": True}}, {"shoes": {"color": "red"}}, {"top": {"color": "#zzzzzz"}}, {"top": "shirt"}, []):
        with pytest.raises(ValueError):
            figures.normalize(bad)


def test_ratio_is_where_the_outfit_breaks_the_body():
    assert figures.ratio(TUCKED) == pytest.approx(1 / 3, abs=1e-3)
    assert figures.ratio(UNTUCKED) == 0.5
    assert figures.ratio({"top": {"length": 0.3}, "bottom": {"rise": 0.36}}) == 0.36  # a cropped top breaks at the waistband


def test_measure_matches_what_each_slider_draws():
    assert figures.measure(UNTUCKED, "tuck", 0.333) == pytest.approx(0.333)
    assert figures.measure(UNTUCKED, "rise", 0.4) == pytest.approx(0.4)
    assert figures.measure({}, "hem", 3) == 3.0
    with pytest.raises(ValueError):
        figures.measure({}, "sleeve", 1)


def test_body_heights_round_trip():
    for r in (0, 1 / 3, 0.5, 1):
        assert figures.r_at(figures.y_at(r)) == pytest.approx(r)
    assert figures.y_at(0) == figures.SHOULDER_Y and figures.y_at(1) == figures.FLOOR_Y


def test_every_anchor_lands_inside_the_look():
    look = {**UNTUCKED, "layer": {"open": True}}
    for name in ("collar", "lapel", "button", "shoulder-seam", "cuff", "waist", "belt", "hem", "shoe", "knee", "coat-edge", "coat-hem"):
        x, y = figures.anchor(look, name)
        assert 0 < x < 1 and 0 < y < 1, name
    with pytest.raises(ValueError):
        figures.anchor(UNTUCKED, "coat-edge")  # no coat
    assert figures.anchor({"top": {"seam": "wide"}}, "shoulder-seam")[0] < figures.anchor({}, "shoulder-seam")[0]


def test_slider_frames_light_the_grid_only_near_the_target():
    values = [0.31, 0.33, 0.36, 0.45]
    frames = figures.slider_frames(UNTUCKED, "tuck", values, 1 / 3, 0.03, "Shirt")
    assert len(frames) == 4
    lit = [figures.GOLD in frame for frame in frames]
    assert lit == [True, True, True, False]
    assert len(set(frames)) == 4  # every position draws differently
    hem = figures.slider_frames({}, "hem", range(5), 0.5, 0.5, "Hem")
    assert len(set(hem)) == 5 and not any(figures.GOLD in frame for frame in hem)
    with pytest.raises(ValueError):
        figures.slider_frames({}, "jacket", [0.5], 0.5, 0.1, "x")  # no layer to move


@pytest.mark.parametrize("look", [
    {},
    TUCKED,
    {"top": {"kind": "blazer", "seam": "wide"}, "bottom": {"kind": "jeans", "hem": 4}, "shoes": {"kind": "boot"}},
    {"top": {"kind": "hoodie", "fit": "oversized", "stripes": True}, "bottom": {"kind": "cargo", "width": "wide"}},
    {"top": {"kind": "knit", "texture": "knit", "tuck": True}, "bottom": {"kind": "skirt", "texture": "sheen"}, "shoes": {"kind": "flat"}},
    {"top": {"kind": "puffer"}, "bottom": {"kind": "joggers"}, "shoes": {"kind": "flipflop"}},
    {"top": {"seam": "raglan"}, "layer": {"open": False}, "belt": {"over": True}, "shoes": {"kind": "sandal"}},
    {"top": {"seam": "drop"}, "layer": {"seam": "padded"}, "belt": {}, "shoes": {"kind": "slide"}},
])
def test_drawn_svg_is_inert_and_passes_the_lesson_check(look):
    svg = figures.look_svg(look, 'Look "A" <b>')
    assert lessons._svg(svg, "art") == svg
    assert not re.search(r"<script|href|\son\w+=|<use|url\(", svg, re.I)
    assert 'aria-label="Look &quot;A&quot; &lt;b&gt;"' in svg
    assert svg.count("<svg") == 1 and svg.endswith("</svg>")


def test_plates_and_crops():
    panels = [{"look": {}, "crop": "hem", "label": "No <break>", "mark": "yes"}, {"look": TUCKED, "crop": "hem", "mark": "no"}]
    plate = figures.plate_svg(panels, "Hems")
    assert lessons._svg(plate, "plate") == plate and "No &lt;break&gt;" in plate and plate.count("<svg") == 3
    assert 'viewBox="90 320 120 72"' in plate
    assert 'viewBox="90 220 120 165"' in figures.crop_svg({}, "legs", "Legs")
    for bad in ([], [{"look": {}}] * 6, [{"look": {}, "crop": "face"}]):
        with pytest.raises(ValueError):
            figures.plate_svg(bad, "x")
    with pytest.raises(ValueError):
        figures.crop_svg({}, "face", "x")


def test_shades_stay_valid_colours():
    for amount in (-1, -0.35, 0, 0.5, 1):
        assert re.fullmatch(r"#[0-9a-f]{6}", figures._shade("#7d7d6d", amount))
    assert figures._shade("#808080", 1) == "#ffffff" and figures._shade("#808080", -1) == "#000000"
