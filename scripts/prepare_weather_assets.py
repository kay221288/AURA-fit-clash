"""Prepare transparent WebP assets for the redesigned Weather & Forecast board.

Crops the brass frame, baroque filigree crest, and 12 engraved antique-gold
weather icons from the user-supplied transparent PNGs into public/weather/.
"""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
from PIL import Image

ICON_NAMES: list[tuple[int, int, str]] = [
    (0, 0, "sunny"),
    (0, 1, "sunny-wind"),
    (0, 2, "partly-cloudy"),
    (0, 3, "cloudy"),
    (1, 0, "light-rain"),
    (1, 1, "heavy-rain"),
    (1, 2, "storm"),
    (1, 3, "snow"),
    (2, 0, "windy"),
    (2, 1, "fog"),
    (2, 2, "clear-night"),
    (2, 3, "cloudy-night"),
]


def tight_crop(image: Image.Image, alpha_threshold: int = 24, pad: int = 4) -> Image.Image:
    """Crop tightly around visible pixels while clearing faint stray dust."""
    rgba = image.convert("RGBA")
    arr = np.array(rgba)
    alpha = arr[:, :, 3]
    ys, xs = np.where(alpha > alpha_threshold)
    if len(xs) == 0 or len(ys) == 0:
        return rgba
    x0 = max(0, int(xs.min()) - pad)
    y0 = max(0, int(ys.min()) - pad)
    x1 = min(rgba.width, int(xs.max()) + 1 + pad)
    y1 = min(rgba.height, int(ys.max()) + 1 + pad)
    cropped = arr[y0:y1, x0:x1].copy()
    # Zero out barely-visible stray fringe outside true anti-aliased edges.
    cropped[cropped[:, :, 3] <= 8, 3] = 0
    return Image.fromarray(cropped, mode="RGBA")


def save_webp(image: Image.Image, dest: Path, max_side: int | None = None, quality: int = 90) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    out = image
    if max_side and max(out.width, out.height) > max_side:
        scale = max_side / max(out.width, out.height)
        out = out.resize((round(out.width * scale), round(out.height * scale)), Image.Resampling.LANCZOS)
    out.save(dest, "WEBP", quality=quality, method=6)


def normalize_icon(cell: Image.Image, canvas_size: int = 256, inner_size: int = 228) -> Image.Image:
    """Crop an icon tightly and center it uniformly on a square transparent canvas."""
    cropped = tight_crop(cell, alpha_threshold=20, pad=2)
    scale = inner_size / max(cropped.width, cropped.height)
    resized = cropped.resize(
        (max(1, round(cropped.width * scale)), max(1, round(cropped.height * scale))),
        Image.Resampling.LANCZOS,
    )
    canvas = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
    ox = (canvas_size - resized.width) // 2
    oy = (canvas_size - resized.height) // 2
    canvas.paste(resized, (ox, oy), resized)
    return canvas


def build_assets(frame_src: Path, crest_src: Path, icons_src: Path, out_dir: Path) -> None:
    frame = tight_crop(Image.open(frame_src), alpha_threshold=28, pad=3)
    save_webp(frame, out_dir / "frame.webp", max_side=1120, quality=92)
    print(f"frame.webp: {frame.size}")

    crest = tight_crop(Image.open(crest_src), alpha_threshold=24, pad=4)
    save_webp(crest, out_dir / "crest.webp", max_side=900, quality=92)
    print(f"crest.webp: {crest.size}")

    sheet = Image.open(icons_src).convert("RGBA")
    cell_w = sheet.width // 4
    cell_h = sheet.height // 3
    for row, col, name in ICON_NAMES:
        cell = sheet.crop((col * cell_w, row * cell_h, (col + 1) * cell_w, (row + 1) * cell_h))
        icon = normalize_icon(cell)
        save_webp(icon, out_dir / "icons" / f"{name}.webp", quality=92)
        print(f"icons/{name}.webp: {icon.size}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--frame", type=Path, required=True)
    parser.add_argument("--crest", type=Path, required=True)
    parser.add_argument("--icons", type=Path, required=True)
    parser.add_argument("--out", type=Path, default=Path("public/weather"))
    args = parser.parse_args()
    build_assets(args.frame, args.crest, args.icons, args.out)


if __name__ == "__main__":
    main()
