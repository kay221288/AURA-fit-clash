"""Deterministic garment color extraction and fashion color harmony (no AI required).

Extracts the dominant garment color from uploaded wardrobe photos (ignoring transparent
cut-out regions or near-white studio backgrounds), maps it to AURA's fashion color
vocabulary using perceptual CIELAB distance, and scores two-color outfit harmony.
"""

from __future__ import annotations

import colorsys
import io
import math
from dataclasses import dataclass

import numpy as np
from PIL import Image

# Curated atelier fashion palette: (display name, hex, voice-friendly base token, is_neutral)
FASHION_PALETTE: tuple[tuple[str, str, str, bool], ...] = (
    ("Black", "#161414", "black", True),
    ("Charcoal", "#3d3d42", "charcoal", True),
    ("Grey", "#8c8c92", "grey", True),
    ("White", "#f5f4f0", "white", True),
    ("Ivory", "#efe8da", "ivory", True),
    ("Cream", "#e8d9be", "cream", True),
    ("Beige", "#d2be9e", "beige", True),
    ("Camel", "#b88a56", "camel", True),
    ("Brown", "#6b442a", "brown", True),
    ("Navy", "#1d2b4a", "navy", True),
    ("Denim", "#4b6c94", "denim", True),
    ("Blue", "#3a6ea5", "blue", False),
    ("Burgundy", "#6e1c2c", "burgundy", False),
    ("Crimson", "#a41c34", "crimson", False),
    ("Red", "#c42b2b", "red", False),
    ("Rust", "#a84c28", "rust", False),
    ("Orange", "#d97228", "orange", False),
    ("Yellow", "#dfb636", "yellow", False),
    ("Gold", "#c49b3b", "gold", False),
    ("Olive", "#5d6b38", "olive", False),
    ("Green", "#2e6b4a", "green", False),
    ("Pink", "#d88ca4", "pink", False),
    ("Lavender", "#a892c4", "lavender", False),
    ("Purple", "#5e3678", "purple", False),
)


@dataclass(frozen=True)
class ColorInfo:
    name: str
    hex: str
    base: str
    neutral: bool

    def to_json(self) -> dict:
        return {"name": self.name, "hex": self.hex, "base": self.base, "neutral": self.neutral}


def _hex_to_rgb(code: str) -> tuple[int, int, int]:
    s = code.strip().lstrip("#")
    if len(s) != 6:
        raise ValueError(f"Expected 6-digit hex color, got {code!r}")
    return int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16)


def _rgb_to_lab(r: float, g: float, b: float) -> tuple[float, float, float]:
    """Convert sRGB (0-255) to CIE L*a*b* (D65) for perceptual color matching."""
    def lin(c: float) -> float:
        v = c / 255.0
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4

    rl, gl, bl = lin(r), lin(g), lin(b)
    x = (rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375) / 0.95047
    y = rl * 0.2126729 + gl * 0.7151522 + bl * 0.0721750
    z = (rl * 0.0193339 + gl * 0.1191920 + bl * 0.9503041) / 1.08883

    def f(t: float) -> float:
        return t ** (1 / 3) if t > 0.008856 else (7.787 * t) + (16 / 116)

    fx, fy, fz = f(x), f(y), f(z)
    return 116.0 * fy - 16.0, 500.0 * (fx - fy), 200.0 * (fy - fz)


_PALETTE_LAB: tuple[tuple[ColorInfo, tuple[float, float, float]], ...] = tuple(
    (ColorInfo(name, hx, base, neutral), _rgb_to_lab(*_hex_to_rgb(hx)))
    for name, hx, base, neutral in FASHION_PALETTE
)


def nearest_fashion_color(r: float, g: float, b: float) -> ColorInfo:
    """Return the closest named fashion color in perceptual CIELAB space."""
    L, a, b_val = _rgb_to_lab(r, g, b)
    best_info = _PALETTE_LAB[0][0]
    best_dist = float("inf")
    for info, (pL, pa, pb) in _PALETTE_LAB:
        dist = (L - pL) ** 2 + (a - pa) ** 2 + (b_val - pb) ** 2
        if dist < best_dist:
            best_dist = dist
            best_info = info
    return best_info


