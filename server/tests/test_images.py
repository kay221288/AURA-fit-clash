"""Upload validation and normalisation."""

from __future__ import annotations

import io
import struct
import uuid
import zlib

import pytest
from PIL import Image

from aura.images import STORE_MAX_SIDE, ImageError, for_ai, prepare_upload, storage_path

LIMIT = 8 * 1024 * 1024


def reopen(data: bytes) -> Image.Image:
    return Image.open(io.BytesIO(data))


def test_jpeg_is_stored_as_webp(jpeg):
    prepared = prepare_upload(jpeg, LIMIT)
    assert prepared.content_type == "image/webp" and prepared.extension == "webp"
    assert (prepared.width, prepared.height) == (64, 48)
    assert reopen(prepared.data).format == "WEBP"


def test_alpha_png_becomes_transparent_webp(make_png_alpha):
    prepared = prepare_upload(make_png_alpha(), LIMIT)
    assert prepared.content_type == "image/webp" and prepared.extension == "webp"
    assert reopen(prepared.data).convert("RGBA").getpixel((0, 0))[3] == 0


def test_alpha_webp_keeps_transparency():
    buffer = io.BytesIO()
    Image.new("RGBA", (20, 20), (1, 2, 3, 0)).save(buffer, format="WEBP")
    prepared = prepare_upload(buffer.getvalue(), LIMIT)
    assert prepared.content_type == "image/webp"
    assert reopen(prepared.data).convert("RGBA").getpixel((0, 0))[3] == 0


def test_opaque_png_becomes_opaque_webp():
    buffer = io.BytesIO()
    Image.new("RGB", (20, 20), (1, 2, 3)).save(buffer, format="PNG")
    prepared = prepare_upload(buffer.getvalue(), LIMIT)
    assert prepared.content_type == "image/webp" and reopen(prepared.data).mode == "RGB"


def test_opaque_webp_stays_webp():
    buffer = io.BytesIO()
    Image.new("RGB", (20, 20), (1, 2, 3)).save(buffer, format="WEBP")
    assert prepare_upload(buffer.getvalue(), LIMIT).content_type == "image/webp"


def test_exif_orientation_applied_and_exif_stripped(make_exif_jpeg):
    source = make_exif_jpeg(6)
    assert reopen(source).getexif().get(0x010F) == "SecretCamera"
    prepared = prepare_upload(source, LIMIT)
    assert (prepared.width, prepared.height) == (30, 60)  # rotated upright
    assert len(reopen(prepared.data).getexif()) == 0


