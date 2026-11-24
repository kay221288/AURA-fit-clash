"""Style Academy art: one faceless mannequin and flat garments, drawn as SVG in code.

Every lesson plate, puzzle look and exam look is built from a LOOK, a small dict that the
chapter sources (``lessons/src/chapter-N/chapter.toml``) write by hand::

    {"top": {"kind": "shirt", "color": "#f5f2ec", "length": 0.5, "tuck": false},
     "layer": {"kind": "coat", "color": "#c19a6b", "length": 0.8, "open": true},
     "bottom": {"kind": "trousers", "color": "#1f2a44", "rise": 0.36, "hem": 1, "width": "slim"},
     "shoes": {"kind": "loafer", "color": "#1c1c1c"},
     "belt": {"color": "#f5f2ec"}}

Heights are RATIOS of the body below the shoulder line: 0 is the shoulders, 1 the floor, so the
"Rule of Thirds" break sits at 1/3. ``ratio(look)`` measures where a drawn look breaks, which the
lesson validator uses to prove a slider's target really is the one-third look.

The SVG is the build's own output (never user text), inlined by the client. It has no ids,
scripts or links, and labels use ``currentColor`` so they follow the page theme.
"""

from __future__ import annotations

import html
from collections.abc import Mapping, Sequence
from typing import Any

W, H = 300, 400
CX = 150
SHOULDER_Y = 92
FLOOR_Y = 380
HEM_STAGES = ("no break", "slight", "half", "full", "puddle")
HEM_Y = (360, 367, 371, 375, 379)  # trouser hem per break stage; the shoe top is at about 366

TOP_KINDS = ("tee", "shirt", "blazer", "hoodie", "knit", "puffer")
LAYER_KINDS = ("coat", "blazer", "cardigan")
BOTTOM_KINDS = ("trousers", "jeans", "cargo", "joggers", "skirt")
WIDTHS = ("slim", "straight", "wide")
FITS = ("slim", "regular", "oversized")
SEAMS = ("natural", "padded", "raglan", "drop", "wide", "narrow")
SHOE_KINDS = ("sneaker", "lug", "boot", "loafer", "flat", "sandal", "flipflop", "slide")
TEXTURES = ("flat", "knit", "sheen")
CROPS = {  # x, y, width, height of the 300x400 look shown in a plate panel
    "full": (0, 0, 300, 400),
    "shoulder": (70, 50, 160, 120),
    "waist": (80, 140, 140, 140),
    "hem": (90, 320, 120, 72),
    "legs": (90, 220, 120, 165),
}
SKIN = "#e9e3d8"
SKIN_LINE = "#b8ad9b"
INK = "#2b2722"
GOLD = "#c8a24a"

# Half-width of the body at a height, from the shoulders down to the hips (straight lines between).
_BODY = ((SHOULDER_Y, 46.0), (112, 40.0), (180, 28.0), (232, 37.0), (250, 37.0))


class LookError(ValueError):
    """A look names a garment, fit or height that the figure cannot draw."""


def _n(value: float) -> str:
    """A coordinate with at most one decimal, so the SVG stays small."""
    text = f"{value:.1f}"
    return text[:-2] if text.endswith(".0") else text


def _pts(points: Sequence[tuple[float, float]]) -> str:
    return " ".join(f"{_n(x)},{_n(y)}" for x, y in points)


def body_half(y: float) -> float:
    """The mannequin's half-width at height ``y`` (torso only; legs start at the hips)."""
    if y <= _BODY[0][0]:
        return _BODY[0][1]
    for (y0, w0), (y1, w1) in zip(_BODY, _BODY[1:]):
        if y <= y1:
            return w0 + (w1 - w0) * (y - y0) / (y1 - y0)
    return _BODY[-1][1]


def y_at(r: float) -> float:
    """The height in the drawing for a body ratio (0 shoulders, 1 floor)."""
    return SHOULDER_Y + (FLOOR_Y - SHOULDER_Y) * r


def r_at(y: float) -> float:
    return (y - SHOULDER_Y) / (FLOOR_Y - SHOULDER_Y)


# -- the look ---------------------------------------------------------------


def _color(value: Any, name: str, default: str) -> str:
    if value is None:
        return default
    if not isinstance(value, str) or len(value) != 7 or value[0] != "#":
        raise LookError(f"{name} must be a #rrggbb colour")
    int(value[1:], 16)  # raises ValueError (a LookError's parent) on a bad hex
    return value.lower()


def _pick(part: Mapping[str, Any], key: str, allowed: Sequence[str], default: str, name: str) -> str:
    value = part.get(key, default)
    if value not in allowed:
        raise LookError(f"{name}.{key} must be one of {', '.join(allowed)}")
    return value


