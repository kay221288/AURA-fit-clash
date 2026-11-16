"""Validate and normalise uploaded photos.

The browser's ``Content-Type`` is only a claim, so every upload is opened with
Pillow to check it really is a JPEG, PNG or WebP. Photos are then:

* rotated upright using their EXIF orientation,
* stripped of EXIF metadata (phone photos carry GPS location), and
* shrunk to a sensible size, which keeps storage small and AI calls cheap.
"""

from __future__ import annotations

import io
import uuid
from dataclasses import dataclass

from PIL import Image

ALLOWED_FORMATS = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp"}
EXTENSIONS = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}
MAX_PIXELS = 40_000_000  # refuse decompression bombs before decoding
STORE_MAX_SIDE = 1600  # what we keep in Storage
AI_MAX_SIDE = 768  # what we send to Gemini
UPLOAD_FOLDERS = {"wardrobe", "avatar", "worn"}


class ImageError(ValueError):
    """The upload is not a usable photo. The message is shown to the player."""


@dataclass(frozen=True)
class PreparedImage:
    data: bytes
    content_type: str
    width: int
    height: int

    @property
    def extension(self) -> str:
        return EXTENSIONS[self.content_type]


def open_image(data: bytes, max_bytes: int) -> Image.Image:
    if not data:
        raise ImageError("Choose an image file.")
    if len(data) > max_bytes:
        raise ImageError(f"Images must be smaller than {max_bytes // (1024 * 1024)} MB.")
    try:
        probe = Image.open(io.BytesIO(data))
        if probe.format not in ALLOWED_FORMATS:
            raise ImageError("Use a JPEG, PNG or WebP photo.")
        if probe.width * probe.height > MAX_PIXELS:
            raise ImageError("That photo is too large. Try a smaller one.")
        probe.verify()  # catches truncated or corrupt files
        image = Image.open(io.BytesIO(data))
        image.load()
    except ImageError:
        raise
    except Exception as exc:  # Pillow raises many types on damaged files (ValueError, struct.error, ...)
        raise ImageError("That file is not a photo we can read.") from exc
    return image


_UPRIGHT = {
    2: Image.Transpose.FLIP_LEFT_RIGHT,
    3: Image.Transpose.ROTATE_180,
    4: Image.Transpose.FLIP_TOP_BOTTOM,
    5: Image.Transpose.TRANSPOSE,
    6: Image.Transpose.ROTATE_270,
    7: Image.Transpose.TRANSVERSE,
    8: Image.Transpose.ROTATE_90,
}


def upright(image: Image.Image) -> Image.Image:
    """Rotate a photo by its EXIF orientation.

    ``ImageOps.exif_transpose`` also rewrites the EXIF block, which raises on a
    damaged tag. EXIF is dropped when we re-encode, so only the rotation is needed.
    """
    try:
        method = _UPRIGHT.get(image.getexif().get(0x0112))
    except Exception:  # unreadable EXIF: keep the photo as it is
        return image
    return image.transpose(method) if method else image


def _flatten(image: Image.Image) -> Image.Image:
    """Put transparent images on white so JPEG encoding keeps them visible."""
    if image.mode in ("RGBA", "LA") or (image.mode == "P" and "transparency" in image.info):
        rgba = image.convert("RGBA")
        canvas = Image.new("RGB", rgba.size, (255, 255, 255))
        canvas.paste(rgba, mask=rgba.split()[-1])
        return canvas
    return image.convert("RGB")


def _fit(image: Image.Image, max_side: int) -> Image.Image:
    if max(image.size) <= max_side:
        return image
    copy = image.copy()
    copy.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
    return copy


def prepare_upload(data: bytes, max_bytes: int) -> PreparedImage:
    """Check an upload and return a clean copy to store.

    Everything is stored as WebP: transparent cut-outs keep their alpha (about a
    tenth of a PNG's size), and photos are roughly a third smaller than JPEG at the
    same quality. AVIF would be smaller still but takes seconds per photo on a
    small server's CPU.
    """
    image = open_image(data, max_bytes)
    source_format = image.format
    image = upright(image)
    keep_alpha = source_format in ("PNG", "WEBP") and image.mode in ("RGBA", "LA", "P")
    image = _fit(image, STORE_MAX_SIDE)
    buffer = io.BytesIO()
    if keep_alpha:
        image.convert("RGBA").save(buffer, format="WEBP", quality=85, method=2)
        content_type = "image/webp"
    else:
        _flatten(image).save(buffer, format="WEBP", quality=82, method=2)
        content_type = "image/webp"
    return PreparedImage(buffer.getvalue(), content_type, image.width, image.height)


def for_ai(data: bytes, max_side: int = AI_MAX_SIDE) -> bytes:
    """A small JPEG copy for vision models."""
    image = upright(Image.open(io.BytesIO(data)))
    image = _flatten(_fit(image, max_side))
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG", quality=85)
    return buffer.getvalue()


def storage_path(user_id: str, folder: str, extension: str) -> str:
    """``<user id>/<folder>/<random>.<ext>``, which matches the bucket policies."""
    if folder not in UPLOAD_FOLDERS:
        raise ValueError(f"Unknown upload folder: {folder}")
    uuid.UUID(str(user_id))  # raises for anything that is not a user id
    return f"{user_id}/{folder}/{uuid.uuid4()}.{extension}"
