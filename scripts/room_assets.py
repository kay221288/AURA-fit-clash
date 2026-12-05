"""Builds public/room/*.webp from the originals in ui-redesign/assets/ (kept out of git).

``server/.venv/bin/python scripts/room_assets.py``

Each cutout loses its coloured fringe and transparent padding and is resized to about twice
the size it is shown at. The rail sheet is split into the rail and its ring, and only the
floor is taken from the room photo: the wall itself is drawn in CSS.
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageChops, ImageEnhance, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "ui-redesign" / "assets"
OUT = ROOT / "public" / "room"

# name -> output width in pixels
CUTOUTS = {"board": 1280, "curtain": 720, "spotlight": 150, "clash-locked": 1200, "robot-button": 112}
# the phone display's own art, in ui-redesign/assets/phone/
PHONE = {"tag-ivory": 400, "tag-gold": 400, "chain": 48, "seal-gold": 192}
FLOOR_TOP = 0.953  # where the boards start in room-bg.png, as a share of its height


def clean(image: Image.Image) -> Image.Image:
    """Drop the speckled fringe: pull the alpha edge in by a pixel and cut near-clear pixels."""
    red, green, blue, alpha = image.convert("RGBA").split()
    alpha = ImageChops.darker(alpha, alpha.filter(ImageFilter.MinFilter(5)))
    alpha = alpha.point(lambda value: 0 if value < 48 else value)
    return Image.merge("RGBA", (red, green, blue, alpha))


def trim(image: Image.Image) -> Image.Image:
    box = image.getchannel("A").getbbox()
    return image.crop(box) if box else image


def bands(image: Image.Image) -> list[Image.Image]:
    """The separate things stacked in one sheet: runs of rows with anything opaque in them."""
    alpha = image.getchannel("A")
    filled = [alpha.crop((0, row, image.width, row + 1)).getbbox() is not None for row in range(image.height)]
    found, start = [], None
    for row, solid in enumerate([*filled, False]):
        if solid and start is None:
            start = row
        elif not solid and start is not None:
            if row - start > 20:
                found.append(trim(image.crop((0, start, image.width, row))))
            start = None
    return found


def save(image: Image.Image, name: str, width: int) -> None:
    if image.width > width:
        image = image.resize((width, round(image.height * width / image.width)), Image.LANCZOS)
    path = OUT / f"{name}.webp"
    image.save(path, "WEBP", quality=84, method=6)
    print(f"{path.relative_to(ROOT)}  {image.width}x{image.height}  {path.stat().st_size // 1024} KB")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for name, width in CUTOUTS.items():
        save(trim(clean(Image.open(SOURCE / f"{name}.png"))), name, width)
    for name, width in PHONE.items():
        save(trim(clean(Image.open(SOURCE / "phone" / f"{name}.png"))), name, width)
    rail, ring = bands(clean(Image.open(SOURCE / "rail.png")))
    save(rail, "rail", 1600)
    save(ring, "ring", 40)
    room = Image.open(SOURCE / "room-bg.png").convert("RGB")
    floor = room.crop((0, round(room.height * FLOOR_TOP), room.width, room.height))
    save(ImageEnhance.Color(floor).enhance(0.72), "floor", 1920)


if __name__ == "__main__":
    main()