def _ratio(part: Mapping[str, Any], key: str, default: float, low: float, high: float, name: str) -> float:
    value = part.get(key, default)
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not low <= value <= high:
        raise LookError(f"{name}.{key} must be a number from {low} to {high}")
    return float(value)


def normalize(look: Any) -> dict[str, Any]:
    """Check a look and fill in defaults. Raises ``LookError`` with the field that is wrong."""
    if not isinstance(look, Mapping):
        raise LookError("look must be a table")
    unknown = set(look) - {"top", "layer", "bottom", "shoes", "belt"}
    if unknown:
        raise LookError(f"look has unknown parts: {', '.join(sorted(unknown))}")
    out: dict[str, Any] = {}
    top = look.get("top") or {}
    if not isinstance(top, Mapping):
        raise LookError("top must be a table")
    out["top"] = {
        "kind": _pick(top, "kind", TOP_KINDS, "tee", "top"),
        "color": _color(top.get("color"), "top.color", "#f5f2ec"),
        "fit": _pick(top, "fit", FITS, "regular", "top"),
        "length": _ratio(top, "length", 0.5, 0.2, 0.62, "top"),
        "tuck": bool(top.get("tuck", False)),
        "seam": _pick(top, "seam", SEAMS, "natural", "top"),
        "stripes": bool(top.get("stripes", False)),
        "texture": _pick(top, "texture", TEXTURES, "flat", "top"),
        "sleeve": _pick(top, "sleeve", ("long", "short"), "short" if top.get("kind", "tee") == "tee" else "long", "top"),
        "open": bool(top.get("open", False)),
    }
    if look.get("layer") is not None:
        layer = look["layer"]
        if not isinstance(layer, Mapping):
            raise LookError("layer must be a table")
        out["layer"] = {
            "kind": _pick(layer, "kind", LAYER_KINDS, "coat", "layer"),
            "color": _color(layer.get("color"), "layer.color", "#c19a6b"),
            "length": _ratio(layer, "length", 0.78, 0.3, 0.92, "layer"),
            "open": bool(layer.get("open", True)),
            "seam": _pick(layer, "seam", SEAMS, "natural", "layer"),
            "fit": _pick(layer, "fit", FITS, "regular", "layer"),
        }
    bottom = look.get("bottom") or {}
    if not isinstance(bottom, Mapping):
        raise LookError("bottom must be a table")
    hem = bottom.get("hem", 1)
    if isinstance(hem, bool) or not isinstance(hem, int) or not 0 <= hem < len(HEM_STAGES):
        raise LookError(f"bottom.hem must be a whole number from 0 to {len(HEM_STAGES) - 1}")
    out["bottom"] = {
        "kind": _pick(bottom, "kind", BOTTOM_KINDS, "trousers", "bottom"),
        "color": _color(bottom.get("color"), "bottom.color", "#1f2a44"),
        "rise": _ratio(bottom, "rise", 0.36, 0.25, 0.52, "bottom"),
        "hem": hem,
        "width": _pick(bottom, "width", WIDTHS, "straight", "bottom"),
        "texture": _pick(bottom, "texture", TEXTURES, "flat", "bottom"),
    }
    shoes = look.get("shoes") or {}
    if not isinstance(shoes, Mapping):
        raise LookError("shoes must be a table")
    out["shoes"] = {
        "kind": _pick(shoes, "kind", SHOE_KINDS, "sneaker", "shoes"),
        "color": _color(shoes.get("color"), "shoes.color", "#1c1c1c"),
    }
    if look.get("belt") is not None:
        belt = look["belt"]
        if not isinstance(belt, Mapping):
            raise LookError("belt must be a table")
        out["belt"] = {"color": _color(belt.get("color"), "belt.color", "#1c1c1c"), "over": bool(belt.get("over", False))}
    return out


def ratio(look: Mapping[str, Any]) -> float:
    """Where the outfit breaks the body, as a share of shoulders-to-floor.

    A tucked top (or a top shorter than the waistband) breaks at the waistband; an untucked
    top breaks at its own hem. A skirt or trousers in the same colour as the top would hide the
    break, but lessons never use that, so it is not modelled.
    """
    look = normalize(look)
    top, bottom = look["top"], look["bottom"]
    if top["tuck"] or top["length"] <= bottom["rise"]:
        return round(bottom["rise"], 3)
    return round(top["length"], 3)


# -- drawing ----------------------------------------------------------------


def _shade(hex_color: str, amount: float) -> str:
    """Lighter (amount > 0) or darker (amount < 0) version of a colour, for edges and folds."""
    value = int(hex_color[1:], 16)
    channels = [(value >> shift) & 255 for shift in (16, 8, 0)]
    if amount >= 0:
        channels = [round(c + (255 - c) * amount) for c in channels]
    else:
        channels = [round(c * (1 + amount)) for c in channels]
    return "#" + "".join(f"{c:02x}" for c in channels)


