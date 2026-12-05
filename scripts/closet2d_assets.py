"""Builds public/closet2d/ from the green-screen art in ui-redesign/assets/closet2d/green/.

``uv run --with pillow --with numpy --with imageio-ffmpeg scripts/closet2d_assets.py``

The green is keyed out here, once, instead of in the browser: no per-frame shader work on a
phone, and the stills and clips share one matte. Each pixel's alpha comes from how green it
is, the key colour (sampled from the corners, since video shifts it) is unmixed from the
edges, and green is capped at the other channels, which leaves gold, cream and burgundy
alone. Clips are written twice: VP9 WebM for most browsers and HEVC with alpha for Safari
(macOS only; elsewhere the .mov step is skipped).
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import imageio_ffmpeg
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "ui-redesign" / "assets" / "closet2d" / "green"
OUT = ROOT / "public" / "closet2d"
SIZE = 512  # shown at 264px or less

STILLS = ("idle hello blink reach scanning shocked sulking approving proud curious judging "
          "point point-side").split()
# name -> (first frame, end frame): the held tail is cut, and the blink is cut down to itself
CLIPS = {"hello": (0, 84), "shocked": (0, 66), "approving": (0, 82), "blink": (28, 43),
         "point-side": (0, 86), "tap": (0, 52)}
# The guide's body is point-side with its painted arm cut away left of the jacket, so the
# stretching SVG arm (src/lib/coachGuide.js) is the only one. Fractions of the square.
GUIDE_CUT = [(x / 1024, y / 1024) for x, y in ((0, 555), (206, 555), (196, 578), (192, 610), (188, 660), (188, 692), (0, 692))]


def key_out(rgb: np.ndarray) -> np.ndarray:
    """An RGB frame on flat green -> RGBA, with no green left in the edges."""
    pixels = rgb.astype(np.float32)
    patch = max(8, rgb.shape[0] // 50)
    corners = [pixels[:patch, :patch], pixels[:patch, -patch:], pixels[-patch:, :patch], pixels[-patch:, -patch:]]
    key = np.median(np.concatenate([corner.reshape(-1, 3) for corner in corners]), axis=0)
    green = pixels[..., 1] - np.maximum(pixels[..., 0], pixels[..., 2])
    full = key[1] - max(key[0], key[2])
    alpha = 1 - np.clip((green - 6) / (full * 0.88 - 6), 0, 1)
    alpha = np.clip((alpha - 0.06) / 0.9, 0, 1)
    solid = np.maximum(alpha, 0.05)[..., None]
    colour = np.clip((pixels - (1 - alpha[..., None]) * key) / solid, 0, 255)
    colour[..., 1] = np.minimum(colour[..., 1], np.maximum(colour[..., 0], colour[..., 2]))
    return np.dstack([bleed(colour, alpha > 0.02), alpha * 255]).round().astype(np.uint8)


def bleed(colour: np.ndarray, known: np.ndarray, steps: int = 12) -> np.ndarray:
    """Give clear pixels their neighbours' colour: the codecs halve colour resolution, and
    whatever hides under alpha 0 would otherwise creep back into the edge."""
    colour = np.where(known[..., None], colour, 0)
    known = known.copy()
    for _ in range(steps):
        total = np.zeros_like(colour)
        count = np.zeros(known.shape, np.float32)
        for shift, axis in ((1, 0), (-1, 0), (1, 1), (-1, 1)):
            near = np.roll(known, shift, axis)
            total += np.roll(colour, shift, axis) * near[..., None]
            count += near
        grown = ~known & (count > 0)
        colour[grown] = total[grown] / count[grown][..., None]
        known |= grown
    colour[~known] = (60, 30, 24)
    return colour


def shrink(rgba: np.ndarray) -> Image.Image:
    """Resize with colour weighted by alpha (Pillow's RGBa), so edges don't pick up the fill."""
    small = Image.fromarray(rgba, "RGBA").convert("RGBa").resize((SIZE, SIZE), Image.LANCZOS).convert("RGBA")
    pixels = np.asarray(small).astype(np.float32)
    return Image.fromarray(np.dstack([bleed(pixels[..., :3], pixels[..., 3] > 5), pixels[..., 3]]).round().astype(np.uint8), "RGBA")


def save_still(image: Image.Image, name: str) -> None:
    image.save(OUT / f"{name}.webp", "WEBP", quality=84, method=6, exact=True)


def frames(path: Path):
    reader = imageio_ffmpeg.read_frames(str(path))
    width, height = next(reader)["size"]
    for data in reader:
        yield np.frombuffer(data, np.uint8).reshape(height, width, 3)


def encode(images: list[Image.Image], target: Path, options: list[str]) -> bool:
    command = [imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgba",
               "-s", f"{SIZE}x{SIZE}", "-r", "24", "-i", "-", "-an", *options, str(target)]
    done = subprocess.run(command, input=b"".join(image.tobytes() for image in images), capture_output=True)
    if done.returncode:
        target.unlink(missing_ok=True)
        print(f"  {target.name} skipped: {done.stderr.decode()[-200:].strip()}", file=sys.stderr)
    return not done.returncode


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for name in STILLS:
        image = shrink(key_out(np.asarray(Image.open(SOURCE / f"{name}.png").convert("RGB"))))
        save_still(image, name)
        if name == "point-side":
            mask = Image.new("L", image.size, 255)
            ImageDraw.Draw(mask).polygon([(x * SIZE, y * SIZE) for x, y in GUIDE_CUT], fill=0)
            image.putalpha(Image.composite(image.getchannel("A"), mask, mask))
            save_still(image, "guide")
    for name, (first, end) in CLIPS.items():
        source = SOURCE / f"{name}.mp4"
        if not source.exists():
            print(f"{name}.mp4 is missing, skipped", file=sys.stderr)
            continue
        cut = [shrink(key_out(frame)) for index, frame in enumerate(frames(source)) if first <= index < end]
        save_still(cut[0], f"{name}.poster")
        encode(cut, OUT / f"{name}.webm", ["-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-b:v", "0", "-crf", "36",
                                           "-auto-alt-ref", "0", "-row-mt", "1"])
        encode(cut, OUT / f"{name}.mov", ["-c:v", "hevc_videotoolbox", "-alpha_quality", "0.75", "-b:v", "700k",
                                          "-pix_fmt", "bgra", "-tag:v", "hvc1", "-movflags", "+faststart"])
    total = sum(path.stat().st_size for path in OUT.iterdir())
    print(f"{OUT.relative_to(ROOT)}: {len(list(OUT.iterdir()))} files, {total // 1024} KB")


if __name__ == "__main__":
    main()
