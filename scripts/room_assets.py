"""Builds public/room/*.webp from the originals in ui-redesign/assets/ (kept out of git).

``server/.venv/bin/python scripts/room_assets.py``

Each cutout loses its coloured fringe and transparent padding and is resized to about twice
the size it is shown at. The rail sheet is split into the rail and its ring, and only the
floor is taken from the room photo: the wall itself is drawn in CSS.
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageStat

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "ui-redesign" / "assets"
OUT = ROOT / "public" / "room"

# name -> output width in pixels
CUTOUTS = {"board": 1280, "curtain": 720, "spotlight": 150, "robot-button": 112}
# the phone display's own art, in ui-redesign/assets/phone/
PHONE = {"seal-gold": 192}
# the swing tags and their brass hanger, already cut out cleanly: name -> output width in pixels
TAGS = {"tag-ivory": 320, "tag-gold": 320, "tag-burgundy": 320, "tag-ring": 64}
# tag-wide.png: the eyelet tab (left, top, right, bottom) and the row where the card's body starts.
# They are saved apart, so the page can stretch the body and keep the tab and eyelet round.
WIDE_TAB, WIDE_BODY, WIDE_WIDTH = (420, 0, 780, 200), 100, 800
# the phone's short tag, cut from the same art: columns beside the eyelet widen the flat top edge, and only
# the plain middle rows are squeezed, so the eyelet, shoulders and corners keep their shape
SHORT_TAGS, SHORT_COLUMNS, SHORT_ROWS = ("tag-ivory", "tag-gold"), (160, 200, 400, 440), (340, 1140)
SHORT_SIZE, SHORT_WIDEN = (960, 720), 180
# colour grade toward ui-redesign/mockups/: title board leather and floor
BOARD_LEATHER, FLOOR_TONE = (119, 6, 9), (224, 142, 82)
# the Clash art, already cut out cleanly: name -> output width in pixels
CLASH = {"vs-medallion": 400, "padlock": 360, "vote-button": 760}
MIRRORS = ("mirror-frame", "mirror-locked")
MIRROR_WIDTH = 800
# rows of a 1000px-wide mirror: the knobs, and a plain run of the straight sides to cover them with
KNOBS, PLAIN = (738, 822), 640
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


def mirror(name: str) -> None:
    """Split the knobs off a mirror, so the page can stretch its sides and keep them round."""
    image = trim(Image.open(SOURCE / f"{name}.png").convert("RGBA"))
    image = image.resize((1000, round(image.height * 1000 / image.width)), Image.LANCZOS)
    knobs = image.crop((0, KNOBS[0], 1000, KNOBS[1]))
    plain = image.crop((0, PLAIN, 1000, PLAIN + KNOBS[1] - KNOBS[0]))
    image.paste(plain, (0, KNOBS[0]))
    save(image, name, MIRROR_WIDTH)
    if name == MIRRORS[0]:  # both mirrors have the same knobs
        save(knobs, "mirror-knobs", MIRROR_WIDTH)


def clash() -> None:
    for name, width in CLASH.items():
        save(trim(Image.open(SOURCE / f"{name}.png").convert("RGBA")), name, width)
    for name in MIRRORS:
        mirror(name)


def tags() -> None:
    for name, width in TAGS.items():
        save(trim(Image.open(SOURCE / f"{name}.png").convert("RGBA")), name, width)
    for name in SHORT_TAGS:
        save(short_tag(trim(Image.open(SOURCE / f"{name}.png").convert("RGBA"))), f"{name}-short", TAGS[name])
    wide = trim(Image.open(SOURCE / "tag-wide.png").convert("RGBA"))
    left, top, right, bottom = WIDE_TAB
    tab = wide.crop(WIDE_TAB)
    # plain card from beside the eyelet covers it, so the stretched body carries no second one
    body = wide.copy()
    body.paste(wide.crop((left - (right - left), WIDE_BODY, left, bottom)), (left, WIDE_BODY))
    body = body.crop((0, WIDE_BODY, wide.width, wide.height))
    save(body, "tag-wide-body", WIDE_WIDTH)
    save(tab, "tag-wide-tab", round((right - left) * WIDE_WIDTH / wide.width))


def short_tag(image: Image.Image) -> Image.Image:
    """A 600px tag re-cut as a ``SHORT_SIZE`` one."""
    a, b, c, d = SHORT_COLUMNS
    wide = Image.new("RGBA", (SHORT_SIZE[0], image.height))
    x = 0
    for left, right, extra in ((0, a, 0), (a, b, SHORT_WIDEN), (b, c, 0), (c, d, SHORT_WIDEN), (d, image.width, 0)):
        part = image.crop((left, 0, right, image.height)).resize((right - left + extra, image.height), Image.LANCZOS)
        wide.paste(part, (x, 0))
        x += part.width
    top, bottom = SHORT_ROWS
    foot = image.height - bottom
    short = Image.new("RGBA", SHORT_SIZE)
    short.paste(wide.crop((0, 0, wide.width, top)), (0, 0))
    short.paste(wide.crop((0, top, wide.width, bottom)).resize((wide.width, SHORT_SIZE[1] - top - foot), Image.LANCZOS), (0, top))
    short.paste(wide.crop((0, bottom, wide.width, image.height)), (0, SHORT_SIZE[1] - foot))
    return short


def regrade(image: Image.Image, target: tuple[int, int, int], mask: Image.Image | None = None) -> Image.Image:
    """Scale each channel so the (masked) average becomes ``target``; only masked pixels change."""
    rgb = image.convert("RGB")
    mean = ImageStat.Stat(rgb, mask).mean
    graded = Image.merge("RGB", [band.point(lambda v, gain=want / max(have, 1): round(v * gain)) for band, want, have in zip(rgb.split(), target, mean)])
    if mask:
        graded = Image.composite(graded, rgb, mask)
    if image.mode == "RGBA":
        graded.putalpha(image.getchannel("A"))
    return graded


def leather(image: Image.Image) -> Image.Image:
    """The red leather of a cutout, leaving its brass and stitching alone."""
    red, green, _, alpha = image.convert("RGBA").split()
    redder = ImageChops.subtract(red, green.point(lambda v: min(255, v * 3)))
    mask = redder.point(lambda v: 255 if v > 4 else 0)
    return ImageChops.darker(mask, alpha.point(lambda v: 255 if v > 200 else 0)).filter(ImageFilter.GaussianBlur(1))


def unplate(image: Image.Image, low: int = 9, high: int = 22) -> Image.Image:
    """Cut a piece out of its flat grey plate: grey has no colour, brass, velvet and cream do. Openings clear too."""
    red, green, blue = image.convert("RGB").split()
    chroma = ImageChops.subtract(ImageChops.lighter(ImageChops.lighter(red, green), blue), ImageChops.darker(ImageChops.darker(red, green), blue))
    alpha = chroma.point(lambda v: 0 if v <= low else min(255, round((v - low) * 255 / (high - low))))
    alpha = alpha.filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.6))
    out = image.convert("RGBA")
    out.putalpha(alpha)
    return out


def moments() -> None:
    """The level-up window and the Winner's Cabinet (Higgsfield art, saved on a grey plate)."""
    # the panel sits in the middle of its plate; the faint page behind it shows below, so crop to the panel first
    frame = unplate(Image.open(SOURCE / "levelup-frame.png").crop((322, 196, 2440, 1378)))
    save(trim(frame), "levelup-frame", 1400)
    save(trim(unplate(Image.open(SOURCE / "rank-ribbon.png"))), "rank-ribbon", 900)
    save(trim(unplate(Image.open(SOURCE / "win-trophy.png"))), "win-trophy", 360)
    sheet = unplate(Image.open(SOURCE / "win-slot.png"))
    save(trim(sheet.crop((0, 400, sheet.width, 1530))), "win-frame", 420)  # the shelf between them is left out
    save(trim(sheet.crop((0, 1730, sheet.width, 1960))), "win-plate", 360)
    stage = Image.open(SOURCE / "levelup-stage.png").convert("RGB")
    save(stage, "levelup-stage", 1000)
    cabinet = Image.open(SOURCE / "win-cabinet.png").convert("RGBA")
    save(cabinet, "win-cabinet", 1800)
    # an upright phone shows one niche: the left end of the case (frame, first niche) joined to its right end cap
    one = Image.new("RGBA", (700 + cabinet.width - 2290, cabinet.height))
    one.paste(cabinet.crop((0, 0, 700, cabinet.height)), (0, 0))
    one.paste(cabinet.crop((2290, 0, cabinet.width, cabinet.height)), (700, 0))
    save(one, "win-cabinet-one", 760)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for name, width in CUTOUTS.items():
        cut = trim(clean(Image.open(SOURCE / f"{name}.png")))
        save(regrade(cut, BOARD_LEATHER, leather(cut)) if name == "board" else cut, name, width)
    for name, width in PHONE.items():
        save(trim(clean(Image.open(SOURCE / "phone" / f"{name}.png"))), name, width)
    clash()
    tags()
    moments()
    rail, ring = bands(clean(Image.open(SOURCE / "rail.png")))
    save(rail, "rail", 1600)
    save(ring, "ring", 40)
    room = Image.open(SOURCE / "room-bg.png").convert("RGB")
    floor = room.crop((0, round(room.height * FLOOR_TOP), room.width, room.height))
    save(regrade(floor, FLOOR_TONE), "floor", 1920)


if __name__ == "__main__":
    main()