def _edge(hex_color: str) -> str:
    return _shade(hex_color, -0.35)


def _poly(points: Sequence[tuple[float, float]], fill: str, stroke: str | None = None, width: float = 1.2) -> str:
    line = f' stroke="{stroke}" stroke-width="{_n(width)}" stroke-linejoin="round"' if stroke else ""
    return f'<polygon points="{_pts(points)}" fill="{fill}"{line}/>'


def _line(x1: float, y1: float, x2: float, y2: float, stroke: str, width: float = 1.2, dash: str = "") -> str:
    extra = f' stroke-dasharray="{dash}"' if dash else ""
    return (f'<line x1="{_n(x1)}" y1="{_n(y1)}" x2="{_n(x2)}" y2="{_n(y2)}" stroke="{stroke}" '
            f'stroke-width="{_n(width)}" stroke-linecap="round"{extra}/>')


def _path(d: str, fill: str = "none", stroke: str | None = None, width: float = 1.2) -> str:
    line = f' stroke="{stroke}" stroke-width="{_n(width)}" stroke-linecap="round" stroke-linejoin="round"' if stroke else ""
    return f'<path d="{d}" fill="{fill}"{line}/>'


def _mirror(points: Sequence[tuple[float, float]]) -> list[tuple[float, float]]:
    return [(2 * CX - x, y) for x, y in points]


def _mannequin() -> str:
    """The bare figure: head, neck, torso, arms and legs. Garments are drawn over it."""
    arm = [(104, SHOULDER_Y), (97, 104), (91, 250), (101, 252), (107, 120)]
    leg = [(114, 232), (128, 368), (142, 368), (149, 250)]
    torso = [(104, SHOULDER_Y), (110, 112), (122, 180), (113, 232), (150, 252),
             (187, 232), (178, 180), (190, 112), (196, SHOULDER_Y)]
    parts = [
        _poly(arm, SKIN, SKIN_LINE), _poly(_mirror(arm), SKIN, SKIN_LINE),
        _poly(leg, SKIN, SKIN_LINE), _poly(_mirror(leg), SKIN, SKIN_LINE),
        _poly(torso, SKIN, SKIN_LINE),
        f'<rect x="142" y="68" width="16" height="26" fill="{SKIN}" stroke="{SKIN_LINE}" stroke-width="1.2"/>',
        f'<ellipse cx="{CX}" cy="50" rx="17" ry="21" fill="{SKIN}" stroke="{SKIN_LINE}" stroke-width="1.2"/>',
    ]
    return "".join(parts)


_PAD = {"slim": 3.0, "regular": 7.0, "oversized": 17.0}


def _shoulder(seam: str, pad: float) -> tuple[float, float]:
    """The left shoulder point of a garment for each seam style."""
    return {
        "natural": (104 - pad * 0.25, SHOULDER_Y - 1),
        "padded": (100 - pad * 0.25, SHOULDER_Y - 4),
        "raglan": (105 - pad * 0.25, SHOULDER_Y + 1),
        "drop": (92 - pad * 0.3, SHOULDER_Y + 9),
        "wide": (87 - pad * 0.25, SHOULDER_Y + 3),
        "narrow": (112, SHOULDER_Y),
    }[seam]


def _torso_side(y: float, pad: float, boxy: bool) -> float:
    half = body_half(y)
    if boxy:
        half = max(half, 40.0)
    return CX - half - pad


def _sleeve(seam: str, pad: float, cuff_y: float, fill: str) -> str:
    sx, sy = _shoulder(seam, pad)
    # the arm's outer edge runs from (104, 92) to (91, 250); a sleeve hangs a little outside it
    arm_out = lambda y: 104 - 13 * (y - SHOULDER_Y) / 158  # noqa: E731
    shift = min(0.0, sx - arm_out(sy)) - pad * 0.3  # a wide or dropped seam makes the sleeve hang wider
    out_at = lambda y: arm_out(y) + shift  # noqa: E731
    in_at = lambda y: 107 - 6 * (y - 120) / 130 + 2  # noqa: E731
    top_inner = (min(_torso_side(118, pad, False) + 4, 112), 118)
    cap_x = min(sx, 103.5)  # a narrow seam sits inside the shoulder: the sleeve cap still covers it
    points = [(cap_x, sy), (min(out_at(sy + 12), cap_x, 95.5 - pad * 0.3), sy + 12),  # 95.5 covers the deltoid (arm at x 97)
              (out_at(cuff_y), cuff_y), (in_at(cuff_y), cuff_y), top_inner]
    if sx > cap_x:
        points.append((sx, sy))
    shape = _poly(points, fill, _edge(fill))
    shape += _poly(_mirror(points), fill, _edge(fill))
    return shape


