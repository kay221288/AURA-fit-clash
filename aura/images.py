"""Turn a clothing photo into a cropped cut-out with no background."""

import io
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
_session = None


def _model():
    global _session
    if _session is None:
        from rembg import new_session

        _session = new_session("u2net")
    return _session


def cut_out(photo: bytes) -> bytes:
    """Remove the background and crop to the garment."""
    source = Image.open(io.BytesIO(photo)).convert("RGBA")
    source.thumbnail((1024, 1024))
    prepared = io.BytesIO()
    source.save(prepared, format="PNG")

    from rembg import remove

    removed = remove(prepared.getvalue(), session=_model())
    cut = Image.open(io.BytesIO(removed)).convert("RGBA")
    pixels = np.array(cut)
    pixels[..., 3] = np.where(pixels[..., 3] < 24, 0, pixels[..., 3])
    cut = Image.fromarray(pixels, mode="RGBA")
    box = cut.getbbox()
    if box is None:
        raise ValueError("Couldn't find a garment in that photo. Try a clearer picture.")
    cropped = cut.crop(box)
    pad = 16
    canvas = Image.new(
        "RGBA",
        (cropped.width + pad * 2, cropped.height + pad * 2),
        (0, 0, 0, 0),
    )
    canvas.paste(cropped, (pad, pad), cropped)
    canvas.thumbnail((800, 800))
    output = io.BytesIO()
    canvas.save(output, format="PNG")
    return output.getvalue()


def save_cutout(item_id: int, png: bytes) -> str:
    return save_png("images", png, f"{item_id}.png")


def as_png(photo: bytes) -> bytes:
    image = Image.open(io.BytesIO(photo)).convert("RGBA")
    image.thumbnail((1200, 1200))
    output = io.BytesIO()
    image.save(output, format="PNG")
    return output.getvalue()


def save_png(folder: str, png: bytes, filename: str | None = None) -> str:
    import uuid

    directory = ROOT / "data" / folder
    directory.mkdir(parents=True, exist_ok=True)
    relative = Path("data") / folder / (filename or f"{uuid.uuid4().hex}.png")
    (ROOT / relative).write_bytes(png)
    return relative.as_posix()


def image_file(image_path: str) -> Path | None:
    if not image_path:
        return None
    path = ROOT / image_path
    if path.is_file():
        return path
    return None


def delete_cutout(image_path: str) -> None:
    path = image_file(image_path)
    if path is not None:
        path.unlink()