def extract_garment_color(image_bytes: bytes) -> ColorInfo | None:
    """Extract the dominant garment color from image bytes (WebP/JPEG/PNG/HEIC).

    Uses opaque pixels if the image has transparency (e.g., a wardrobe cut-out),
    otherwise samples the center region and filters out near-white studio backdrops
    unless the garment itself is predominantly white/ivory.
    """
    try:
        im = Image.open(io.BytesIO(image_bytes)).convert("RGBA")
    except Exception:
        return None
    im.thumbnail((96, 96), Image.Resampling.BILINEAR)
    arr = np.asarray(im, dtype=np.float32)
    rgb = arr[..., :3]
    alpha = arr[..., 3]

    opaque_mask = alpha >= 160
    has_cutout = bool(np.any(~opaque_mask))
    if has_cutout and np.count_nonzero(opaque_mask) >= 16:
        pixels = rgb[opaque_mask]
    else:
        # Center-weighted crop (middle 60%) to avoid background edges on raw photos
        h, w = rgb.shape[:2]
        y0, y1 = int(h * 0.2), max(int(h * 0.8), int(h * 0.2) + 1)
        x0, x1 = int(w * 0.2), max(int(w * 0.8), int(w * 0.2) + 1)
        pixels = rgb[y0:y1, x0:x1].reshape(-1, 3)

    if len(pixels) == 0:
        return None

    # Ignore pure-white studio backdrop when enough non-white garment pixels exist
    non_white = pixels[~((pixels[:, 0] > 242) & (pixels[:, 1] > 242) & (pixels[:, 2] > 242))]
    sample = non_white if len(non_white) >= max(16, int(len(pixels) * 0.2)) else pixels

    # Quantize to 16-level buckets per channel and take the mode bucket's mean RGB
    buckets = (sample // 16).astype(np.int32)
    keys = (buckets[:, 0] << 8) | (buckets[:, 1] << 4) | buckets[:, 2]
    uniq, counts = np.unique(keys, return_counts=True)
    dominant_key = uniq[int(np.argmax(counts))]
    dominant_pixels = sample[keys == dominant_key]
    mean_rgb = dominant_pixels.mean(axis=0)
    r, g, b = float(mean_rgb[0]), float(mean_rgb[1]), float(mean_rgb[2])
    matched = nearest_fashion_color(r, g, b)
    exact_hex = f"#{round(r):02x}{round(g):02x}{round(b):02x}"
    return ColorInfo(name=matched.name, hex=exact_hex, base=matched.base, neutral=matched.neutral)


def color_harmony(hex_a: str, hex_b: str) -> dict[str, object]:
    """Score how well two garment hex colors pair together (0-100) with a harmony rule."""
    ra, ga, ba = _hex_to_rgb(hex_a)
    rb, gb, bb = _hex_to_rgb(hex_b)
    info_a = nearest_fashion_color(ra, ga, ba)
    info_b = nearest_fashion_color(rb, gb, bb)

    if info_a.neutral and info_b.neutral:
        return {"score": 92, "rule": "neutral", "label": "Tonal neutral pairing"}
    if info_a.neutral or info_b.neutral:
        return {"score": 90, "rule": "neutral-anchor", "label": "Neutral anchors the accent"}

    ha, _, sa = colorsys.rgb_to_hls(ra / 255.0, ga / 255.0, ba / 255.0)
    hb, _, sb = colorsys.rgb_to_hls(rb / 255.0, gb / 255.0, bb / 255.0)
    diff = abs(ha - hb) * 360.0
    hue_gap = min(diff, 360.0 - diff)

    if hue_gap <= 18.0:
        return {"score": 88, "rule": "monochrome", "label": "Monochromatic"}
    if hue_gap <= 48.0:
        return {"score": 84, "rule": "analogous", "label": "Analogous harmony"}
    if 150.0 <= hue_gap <= 210.0:
        return {"score": 86, "rule": "complementary", "label": "Complementary contrast"}
    if 105.0 <= hue_gap <= 135.0:
        return {"score": 78, "rule": "triadic", "label": "Triadic contrast"}
    # Clashing mid-gap hues soften slightly if one is desaturated
    score = 64 if min(sa, sb) < 0.35 else 52
    return {"score": score, "rule": "tension", "label": "High-contrast clash"}


_BY_TOKEN: dict[str, ColorInfo] = {}
for _name, _hx, _base, _neutral in FASHION_PALETTE:
    _info = ColorInfo(_name, _hx, _base, _neutral)
    _BY_TOKEN[_name.lower()] = _info
    _BY_TOKEN[_base.lower()] = _info
_BY_TOKEN["gray"] = _BY_TOKEN["grey"]
_BY_TOKEN["off-white"] = _BY_TOKEN["ivory"]
_BY_TOKEN["tan"] = _BY_TOKEN["camel"]
_BY_TOKEN["khaki"] = _BY_TOKEN["beige"]


def resolve_color_info(value: str | None) -> ColorInfo | None:
    """Resolve a hex color or fashion color name/phrase to a ColorInfo."""
    raw = str(value or "").strip()
    if not raw:
        return None
    if raw.startswith("#") and len(raw.lstrip("#")) == 6:
        try:
            r, g, b = _hex_to_rgb(raw)
            matched = nearest_fashion_color(r, g, b)
            return ColorInfo(matched.name, raw.lower(), matched.base, matched.neutral)
        except ValueError:
            pass
    lowered = raw.lower()
    if lowered in _BY_TOKEN:
        return _BY_TOKEN[lowered]
    padded = f" {lowered} "
    for token, info in _BY_TOKEN.items():
        if f" {token} " in padded or token in lowered:
            return info
    return None


def item_color_info(item: dict) -> ColorInfo | None:
    """Best-effort ColorInfo from a wardrobe item dict (color_hex, color, or name)."""
    return (
        resolve_color_info(item.get("color_hex"))
        or resolve_color_info(item.get("color"))
        or resolve_color_info(item.get("name"))
    )


def evaluate_outfit_harmony(
    selected: list[dict],
    wardrobe: list[dict] | None = None,
) -> dict[str, object]:
    """Score a 2-3 piece outfit in CIELAB space and suggest a 1-tap closet swap if colors clash."""
    if len(selected) < 2:
        return {
            "ok": False,
            "score": 0,
            "rule": "incomplete",
            "label": "Need 2–3 pieces",
            "line": "Pick at least two pieces, darling—one garment is a monologue, not an outfit.",
            "pairs": [],
            "swap": None,
        }

    resolved: list[tuple[dict, ColorInfo | None]] = [(item, item_color_info(item)) for item in selected]
    pairs: list[dict[str, object]] = []
    for i in range(len(resolved)):
        for j in range(i + 1, len(resolved)):
            item_a, info_a = resolved[i]
            item_b, info_b = resolved[j]
            if info_a and info_b:
                h = color_harmony(info_a.hex, info_b.hex)
            else:
                h = {"score": 80, "rule": "unknown", "label": "Classic pairing"}
            pairs.append({
                "aId": item_a.get("id"),
                "aName": item_a.get("name") or "Piece A",
                "aColor": info_a.name if info_a else (item_a.get("color") or "Unknown"),
                "bId": item_b.get("id"),
                "bName": item_b.get("name") or "Piece B",
                "bColor": info_b.name if info_b else (item_b.get("color") or "Unknown"),
                "score": int(h["score"]),
                "rule": str(h["rule"]),
                "label": str(h["label"]),
            })

    weakest = min(pairs, key=lambda p: int(p["score"]))
    avg_score = round(sum(int(p["score"]) for p in pairs) / len(pairs))
    overall_score = min(avg_score, int(weakest["score"]) + 8) if int(weakest["score"]) < 70 else avg_score

    swap = None
    if int(weakest["score"]) < 72 and wardrobe:
        selected_ids = {item.get("id") for item in selected}
        best_gain = 0
        best_swap = None
        for idx, (piece, _) in enumerate(resolved):
            if piece.get("id") not in (weakest["aId"], weakest["bId"]):
                continue
            cat = str(piece.get("category") or "").lower()
            others = [p for k, (p, _) in enumerate(resolved) if k != idx]
            for cand in wardrobe:
                if cand.get("id") in selected_ids:
                    continue
                if str(cand.get("category") or "").lower() != cat:
                    continue
                cand_info = item_color_info(cand)
                if not cand_info:
                    continue
                cand_scores = []
                for other in others:
                    other_info = item_color_info(other)
                    if other_info:
                        cand_scores.append(int(color_harmony(cand_info.hex, other_info.hex)["score"]))
                if not cand_scores:
                    continue
                cand_min = min(cand_scores)
                gain = cand_min - int(weakest["score"])
                if cand_min >= 78 and gain > best_gain:
                    best_gain = gain
                    best_swap = {
                        "replaceId": piece.get("id"),
                        "replaceName": piece.get("name") or "that piece",
                        "withId": cand.get("id"),
                        "withName": cand.get("name") or "this piece",
                        "withColor": cand_info.name,
                        "newScore": cand_min,
                    }
        swap = best_swap

    if overall_score >= 88:
        line = f"{overall_score}/100 — {weakest['label']}. Effortless cohesion, darling. Wear it before someone copies you."
        face = "verified"
    elif overall_score >= 74:
        line = f"{overall_score}/100 — {weakest['label']}. Clean balance; the proportions can carry the room."
        face = "ready"
    elif swap:
        line = (
            f"{overall_score}/100 — {weakest['aColor']} and {weakest['bColor']} are fighting. "
            f"Swap {swap['replaceName']} for {swap['withName']} and thank me later."
        )
        face = "judging"
    else:
        line = (
            f"{overall_score}/100 — {weakest['aColor']} and {weakest['bColor']} are in a turf war, darling. "
            "Anchor one of them with a neutral."
        )
        face = "judging"

    return {
        "ok": True,
        "score": overall_score,
        "rule": weakest["rule"],
        "label": weakest["label"],
        "line": line,
        "face": face,
        "pairs": pairs,
        "swap": swap,
    }