def _seam_marks(seam: str, pad: float, color: str) -> str:
    """The shoulder seam itself, plus the divot a too-wide shoulder leaves in the sleeve."""
    sx, sy = _shoulder(seam, pad)
    ink = _edge(color)
    marks = []
    for mirror in (False, True):
        def m(x: float) -> float:
            return 2 * CX - x if mirror else x

        if seam == "raglan":
            marks.append(_line(m(138), 90, m(110), 118, ink, 1.1))
        else:
            marks.append(_path(f"M{_n(m(sx + 1))},{_n(sy)} Q{_n(m(sx + 4))},{_n(sy + 14)} {_n(m(sx + 10))},{_n(sy + 26)}", stroke=ink, width=1.1))
        if seam == "wide":
            marks.append(_path(f"M{_n(m(sx + 3))},{_n(sy + 14)} q{_n(7 if not mirror else -7)},6 0,14", stroke=ink, width=1.5))
        if seam == "narrow":  # too tight across the shoulder: the cap pulls toward the seam
            for step in (0, 7):
                marks.append(_line(m(sx - 1), sy + 8 + step, m(sx - 7), sy + 4 + step, ink, 1.1))
        if seam == "padded":
            marks.append(_line(m(sx), sy, m(122), sy, ink, 1.4))
    return "".join(marks)


def _texture(kind: str, x0: float, x1: float, y0: float, y1: float, color: str) -> str:
    if kind == "knit":
        ink = _shade(color, -0.18)
        lines = []
        x = x0 + 5
        while x < x1 - 3:
            lines.append(_line(x, y0 + 4, x, y1 - 3, ink, 1.6))
            x += 6
        return "".join(lines)
    if kind == "sheen":
        mid = (x0 + x1) / 2
        band = [(mid - 10, y0 + 4), (mid + 2, y0 + 4), (mid + 12, y1 - 2), (mid - 2, y1 - 2)]
        return _poly(band, "#ffffff").replace("/>", ' opacity="0.35"/>')
    return ""


def _top(top: Mapping[str, Any], break_y: float) -> str:
    pad = _PAD[top["fit"]]
    boxy = top["fit"] == "oversized" or top["kind"] in ("hoodie", "puffer")
    if top["kind"] == "puffer":
        pad += 8
    fill = top["color"]
    hem_y = break_y + (3 if top["tuck"] else 0)
    cuff_y = 140 if top["sleeve"] == "short" else 246
    sx, sy = _shoulder(top["seam"], pad)
    left = [(140, 86), (sx, sy), (_torso_side(116, pad, boxy), 116), (_torso_side(hem_y, pad, boxy), hem_y)]
    if top["tuck"]:  # a little blouse over the waistband
        left[-1] = (_torso_side(hem_y, pad, boxy) + 2, hem_y)
    body = left + list(reversed(_mirror(left)))
    parts = [_sleeve(top["seam"], pad, cuff_y, fill), _poly(body, fill, _edge(fill))]
    x0, x1 = _torso_side(hem_y, pad, boxy), 2 * CX - _torso_side(hem_y, pad, boxy)
    if top["stripes"]:
        y = 112
        while y < hem_y - 4:
            side = _torso_side(y, pad, boxy)
            parts.append(_line(side + 1.5, y, 2 * CX - side - 1.5, y, _shade(fill, -0.55), 3.2))
            y += 13
    parts.append(_texture(top["texture"], x0, x1, 104, hem_y, fill))
    if top["kind"] == "puffer":
        for y in range(120, int(hem_y) - 6, 20):
            side = _torso_side(y, pad, boxy)
            parts.append(_line(side + 2, y, 2 * CX - side - 2, y, _edge(fill), 1.1))
    if top["kind"] in ("shirt", "blazer"):
        parts.append(_path(f"M141,87 L150,104 L159,87", stroke=_edge(fill), width=1.2))
        parts.append(_line(CX, 104, CX, hem_y - 2, _edge(fill), 0.9))
    if top["kind"] == "blazer":
        parts.append(_path("M141,87 L134,112 L150,150 M159,87 L166,112 L150,150", stroke=_edge(fill), width=1.3))
        parts.append(f'<circle cx="{CX}" cy="170" r="2.4" fill="{_edge(fill)}"/>')
    if top["kind"] == "hoodie":
        parts.append(_path("M136,88 Q150,108 164,88", stroke=_edge(fill), width=1.3))
        parts.append(_poly([(128, 196), (172, 196), (168, 222), (132, 222)], _shade(fill, -0.06), _edge(fill), 1.0))
    if top["kind"] == "tee" or top["kind"] == "knit":
        parts.append(_path("M141,87 Q150,96 159,87", stroke=_edge(fill), width=1.2))
    parts.append(_seam_marks(top["seam"], pad, fill))
    return "".join(parts)


