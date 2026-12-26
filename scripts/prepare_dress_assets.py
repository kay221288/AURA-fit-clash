"""Prepare transparent WebP assets for the redesigned Dress Me board.

Slices the stitched burgundy leather board, gold title flourishes, brushed brass
Shuffle Look button, stitched burgundy Lock In Fit button, and Locked/Unlocked
antique-brass toggle switches into public/dress/.
"""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
from PIL import Image


def tight_crop(image: Image.Image, alpha_threshold: int = 24, pad: int = 4) -> Image.Image:
    rgba = image.convert("RGBA")
    arr = np.array(rgba)
    ys, xs = np.where(arr[:, :, 3] > alpha_threshold)
    if len(xs) == 0 or len(ys) == 0:
        return rgba
    x0 = max(0, int(xs.min()) - pad)
    y0 = max(0, int(ys.min()) - pad)
    x1 = min(rgba.width, int(xs.max()) + 1 + pad)
    y1 = min(rgba.height, int(ys.max()) + 1 + pad)
    cropped = arr[y0:y1, x0:x1].copy()
    cropped[cropped[:, :, 3] <= 8, 3] = 0
    return Image.fromarray(cropped, mode="RGBA")


def save_webp(image: Image.Image, dest: Path, max_side: int | None = None, quality: int = 92) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    out = image
    if max_side and max(out.width, out.height) > max_side:
        scale = max_side / max(out.width, out.height)
        out = out.resize((round(out.width * scale), round(out.height * scale)), Image.Resampling.LANCZOS)
    out.save(dest, "WEBP", quality=quality, method=6)


def build_assets(board_src: Path, controls_src: Path, flourish_src: Path, out_dir: Path) -> None:
    board = tight_crop(Image.open(board_src), alpha_threshold=28, pad=3)
    save_webp(board, out_dir / "board.webp", max_side=1180, quality=90)
    print(f"board.webp: {board.size}")

    flourish = Image.open(flourish_src).convert("RGBA")
    mid_x = flourish.width // 2
    fl_left = tight_crop(flourish.crop((0, 0, mid_x, flourish.height)), alpha_threshold=20, pad=3)
    fl_right = tight_crop(flourish.crop((mid_x, 0, flourish.width, flourish.height)), alpha_threshold=20, pad=3)
    save_webp(fl_left, out_dir / "flourish-left.webp", max_side=360, quality=92)
    save_webp(fl_right, out_dir / "flourish-right.webp", max_side=360, quality=92)
    print(f"flourish-left.webp: {fl_left.size}, flourish-right.webp: {fl_right.size}")

    ctrl = Image.open(controls_src).convert("RGBA")
    # Vertical bands: top = Shuffle Look button, middle = two Lock/Unlocked toggles, bottom = Lock In Fit button.
    btn_shuffle = tight_crop(ctrl.crop((250, 120, 1750, 560)), alpha_threshold=24, pad=4)
    btn_lock_in = tight_crop(ctrl.crop((250, 760, 1750, 1220)), alpha_threshold=24, pad=4)
    # Isolate the brass toggle pills themselves (excluding the text labels on either side).
    toggle_locked = tight_crop(ctrl.crop((450, 600, 665, 735)), alpha_threshold=24, pad=3)
    toggle_unlocked = tight_crop(ctrl.crop((1220, 600, 1430, 735)), alpha_threshold=24, pad=3)

    save_webp(btn_shuffle, out_dir / "btn-shuffle.webp", max_side=640, quality=92)
    save_webp(btn_lock_in, out_dir / "btn-lock-in.webp", max_side=640, quality=92)
    save_webp(toggle_locked, out_dir / "toggle-locked.webp", max_side=220, quality=94)
    save_webp(toggle_unlocked, out_dir / "toggle-unlocked.webp", max_side=220, quality=94)
    print(
        f"btn-shuffle: {btn_shuffle.size}, btn-lock-in: {btn_lock_in.size}, "
        f"toggle-locked: {toggle_locked.size}, toggle-unlocked: {toggle_unlocked.size}"
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--board", type=Path, required=True)
    parser.add_argument("--controls", type=Path, required=True)
    parser.add_argument("--flourish", type=Path, required=True)
    parser.add_argument("--out", type=Path, default=Path("public/dress"))
    args = parser.parse_args()
    build_assets(args.board, args.controls, args.flourish, args.out)


if __name__ == "__main__":
    main()
