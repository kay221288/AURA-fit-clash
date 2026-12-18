"""Prepare Sanctum auth & initiate-oath assets from creative/ui-redesign/assets into public/auth/.

Converts the raw JPEGs into optimized WebP files with clean alpha cutouts:
- Exterior pure-black backgrounds are removed by border flood-fill so dark interiors
  (stained glass, dark gold lettering, wax shadows) remain 100% opaque.
- Floating gold title typography uses luminance-keyed smooth alpha with color recovery.
"""

from __future__ import annotations

from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "creative" / "ui-redesign" / "assets"
OUT = ROOT / "public" / "auth"


def _outer_black_mask(rgb: np.ndarray, threshold: int = 22) -> np.ndarray:
    """Return boolean mask of pixels connected to image borders whose max channel <= threshold."""
    h, w, _ = rgb.shape
    dark = rgb.max(axis=2) <= threshold
    visited = np.zeros((h, w), dtype=bool)
    q: deque[tuple[int, int]] = deque()

    for x in range(w):
        if dark[0, x] and not visited[0, x]:
            visited[0, x] = True
            q.append((0, x))
        if dark[h - 1, x] and not visited[h - 1, x]:
            visited[h - 1, x] = True
            q.append((h - 1, x))
    for y in range(h):
        if dark[y, 0] and not visited[y, 0]:
            visited[y, 0] = True
            q.append((y, 0))
        if dark[y, w - 1] and not visited[y, w - 1]:
            visited[y, w - 1] = True
            q.append((y, w - 1))

    while q:
        y, x = q.popleft()
        if y > 0 and dark[y - 1, x] and not visited[y - 1, x]:
            visited[y - 1, x] = True
            q.append((y - 1, x))
        if y + 1 < h and dark[y + 1, x] and not visited[y + 1, x]:
            visited[y + 1, x] = True
            q.append((y + 1, x))
        if x > 0 and dark[y, x - 1] and not visited[y, x - 1]:
            visited[y, x - 1] = True
            q.append((y, x - 1))
        if x + 1 < w and dark[y, x + 1] and not visited[y, x + 1]:
            visited[y, x + 1] = True
            q.append((y, x + 1))

    return visited


def _cutout_flood(im: Image.Image, threshold: int = 22, pad: int = 8, max_w: int = 1200) -> Image.Image:
    """Remove exterior black background via flood-fill, feather 1px edge, crop, and resize."""
    rgb = np.array(im.convert("RGB"))
    bg = _outer_black_mask(rgb, threshold=threshold)
    alpha = np.where(bg, 0, 255).astype(np.uint8)
    alpha_im = Image.fromarray(alpha, mode="L").filter(ImageFilter.GaussianBlur(radius=0.8))

    rgba = np.dstack([rgb, np.array(alpha_im)])
    fg = rgba[:, :, 3] > 16
    ys, xs = np.where(fg)
    y0 = max(0, int(ys.min()) - pad)
    y1 = min(rgb.shape[0], int(ys.max()) + pad + 1)
    x0 = max(0, int(xs.min()) - pad)
    x1 = min(rgb.shape[1], int(xs.max()) + pad + 1)

    cropped = Image.fromarray(rgba[y0:y1, x0:x1], mode="RGBA")
    if cropped.width > max_w:
        nh = round(cropped.height * max_w / cropped.width)
        cropped = cropped.resize((max_w, nh), Image.Resampling.LANCZOS)
    return cropped


def _cutout_luma(im: Image.Image, low: float = 10.0, high: float = 70.0, pad: int = 12, max_w: int = 960) -> Image.Image:
    """Extract glowing gold typography on pure black with smooth anti-aliased alpha."""
    rgb = np.array(im.convert("RGB"), dtype=np.float32)
    lum = rgb.max(axis=2)
    alpha = np.clip((lum - low) / (high - low), 0.0, 1.0)
    # Recover bright gold edge color against dark backgrounds
    safe_a = np.maximum(alpha, 0.08)[..., None]
    out_rgb = np.clip(rgb / np.where(alpha[..., None] < 0.99, np.sqrt(safe_a), 1.0), 0, 255)
    rgba = np.dstack([out_rgb, alpha * 255.0]).astype(np.uint8)

    fg = rgba[:, :, 3] > 20
    ys, xs = np.where(fg)
    y0 = max(0, int(ys.min()) - pad)
    y1 = min(rgb.shape[0], int(ys.max()) + pad + 1)
    x0 = max(0, int(xs.min()) - pad)
    x1 = min(rgb.shape[1], int(xs.max()) + pad + 1)

    cropped = Image.fromarray(rgba[y0:y1, x0:x1], mode="RGBA")
    if cropped.width > max_w:
        nh = round(cropped.height * max_w / cropped.width)
        cropped = cropped.resize((max_w, nh), Image.Resampling.LANCZOS)
    return cropped