def _layer(layer: Mapping[str, Any]) -> str:
    pad = _PAD[layer["fit"]] + 5
    fill = layer["color"]
    hem_y = y_at(layer["length"])
    sx, sy = _shoulder(layer["seam"], pad)
    side = lambda y: min(_torso_side(y, pad, True), 108)  # noqa: E731  a coat hangs straight past the hips
    parts = [_sleeve(layer["seam"], pad, 248, fill)]
    if layer["open"]:
        gap = 13.0
        left = [(140, 86), (sx, sy), (side(116), 116), (side(hem_y) - 6, hem_y), (CX - gap, hem_y), (CX - gap, 140), (137, 100)]
        parts += [_poly(left, fill, _edge(fill)), _poly(_mirror(left), fill, _edge(fill))]
        parts += [_line(CX - gap, 140, CX - gap, hem_y, _shade(fill, -0.45), 2.2),
                  _line(CX + gap, 140, CX + gap, hem_y, _shade(fill, -0.45), 2.2)]
        parts.append(_path(f"M140,87 L131,118 L{_n(CX - gap)},140 M160,87 L169,118 L{_n(CX + gap)},140", stroke=_edge(fill), width=1.3))
    else:
        left = [(140, 86), (sx, sy), (side(116), 116), (side(hem_y) - 6, hem_y)]
        parts.append(_poly(left + list(reversed(_mirror(left))), fill, _edge(fill)))
        parts.append(_path("M140,87 L131,118 L150,150 M160,87 L169,118 L150,150", stroke=_edge(fill), width=1.3))
        parts.append(_line(CX, 150, CX, hem_y, _edge(fill), 1.0))
        for y in (170, 200, 230):
            if y < hem_y - 8:
                parts.append(f'<circle cx="{CX + 4}" cy="{y}" r="2.4" fill="{_edge(fill)}"/>')
    parts.append(_seam_marks(layer["seam"], pad, fill))
    return "".join(parts)


def _leg(bottom: Mapping[str, Any], waist_y: float, mirror: bool) -> str:
    """One trouser leg (left, or right when mirrored), hem and folds included."""
    fill = bottom["color"]
    hem_y = HEM_Y[bottom["hem"]]
    width = bottom["width"]
    hip_out = _torso_side(min(waist_y, 232), 3, False) if waist_y < 232 else 111
    outer_hem = {"slim": 125.0, "straight": 120.0, "wide": 104.0}[width]
    inner_hem = {"slim": 145.0, "straight": 147.0, "wide": 149.0}[width]
    if bottom["kind"] == "cargo":
        outer_hem -= 5
    flare = 4.0 if bottom["hem"] == 4 else 0.0
    points = [(hip_out, waist_y), (CX, waist_y), (CX, 252), (inner_hem + flare * 0.3, hem_y), (outer_hem - flare, hem_y)]
    if bottom["kind"] == "joggers":
        points[3:] = [(143, hem_y - 6), (126, hem_y - 6)]
    if waist_y < 240:  # a high rise still has to cover the mannequin's hips (half-width 37 at y 232-250)
        points.append((min(hip_out, CX - body_half(240) - 2), 244))
    if mirror:
        points = _mirror(points)
    parts = [_poly(points, fill, _edge(fill))]
    folds = {2: 1, 3: 2, 4: 3}.get(bottom["hem"], 0)
    for index in range(folds):
        y = hem_y - 6 - index * 6
        x0, x1 = outer_hem + 3, inner_hem - 2
        if mirror:
            x0, x1 = 2 * CX - x1, 2 * CX - x0
        mid = (x0 + x1) / 2
        parts.append(_path(f"M{_n(x0)},{_n(y)} Q{_n(mid)},{_n(y + 4)} {_n(x1)},{_n(y - 1)}", stroke=_edge(fill), width=1.1))
    if bottom["kind"] == "joggers":
        cuff = [(126, hem_y - 9), (143, hem_y - 9), (143, hem_y - 3), (126, hem_y - 3)]
        parts.append(_poly(_mirror(cuff) if mirror else cuff, _shade(fill, -0.15), _edge(fill), 1.0))
    if bottom["kind"] == "cargo":
        pocket = [(112, 282), (128, 282), (128, 304), (112, 304)]
        parts.append(_poly(_mirror(pocket) if mirror else pocket, _shade(fill, -0.08), _edge(fill), 1.0))
    if bottom["kind"] == "jeans":
        seam_x = (outer_hem + inner_hem) / 2
        x = 2 * CX - seam_x if mirror else seam_x
        parts.append(_line(x, 262, x, hem_y - 2, _shade(fill, 0.25), 0.8, "3 3"))
    return "".join(parts)