def test_large_images_are_shrunk_to_store_max_side(make_jpeg):
    prepared = prepare_upload(make_jpeg(size=(3200, 1600)), LIMIT)
    assert (prepared.width, prepared.height) == (STORE_MAX_SIDE, STORE_MAX_SIDE // 2)
    assert reopen(prepared.data).size == (prepared.width, prepared.height)


def test_small_images_are_not_enlarged(jpeg):
    assert prepare_upload(jpeg, LIMIT).width == 64


def test_size_limit(jpeg):
    with pytest.raises(ImageError, match="smaller than"):
        prepare_upload(jpeg, 100)


def test_png_over_whole_decode_cap_is_refused():
    buffer = io.BytesIO()
    Image.new("1", (4000, 3001)).save(buffer, "PNG")  # 12.004 MP, a few KB on disk
    with pytest.raises(ImageError, match="too large"):
        prepare_upload(buffer.getvalue(), 10 * 1024 * 1024)


def test_webp_over_its_cap_is_refused():
    buffer = io.BytesIO()
    Image.new("RGB", (3266, 2450)).save(buffer, "WEBP")  # 8.0017 MP
    with pytest.raises(ImageError, match="too large"):
        prepare_upload(buffer.getvalue(), 10 * 1024 * 1024)


def test_empty_upload():
    with pytest.raises(ImageError, match="Choose an image"):
        prepare_upload(b"", LIMIT)


def test_unreadable_file(garbage):
    with pytest.raises(ImageError, match="not a photo"):
        prepare_upload(garbage, LIMIT)


def test_truncated_file_is_refused(jpeg):
    with pytest.raises(ImageError, match="not a photo"):
        prepare_upload(jpeg[: len(jpeg) // 2], LIMIT)


def test_truncated_png_and_webp_are_refused():
    for fmt in ("PNG", "WEBP"):
        buf = io.BytesIO()
        Image.new("RGB", (64, 64), (10, 20, 30)).save(buf, format=fmt)
        raw = buf.getvalue()
        with pytest.raises(ImageError, match="not a photo"):
            prepare_upload(raw[: len(raw) // 2], LIMIT)


def test_damaged_png_header_is_refused():
    """Pillow raises a plain ValueError here, which used to escape as a 500."""
    ihdr = b"IHDR" + b"\x00" * 5  # too short to hold a size
    chunk = struct.pack(">I", len(ihdr) - 4) + ihdr + struct.pack(">I", zlib.crc32(ihdr))
    with pytest.raises(ImageError, match="not a photo"):
        prepare_upload(b"\x89PNG\r\n\x1a\n" + chunk, LIMIT)


def test_damaged_exif_still_rotates():
    """A resolution tag holding text breaks ImageOps.exif_transpose; the photo itself is fine."""
    resolution = struct.pack(">HHI", 0x011A, 2, 2) + b"a\x00\x00\x00"
    orientation = struct.pack(">HHIHH", 0x0112, 3, 1, 6, 0)
    exif = b"Exif\x00\x00MM\x00\x2a\x00\x00\x00\x08" + struct.pack(">H", 2) + resolution + orientation + b"\x00" * 4
    buffer = io.BytesIO()
    Image.new("RGB", (60, 30), (0, 0, 255)).save(buffer, format="JPEG", exif=exif)
    assert reopen(prepare_upload(buffer.getvalue(), LIMIT).data).size == (30, 60)
    assert reopen(for_ai(buffer.getvalue())).size == (30, 60)


def test_gif_is_the_wrong_format():
    buffer = io.BytesIO()
    Image.new("P", (10, 10)).save(buffer, format="GIF")
    with pytest.raises(ImageError, match="JPEG, PNG, WebP or HEIC"):
        prepare_upload(buffer.getvalue(), LIMIT)


# -- storage_path --------------------------------------------------------------


def test_storage_path_layout():
    user = str(uuid.uuid4())
    path = storage_path(user, "wardrobe", "jpg")
    head, folder, name = path.split("/")
    assert (head, folder) == (user, "wardrobe") and name.endswith(".jpg")
    uuid.UUID(name[:-4])


def test_storage_path_is_random():
    user = str(uuid.uuid4())
    assert storage_path(user, "worn", "png") != storage_path(user, "worn", "png")


def test_storage_path_rejects_bad_folder_and_user():
    with pytest.raises(ValueError):
        storage_path(str(uuid.uuid4()), "../etc", "jpg")
    with pytest.raises(ValueError):
        storage_path("not-a-uuid", "wardrobe", "jpg")
    with pytest.raises(ValueError):
        storage_path("../other", "wardrobe", "jpg")


# -- for_ai --------------------------------------------------------------------


def test_for_ai_shrinks_to_jpeg(make_jpeg):
    out = reopen(for_ai(make_jpeg(size=(1600, 800))))
    assert out.format == "JPEG" and out.size == (768, 384)


def test_for_ai_flattens_alpha_onto_white(make_png_alpha):
    out = reopen(for_ai(make_png_alpha())).convert("RGB")
    assert all(channel > 240 for channel in out.getpixel((5, 5)))


def test_for_ai_honours_exif(make_exif_jpeg):
    assert reopen(for_ai(make_exif_jpeg(6))).size == (30, 60)
