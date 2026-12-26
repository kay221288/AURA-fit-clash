import io

import pytest
from PIL import Image, ImageDraw

from aura import blur_heads, practice
from aura.ai.gemini import GeminiUnavailable
from aura.blur_heads import blur_boxes, head_boxes


def _striped_bytes() -> bytes:
    image = Image.new("RGB", (200, 200), "white")
    draw = ImageDraw.Draw(image)
    for x in range(0, 200, 4):
        draw.line([(x, 0), (x, 199)], fill="black")
    buf = io.BytesIO()
    image.save(buf, format="JPEG")
    return buf.getvalue()


def test_head_boxes_converts_clamps_and_drops_junk():
    data = [{"box_2d": [100, 200, 300, 400]}, {"box_2d": [500, 1200, -5, 900]}, {"box_2d": [1, 2]}, "junk", {"box_2d": [5, 5, 5, 9]}]
    assert head_boxes(data) == [(0.2, 0.1, 0.4, 0.3), (0.9, 0.0, 1.0, 0.5)]
    assert head_boxes({"not": "a list"}) == []


def test_blur_changes_only_the_head_area():
    image = Image.new("RGB", (200, 200), "white")
    draw = ImageDraw.Draw(image)
    for x in range(0, 200, 4):  # fine stripes: blurring them is easy to see
        draw.line([(x, 0), (x, 199)], fill="black")
    out = blur_boxes(image, [(0.0, 0.0, 0.25, 0.25)])
    assert out.size == image.size
    assert out.getpixel((20, 20)) != image.getpixel((20, 20)) or out.getpixel((22, 20)) != image.getpixel((22, 20))
    assert out.crop((120, 120, 200, 200)).tobytes() == image.crop((120, 120, 200, 200)).tobytes()


def test_detect_heads_opencv_returns_empty_for_non_face_image():
    assert blur_heads.detect_heads_opencv(_striped_bytes()) == []
    assert blur_heads.detect_heads_opencv(b"not-an-image") == []


@pytest.mark.asyncio
async def test_detect_heads_uses_gemini_first_and_falls_back_to_opencv(monkeypatch):
    class FakeGemini:
        enabled = True

        def __init__(self, reply=None, fail=False):
            self.reply = reply
            self.fail = fail

        async def generate(self, parts, schema, fast_first=True):
            if self.fail:
                raise GeminiUnavailable("quota")
            return self.reply

    photo = _striped_bytes()
    monkeypatch.setattr(blur_heads, "detect_heads_opencv", lambda data: [(0.4, 0.1, 0.6, 0.3)])

    # Gemini finds a head -> uses Gemini's box without replacing it with OpenCV's
    boxes = await blur_heads.detect_heads(FakeGemini([{"box_2d": [100, 200, 300, 400]}]), photo)
    assert boxes == [(0.2, 0.1, 0.4, 0.3)]

    # Gemini unavailable -> falls back to OpenCV
    boxes = await blur_heads.detect_heads(FakeGemini(fail=True), photo)
    assert boxes == [(0.4, 0.1, 0.6, 0.3)]

    # Gemini off -> falls back to OpenCV
    boxes = await blur_heads.detect_heads(None, photo)
    assert boxes == [(0.4, 0.1, 0.6, 0.3)]

    # Gemini returns empty -> falls back to OpenCV
    boxes = await blur_heads.detect_heads(FakeGemini([]), photo)
    assert boxes == [(0.4, 0.1, 0.6, 0.3)]


@pytest.mark.asyncio
async def test_blur_entry_photo_handles_found_and_missing_heads(monkeypatch):
    photo = _striped_bytes()

    async def no_heads(gemini, data):
        return []

    monkeypatch.setattr(blur_heads, "detect_heads", no_heads)
    out, count = await blur_heads.blur_entry_photo(None, photo)
    assert count == 0 and out == photo

    async def one_head(gemini, data):
        return [(0.0, 0.0, 0.3, 0.3)]

    monkeypatch.setattr(blur_heads, "detect_heads", one_head)
    out, count = await blur_heads.blur_entry_photo(None, photo)
    assert count == 1 and out != photo
    with Image.open(io.BytesIO(out)) as img:
        assert img.format == "WEBP"


def test_practice_blur_directory_blurs_only_detected_looks(tmp_path, monkeypatch):
    img = Image.new("RGB", (200, 200), "white")
    draw = ImageDraw.Draw(img)
    for x in range(0, 200, 4):
        draw.line([(x, 0), (x, 199)], fill="black")
    with_face = tmp_path / "a-001.webp"
    no_face = tmp_path / "a-002.webp"
    img.save(with_face, "WEBP")
    Image.new("RGB", (200, 200), "gray").save(no_face, "WEBP")
    raw_with = with_face.read_bytes()
    raw_without = no_face.read_bytes()

    monkeypatch.setattr(
        blur_heads,
        "detect_heads_opencv",
        lambda data: [(0.1, 0.1, 0.4, 0.4)] if data == raw_with else [],
    )
    blurred, total = practice.blur_directory(tmp_path)
    assert (blurred, total) == (1, 2)
    assert with_face.read_bytes() != raw_with
    assert no_face.read_bytes() == raw_without


def test_detect_heads_opencv_rgb_guards_and_thread_safety():
    import numpy as np
    from concurrent.futures import ThreadPoolExecutor

    assert blur_heads.detect_heads_opencv_rgb(None) == []
    assert blur_heads.detect_heads_opencv_rgb(np.zeros((100, 100), dtype=np.uint8)) == []
    assert blur_heads.detect_heads_opencv_rgb(np.zeros((31, 64, 3), dtype=np.uint8)) == []
    assert blur_heads.detect_heads_opencv_rgb(np.zeros((64, 31, 3), dtype=np.uint8)) == []
    assert blur_heads.detect_heads_opencv_rgb(np.zeros((64, 64, 2), dtype=np.uint8)) == []

    rgb = np.full((64, 64, 3), 255, dtype=np.uint8)
    rgba = np.full((64, 64, 4), 255, dtype=np.uint8)
    assert blur_heads.detect_heads_opencv_rgb(rgba) == []

    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(lambda _: blur_heads.detect_heads_opencv_rgb(rgb), range(8)))
    assert results == [[] for _ in range(8)]


def test_detect_heads_opencv_handles_exif_and_large_jpeg():
    image = Image.new("RGB", (2000, 1800), "white")
    exif = Image.Exif()
    exif[0x0112] = 6
    buf = io.BytesIO()
    image.save(buf, format="JPEG", exif=exif.tobytes())
    assert blur_heads.detect_heads_opencv(buf.getvalue()) == []


@pytest.mark.asyncio
async def test_blur_entry_photo_reuses_precomputed_ai_photo(monkeypatch):
    seen_images: list[bytes] = []

    class FakeGemini:
        enabled = True

        async def generate(self, parts, schema, fast_first=True):
            seen_images.append(parts[1].image)
            return [{"box_2d": [100, 200, 300, 400]}]

    def fail_for_ai(_data):
        raise AssertionError("for_ai should not run when ai_photo is provided")

    monkeypatch.setattr(blur_heads, "for_ai", fail_for_ai)
    photo = _striped_bytes()
    out, count = await blur_heads.blur_entry_photo(FakeGemini(), photo, ai_photo=b"precomputed-ai")
    assert count == 1 and out != photo
    assert seen_images == [b"precomputed-ai"]