def _bottom(bottom: Mapping[str, Any]) -> str:
    fill = bottom["color"]
    waist_y = y_at(bottom["rise"])
    if bottom["kind"] == "skirt":
        half_top = body_half(waist_y) + 3
        hem_y = 312.0
        shape = [(CX - half_top, waist_y), (CX + half_top, waist_y), (CX + 58, hem_y), (CX - 58, hem_y)]
        parts = [_poly(shape, fill, _edge(fill))]
        parts.append(_texture(bottom["texture"], CX - 50, CX + 50, waist_y, hem_y, fill))
        return "".join(parts)
    parts = [_leg(bottom, waist_y, False), _leg(bottom, waist_y, True)]
    half = body_half(waist_y) + 3
    parts.append(f'<rect x="{_n(CX - half)}" y="{_n(waist_y - 1)}" width="{_n(2 * half)}" height="7" '
                 f'fill="{_shade(fill, -0.12)}" stroke="{_edge(fill)}" stroke-width="1"/>')
    parts.append(_texture(bottom["texture"], CX - half, CX + half, waist_y + 6, 360, fill))
    return "".join(parts)


def _shoe(kind: str, fill: str, x: float, mirror: bool) -> str:
    """One shoe, its toe pointing out a little, sitting on the floor line."""
    edge = _edge(fill)
    f = FLOOR_Y
    sign = 1 if mirror else -1

    def pts(raw: Sequence[tuple[float, float]]) -> list[tuple[float, float]]:
        return [(x + sign * dx, f + dy) for dx, dy in raw]

    if kind == "boot":
        shaft = pts([(-11, -34), (11, -34), (11, -10), (-11, -10)])
        foot = pts([(-12, -14), (15, -12), (19, -4), (18, 0), (-12, 0)])
        sole = pts([(-13, -5), (20, -5), (20, 1), (-13, 1)])
        return _poly(shaft, fill, edge) + _poly(foot, fill, edge) + _poly(sole, "#26221d", None)
    if kind == "lug":
        upper = pts([(-12, -15), (12, -15), (19, -9), (19, -5), (-12, -5)])
        sole = pts([(-14, -6), (21, -6), (21, 1), (-14, 1)])
        treads = "".join(_line(x + sign * t, f - 1, x + sign * t, f + 1, "#5a5248", 1.5) for t in (-9, -2, 5, 12, 18))
        return _poly(upper, fill, edge) + _poly(sole, "#26221d") + treads
    if kind == "sneaker":
        upper = pts([(-11, -12), (9, -12), (17, -5), (17, -3), (-11, -3)])
        sole = pts([(-12, -4), (18, -4), (18, 0), (-12, 0)])
        return _poly(upper, fill, edge) + _poly(sole, "#f5f2ec", "#b8ad9b", 0.8)
    if kind == "loafer":
        upper = pts([(-11, -9), (10, -9), (16, -4), (16, -2), (-11, -2)])
        sole = pts([(-11, -2.5), (17, -2.5), (17, 0), (-11, 0)])
        return _poly(upper, fill, edge) + _poly(sole, "#26221d")
    if kind == "flat":
        upper = pts([(-10, -5), (10, -5), (14, -2), (14, 0), (-10, 0)])
        return _poly(upper, fill, edge, 0.9)
    sole = _poly(pts([(-11, -2), (15, -2), (15, 0), (-11, 0)]), fill, edge, 0.8)
    ankle = pts([(-6, -12)])[0]
    if kind == "sandal":
        straps = _line(*pts([(-8, -2)])[0], *ankle, fill, 1.4) + _line(*pts([(8, -2)])[0], *pts([(2, -9)])[0], fill, 1.4)
        return sole + straps
    if kind == "flipflop":
        toe = pts([(6, -2)])[0]
        return sole + _line(*toe, *pts([(-4, -6)])[0], fill, 1.4) + _line(*toe, *pts([(8, -6)])[0], fill, 1.4)
    return sole + _poly(pts([(-2, -7), (12, -7), (12, -2), (-2, -2)]), fill, edge, 0.8)  # slide



def grid_marks(hit: bool = False, show_half: bool = True) -> str:
    """The Cutting Room grid: hairlines at one third (and one half) of shoulders-to-floor."""
    third = y_at(1 / 3)
    color = GOLD if hit else "currentColor"
    parts = [_line(36, SHOULDER_Y, 264, SHOULDER_Y, "currentColor", 0.6, "2 4").replace("/>", ' opacity="0.45"/>')]
    parts.append(_line(36, third, 264, third, color, 1.8 if hit else 0.9, "" if hit else "4 4"))
    parts.append(f'<text x="268" y="{_n(third + 4)}" font-size="13" fill="{color}" font-weight="600">&#8531;</text>')
    if show_half:
        half = y_at(0.5)
        parts.append(_line(36, half, 264, half, "currentColor", 0.7, "2 5").replace("/>", ' opacity="0.55"/>'))
        parts.append(f'<text x="268" y="{_n(half + 4)}" font-size="13" fill="currentColor" opacity="0.6">&#189;</text>')
    return "".join(parts)