def _extract_gold_frame(panel_rgba: Image.Image) -> Image.Image:
    """Extract only the ornate gold perimeter border and 4 corner filigree curls, leaving the center transparent."""
    arr = np.array(panel_rgba, dtype=np.float32)
    h, w, _ = arr.shape
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]

    # Region mask: 32px border strip + 185x185 corner filigree zones (rounded diagonal)
    yy, xx = np.ogrid[:h, :w]
    border = (yy < 32) | (yy >= h - 32) | (xx < 32) | (xx >= w - 32)
    c_tl = (xx + yy) < 235
    c_tr = ((w - 1 - xx) + yy) < 235
    c_bl = (xx + (h - 1 - yy)) < 235
    c_br = ((w - 1 - xx) + (h - 1 - yy)) < 235
    keep_zone = border | c_tl | c_tr | c_bl | c_br

    # Key gold strokes by warm luminance so dark gaps inside the corner curls become transparent
    warm = np.maximum(r, g)
    gold_alpha = np.clip((warm - 52.0) / 68.0, 0.0, 1.0)
    out_alpha = np.where(keep_zone, np.minimum(a / 255.0, gold_alpha), 0.0)

    out = arr.copy()
    out[:, :, 3] = np.clip(out_alpha * 255.0, 0, 255)
    return Image.fromarray(out.astype(np.uint8), mode="RGBA")


def build_all() -> None:
    OUT.mkdir(parents=True, exist_ok=True)

    # 1. Background (full-bleed Sanctum hall)
    bg = Image.open(SRC / "login backgroound.jpeg").convert("RGB")
    if bg.width > 1920:
        bg = bg.resize((1920, round(bg.height * 1920 / bg.width)), Image.Resampling.LANCZOS)
    bg.save(OUT / "login-bg.webp", "WEBP", quality=84, method=6)

    # 2. Panel (trim redundant eye crest above top frame border at y=387)
    panel_raw = Image.open(SRC / "login panel.jpeg").convert("RGB")
    panel_trimmed = panel_raw.crop((0, 380, panel_raw.width, panel_raw.height))
    panel = _cutout_flood(panel_trimmed, threshold=18, pad=6, max_w=1080)
    panel.save(OUT / "login-panel.webp", "WEBP", quality=88, method=6)
    _extract_gold_frame(panel).save(OUT / "login-frame.webp", "WEBP", quality=90, method=6)

    # 3. Title ("AURA / FIT & CLASH / The Order of the Golden Eye")
    title = _cutout_luma(Image.open(SRC / "login title.jpeg"), low=12.0, high=72.0, pad=12, max_w=920)
    title.save(OUT / "login-title.webp", "WEBP", quality=90, method=6)

    # 4. Button ("ENTER THE ORDER")
    button = _cutout_flood(Image.open(SRC / "login button.jpeg"), threshold=24, pad=8, max_w=820)
    button.save(OUT / "login-button.webp", "WEBP", quality=90, method=6)

    # 5. Contract parchment paper
    paper = _cutout_flood(Image.open(SRC / "contract paper.jpeg"), threshold=24, pad=6, max_w=1080)
    paper.save(OUT / "contract-paper.webp", "WEBP", quality=88, method=6)

    # 6. Red wax seal stamp
    seal = _cutout_flood(Image.open(SRC / "log in stamp.jpeg"), threshold=20, pad=8, max_w=480)
    seal.save(OUT / "wax-seal.webp", "WEBP", quality=90, method=6)

    for path in sorted(OUT.glob("*.webp")):
        im = Image.open(path)
        print(f"{path.name:22s} {im.size[0]:4d}x{im.size[1]:<4d} {im.mode:4s} {path.stat().st_size // 1024:4d} KB")


if __name__ == "__main__":
    build_all()