def figure(look: Any, *, grid: bool = False, hit: bool = False) -> str:
    """The inner SVG markup (no ``<svg>`` wrapper) of a look on the mannequin."""
    look = normalize(look)
    top, bottom = look["top"], look["bottom"]
    break_y = y_at(bottom["rise"]) if top["tuck"] else y_at(top["length"])
    parts = [_mannequin()]
    feet = (135.0, 165.0)
    parts.append(_shoe(look["shoes"]["kind"], look["shoes"]["color"], feet[0], False))
    parts.append(_shoe(look["shoes"]["kind"], look["shoes"]["color"], feet[1], True))
    parts.append(_bottom(bottom))
    if top["tuck"] or top["length"] <= bottom["rise"]:
        parts.insert(1, _top(top, max(break_y, y_at(bottom["rise"]) + 2)))  # under the waistband
    else:
        parts.append(_top(top, break_y))
    if "belt" in look and not look["belt"]["over"]:
        belt_y = y_at(bottom["rise"]) if top["tuck"] else max(y_at(bottom["rise"]), break_y - 14)
        half = _torso_side(belt_y, _PAD[top["fit"]], top["fit"] == "oversized")
        color = look["belt"]["color"]
        parts.append(f'<rect x="{_n(half - 1)}" y="{_n(belt_y - 5)}" width="{_n(2 * (CX - half) + 2)}" height="11" '
                     f'fill="{color}" stroke="{_edge(color)}" stroke-width="1"/>')
    if "layer" in look:
        parts.append(_layer(look["layer"]))
    if "belt" in look and look["belt"]["over"]:  # a belt cinched over the coat
        belt_y = y_at(bottom["rise"]) - 4
        color = look["belt"]["color"]
        parts.append(f'<rect x="96" y="{_n(belt_y - 7)}" width="108" height="15" fill="{color}" stroke="{_edge(color)}" stroke-width="1"/>')
    if grid:
        parts.append(grid_marks(hit))
    return "".join(parts)


def _wrap(inner: str, view: tuple[float, float, float, float], label: str) -> str:
    x, y, w, h = view
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{_n(x)} {_n(y)} {_n(w)} {_n(h)}" '
            f'role="img" aria-label="{html.escape(label, quote=True)}">{inner}</svg>')


def look_svg(look: Any, label: str, *, grid: bool = False, hit: bool = False) -> str:
    """A whole look on the mannequin as a standalone 300x400 SVG."""
    return _wrap(figure(look, grid=grid, hit=hit), CROPS["full"], label)


def crop_svg(look: Any, crop: str, label: str) -> str:
    """Part of a look (``CROPS``), for a rack thumbnail or a close-up."""
    if crop not in CROPS:
        raise LookError(f"crop must be one of {', '.join(CROPS)}")
    return _wrap(figure(look), CROPS[crop], label)


def _mark(kind: str, x: float, y: float) -> str:
    """A drawn tick (yes) or cross (no) in a small circle, for plate panels."""
    if kind == "yes":
        return (f'<circle cx="{_n(x)}" cy="{_n(y)}" r="11" fill="{GOLD}"/>'
                + _path(f"M{_n(x - 5)},{_n(y)} l3.5,4 l6.5,-8", stroke="#ffffff", width=2.2))
    return (f'<circle cx="{_n(x)}" cy="{_n(y)}" r="11" fill="none" stroke="currentColor" stroke-width="1.4" opacity="0.6"/>'
            + _path(f"M{_n(x - 4)},{_n(y - 4)} l8,8 M{_n(x + 4)},{_n(y - 4)} l-8,8", stroke="currentColor", width=1.6))


def plate_svg(panels: Sequence[Mapping[str, Any]], label: str) -> str:
    """Several looks side by side, each cropped (full, shoulder, waist, hem), labelled and marked.

    A panel is ``{"look": LOOK, "crop": "full", "label": "Natural", "mark": "yes"|"no"|None,
    "grid": False}``. Every panel gets the same box, so crops of different sizes line up.
    """
    if not panels or len(panels) > 5:
        raise LookError("a plate has 1 to 5 panels")
    box_w = 150.0 if any(panel.get("crop", "full") == "full" for panel in panels) else 130.0
    box_h = 200.0 if box_w == 150.0 else 110.0
    caption_h = 44.0
    inner = []
    for index, panel in enumerate(panels):
        crop = panel.get("crop", "full")
        if crop not in CROPS:
            raise LookError(f"crop must be one of {', '.join(CROPS)}")
        cx, cy, cw, ch = CROPS[crop]
        scale = min(box_w / cw, box_h / ch)
        w, h = cw * scale, ch * scale
        x0 = index * box_w + (box_w - w) / 2
        art = figure(panel["look"], grid=bool(panel.get("grid")), hit=bool(panel.get("hit")))
        inner.append(f'<svg x="{_n(x0)}" y="{_n(box_h - h)}" width="{_n(w)}" height="{_n(h)}" '
                     f'viewBox="{_n(cx)} {_n(cy)} {_n(cw)} {_n(ch)}">{art}</svg>')
        text_x = index * box_w + box_w / 2
        if panel.get("label"):
            inner.append(f'<text x="{_n(text_x)}" y="{_n(box_h + 18)}" font-size="12" text-anchor="middle" '
                         f'fill="currentColor" letter-spacing="0.06em">{html.escape(str(panel["label"]))}</text>')
        if panel.get("mark") in ("yes", "no"):
            inner.append(_mark(panel["mark"], text_x, box_h + 33 if panel.get("label") else box_h + 18))
    return _wrap("".join(inner), (0, 0, box_w * len(panels), box_h + caption_h), label)


# -- hotspots ---------------------------------------------------------------


def anchor(look: Any, name: str) -> tuple[float, float]:
    """Where a named part of a look sits on its 300x400 SVG, as 0-1 fractions (x, y).

    Loupe hotspots name an anchor instead of hand-typed coordinates, so they always land on
    the garment as drawn.
    """
    look = normalize(look)
    top, bottom = look["top"], look["bottom"]
    pad = _PAD[top["fit"]]
    waist_y = y_at(bottom["rise"])
    points = {
        "collar": (CX, 90),
        "lapel": (2 * CX - 136, 118),  # right side: clear of the left shoulder-seam spot
        "button": (CX, 170),
        "shoulder-seam": (_shoulder(top["seam"], pad)[0] + 3, SHOULDER_Y + 8),
        "cuff": (96, 240),
        "waist": (CX, waist_y + 2),
        "belt": (CX, waist_y),
        "hem": (126, HEM_Y[bottom["hem"]] - 6),
        "shoe": (2 * CX - 130, FLOOR_Y - 7),  # right shoe: clear of the left hem spot
        "knee": (128, 305),
    }
    if "layer" in look:
        layer = look["layer"]
        lpad = _PAD[layer["fit"]] + 5
        points["shoulder-seam"] = (_shoulder(layer["seam"], lpad)[0] + 3, SHOULDER_Y + 8)
        points["coat-edge"] = (CX - 13, (140 + y_at(layer["length"])) / 2)
        points["coat-hem"] = (118, y_at(layer["length"]) - 4)
    if name not in points:
        raise LookError(f"anchor must be one of {', '.join(sorted(points))}")
    x, y = points[name]
    return round(x / W, 3), round(y / H, 3)


def slider_frames(look: Any, control: str, values: Sequence[float], target: float, tolerance: float, label: str) -> list[str]:
    """One SVG per slider position: the look with ``control`` set to that value, grid on.

    ``tuck`` moves an untucked top's hem; ``rise`` moves the waistband of a tucked look;
    ``jacket`` moves the layer's hem; ``hem`` moves the trouser break stage. The grid line
    turns gold on frames within ``tolerance`` of ``target``.
    """
    base = normalize(look)
    frames = []
    for value in values:
        current = {part: dict(fields) for part, fields in base.items()}
        if control == "tuck":
            current["top"]["length"], current["top"]["tuck"] = float(value), False
        elif control == "rise":
            current["bottom"]["rise"], current["top"]["tuck"] = float(value), True
        elif control == "jacket":
            if "layer" not in current:
                raise LookError("a jacket slider needs a layer")
            current["layer"]["length"] = float(value)
        elif control == "hem":
            current["bottom"]["hem"] = int(value)
        else:
            raise LookError("control must be tuck, rise, jacket or hem")
        hit = abs(value - target) <= tolerance + 1e-9
        frames.append(look_svg(current, label, grid=control != "hem", hit=hit and control != "hem"))
    return frames


def measure(look: Any, control: str, value: float) -> float:
    """What a slider at ``value`` shows: the break ratio (tuck, rise), the layer hem, or the hem stage."""
    current = {part: dict(fields) for part, fields in normalize(look).items()}
    if control == "tuck":
        current["top"]["length"], current["top"]["tuck"] = float(value), False
        return ratio(current)
    if control == "rise":
        current["bottom"]["rise"], current["top"]["tuck"] = float(value), True
        return ratio(current)
    if control == "jacket":
        return round(float(value), 3)
    if control == "hem":
        return float(int(value))
    raise LookError("control must be tuck, rise, jacket or hem")
