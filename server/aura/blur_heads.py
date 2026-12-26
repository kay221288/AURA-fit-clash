"""Blur faces/heads on clash photos so voters judge the outfit, not the person.

Used in two places:
1. Live Clash entries (``POST /api/entries``): calls ``blur_entry_photo`` to
   detect heads with Gemini first and fall back to local OpenCV (YuNet ONNX,
   then Haar cascade) when Gemini is off, busy, or finds none. If still no face
   is found (cropped head or phone covering face), the photo is shown as-is.
2. Backfill CLI for existing entries::

    python -m aura.blur_heads --dry-run             # entries missing display_photo_path
    python -m aura.blur_heads --unblurred --dry-run # also entries where display == worn
    python -m aura.blur_heads --unblurred           # write (production!)
"""

from __future__ import annotations

import argparse
import asyncio
import io
import logging
import math
import sys
import threading
from collections.abc import Sequence
from pathlib import Path
from typing import Any

import httpx
from PIL import Image, ImageDraw, ImageFilter

from .ai.gemini import Gemini, GeminiUnavailable, Part
from .config import get_settings
from .images import STORE_MAX_SIDE, _UPRIGHT, _fit_upright, _flatten, for_ai, storage_path
from .supabase import Supabase

log = logging.getLogger("aura.blur_heads")

Box = tuple[float, float, float, float]  # left, top, right, bottom as fractions

HEADS_SCHEMA = {
    "type": "ARRAY",
    "items": {
        "type": "OBJECT",
        "properties": {"box_2d": {"type": "ARRAY", "items": {"type": "INTEGER"}}},
        "required": ["box_2d"],
    },
}
HEADS_PROMPT = """Find every human head in this photo, including heads seen in a mirror
and partly hidden ones. box_2d is [ymin, xmin, ymax, xmax] of the whole head with hair,
scaled 0 to 1000. Return an empty list if no head is visible."""
HEADS_TIMEOUT_S = 12.0
MARGIN = 0.25  # extra room around each head, as a share of its size

YUNET_MODEL = Path(__file__).resolve().parent / "ai" / "face_detection_yunet_2023mar.onnx"
YUNET_SCORE_THRESHOLD = 0.50
YUNET_NMS_THRESHOLD = 0.30
_YUNET_LOCK = threading.Lock()
_THREAD_LOCAL = threading.local()


def head_boxes(data: Any) -> list[Box]:
    """Well-formed head boxes, clamped into the photo. Tiny heads are kept: they still get blurred."""
    boxes: list[Box] = []
    for row in data if isinstance(data, list) else []:
        raw = row.get("box_2d") if isinstance(row, dict) else None
        if not isinstance(raw, list) or len(raw) != 4 or not all(isinstance(v, (int, float)) for v in raw):
            continue
        top, left, bottom, right = (min(1.0, max(0.0, float(v) / 1000)) for v in raw)
        left, right = sorted((left, right))
        top, bottom = sorted((top, bottom))
        if right > left and bottom > top:
            boxes.append((left, top, right, bottom))
    return boxes


def _expand_face_box(x: float, y: float, w: float, h: float, img_w: int, img_h: int) -> Box | None:
    """Turn a tight face box (brows to chin) into a normalized head box (forehead/hair to chin)."""
    if w <= 0 or h <= 0 or img_w <= 0 or img_h <= 0:
        return None
    left = max(0.0, (x - w * 0.08) / img_w)
    top = max(0.0, (y - h * 0.28) / img_h)
    right = min(1.0, (x + w * 1.08) / img_w)
    bottom = min(1.0, (y + h * 1.06) / img_h)
    return (left, top, right, bottom) if right > left and bottom > top else None


def _yunet_detector() -> Any:
    detector = getattr(_THREAD_LOCAL, "yunet", None)
    if detector is not None:
        return detector
    import cv2

    if not YUNET_MODEL.is_file() or not hasattr(cv2, "FaceDetectorYN_create"):
        return None
    with _YUNET_LOCK:
        detector = cv2.FaceDetectorYN_create(
            str(YUNET_MODEL),
            "",
            (320, 320),
            score_threshold=YUNET_SCORE_THRESHOLD,
            nms_threshold=YUNET_NMS_THRESHOLD,
            top_k=50,
        )
    _THREAD_LOCAL.yunet = detector
    return detector


def _haar_cascade() -> Any:
    cascade = getattr(_THREAD_LOCAL, "haar", None)
    if cascade is not None:
        return cascade
    import cv2

    cascade = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_alt2.xml")
    _THREAD_LOCAL.haar = cascade
    return cascade


def _exif_upright(image: Image.Image) -> Image.Image:
    try:
        method = _UPRIGHT.get(image.getexif().get(0x0112))
    except Exception:  # unreadable EXIF: keep the photo as it is
        method = None
    return image.transpose(method) if method else image


def detect_heads_opencv_rgb(rgb: Any) -> list[Box]:
    """Local OpenCV face detector (YuNet ONNX, with Haar cascade fallback) on an RGB array. Never raises."""
    try:
        import cv2
    except ImportError:
        return []

    try:
        if getattr(rgb, "ndim", 0) != 3 or rgb.shape[0] < 32 or rgb.shape[1] < 32:
            return []
        height, width = int(rgb.shape[0]), int(rgb.shape[1])
        channels = int(rgb.shape[2])
        if channels == 3:
            bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
        elif channels == 4:
            bgr = cv2.cvtColor(rgb, cv2.COLOR_RGBA2BGR)
        else:
            return []
    except Exception:  # noqa: BLE001 - unexpected array shape/dtype must not crash upload
        return []

    try:
        detector = _yunet_detector()
        if detector is not None:
            detector.setInputSize((width, height))
            _, faces = detector.detect(bgr)
            boxes: list[Box] = []
            for row in faces if faces is not None else ():
                box = _expand_face_box(float(row[0]), float(row[1]), float(row[2]), float(row[3]), width, height)
                if box is not None:
                    boxes.append(box)
            return boxes
    except Exception:  # noqa: BLE001 - fall through to Haar
        log.warning("YuNet face detection failed; falling back to Haar cascade", exc_info=True)

    try:
        cascade = _haar_cascade()
        gray = cv2.equalizeHist(cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY))
        min_side = max(24, int(min(width, height) * 0.04))
        detected = cascade.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=6, minSize=(min_side, min_side))
        boxes = []
        for x, y, w, h in detected:
            box = _expand_face_box(float(x), float(y), float(w), float(h), width, height)
            if box is not None:
                boxes.append(box)
        return boxes
    except Exception:  # noqa: BLE001 - never block an upload
        log.warning("OpenCV Haar face detection failed", exc_info=True)
        return []


def detect_heads_opencv(photo: bytes) -> list[Box]:
    """Local OpenCV face detector (YuNet ONNX, with Haar cascade fallback). Never raises."""
    try:
        import numpy as np
    except ImportError:
        return []

    try:
        with Image.open(io.BytesIO(photo)) as raw:
            if raw.format == "JPEG" and max(raw.size) > STORE_MAX_SIDE:
                scale = STORE_MAX_SIDE / max(raw.size)
                raw.draft(None, (math.ceil(raw.width * scale), math.ceil(raw.height * scale)))
            image = _flatten(_exif_upright(raw))
            rgb = np.asarray(image)
    except Exception:  # noqa: BLE001 - corrupt image must not crash upload
        return []

    return detect_heads_opencv_rgb(rgb)


async def detect_heads_gemini(
    gemini: Gemini | None,
    photo: bytes,
    *,
    ai_photo: bytes | None = None,
) -> list[Box] | None:
    """Ask Gemini for head boxes. Returns ``None`` when Gemini is off, busy, or times out."""
    if gemini is None or not gemini.enabled:
        return None
    try:
        image_bytes = ai_photo if ai_photo is not None else await asyncio.to_thread(for_ai, photo)
        data = await asyncio.wait_for(
            gemini.generate(
                [Part(text=HEADS_PROMPT), Part(image=image_bytes)],
                HEADS_SCHEMA,
                fast_first=True,
            ),
            HEADS_TIMEOUT_S,
        )
    except (GeminiUnavailable, asyncio.TimeoutError) as exc:
        log.info("Gemini head detection skipped: %s", exc)
        return None
    except Exception:  # noqa: BLE001 - never block an upload
        log.warning("Gemini head detection failed unexpectedly", exc_info=True)
        return None
    return head_boxes(data)


async def detect_heads(
    gemini: Gemini | None,
    photo: bytes,
    *,
    ai_photo: bytes | None = None,
) -> list[Box]:
    """Detect heads with Gemini when available, falling back to local OpenCV."""
    boxes = await (
        detect_heads_gemini(gemini, photo)
        if ai_photo is None
        else detect_heads_gemini(gemini, photo, ai_photo=ai_photo)
    )
    if boxes:
        return boxes
    return await asyncio.to_thread(detect_heads_opencv, photo)


def blur_boxes(image: Image.Image, boxes: Sequence[Box]) -> Image.Image:
    """A copy of ``image`` with each head box softly blurred beyond recognition."""
    out = image.copy()
    width, height = out.size
    for left, top, right, bottom in boxes:
        pad_x, pad_y = (right - left) * MARGIN * width, (bottom - top) * MARGIN * height
        area = (
            max(0, int(left * width - pad_x)),
            max(0, int(top * height - pad_y)),
            min(width, int(right * width + pad_x) + 1),
            min(height, int(bottom * height + pad_y) + 1),
        )
        bw, bh = area[2] - area[0], area[3] - area[1]
        if bw <= 0 or bh <= 0:
            continue
        radius = max(12, max(bw, bh) // 4)
        blurred = out.crop(area).filter(ImageFilter.GaussianBlur(radius))
        mask = Image.new("L", (bw, bh), 0)
        feather = max(3, min(bw, bh) // 10)
        inset = min(feather, max(0, min(bw, bh) // 4 - 1))
        ImageDraw.Draw(mask).ellipse((inset, inset, max(inset + 1, bw - 1 - inset), max(inset + 1, bh - 1 - inset)), fill=255)
        mask = mask.filter(ImageFilter.GaussianBlur(feather))
        out.paste(blurred, area[:2], mask)
    return out


def blurred_copy(photo: bytes, boxes: Sequence[Box], *, quality: int = 82) -> bytes:
    with Image.open(io.BytesIO(photo)) as raw:
        image = _flatten(_fit_upright(raw, STORE_MAX_SIDE))
        buffer = io.BytesIO()
        blur_boxes(image, boxes).save(buffer, format="WEBP", quality=quality, method=2)
    return buffer.getvalue()


async def blur_entry_photo(
    gemini: Gemini | None,
    photo: bytes,
    *,
    ai_photo: bytes | None = None,
) -> tuple[bytes, int]:
    """Return ``(blurred_webp_bytes, head_count)``, or ``(photo, 0)`` if no head is found."""
    boxes = await (
        detect_heads(gemini, photo)
        if ai_photo is None
        else detect_heads(gemini, photo, ai_photo=ai_photo)
    )
    if not boxes:
        return photo, 0
    return await asyncio.to_thread(blurred_copy, photo, boxes), len(boxes)


async def run(dry_run: bool, *, include_same: bool = False) -> int:
    settings = get_settings()
    if not settings.has_service_role or not settings.configured:
        print("SUPABASE_SERVICE_ROLE_KEY (and the Supabase URL) are required.", file=sys.stderr)
        return 2
    key = settings.service_role_key
    async with httpx.AsyncClient(timeout=60) as http:
        db = Supabase(settings, http)
        gemini = Gemini(settings.gemini_api_key, settings.gemini_model, http) if settings.has_gemini else None
        if include_same:
            all_rows = await db.select(
                "submissions", key, "id,user_id,worn_photo_path,display_photo_path",
                extra={"worn_photo_path": "not.is.null"},
            )
            rows = [
                row for row in all_rows
                if not row.get("display_photo_path") or row.get("display_photo_path") == row.get("worn_photo_path")
            ]
        else:
            rows = await db.select(
                "submissions", key, "id,user_id,worn_photo_path",
                {"display_photo_path": None}, extra={"worn_photo_path": "not.is.null"},
            )
        print(f"{len(rows)} entries to check")
        for row in rows:
            photo = await db.download(row["worn_photo_path"], key)
            boxes = await detect_heads(gemini, photo)
            if not boxes:
                print(f"  {row['id']}: skipped, no head found")
                continue
            path = storage_path(row["user_id"], "worn", "webp")
            print(f"  {row['id']}: {len(boxes)} head(s) blurred -> {path}{' (dry run)' if dry_run else ''}")
            if dry_run:
                continue
            await db.upload(path, blurred_copy(photo, boxes), "image/webp", key)
            await db.update("submissions", key, {"display_photo_path": path}, {"id": row["id"]})
    return 0


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m aura.blur_heads", description=__doc__.splitlines()[0])
    parser.add_argument("--dry-run", action="store_true", help="find heads but write nothing")
    parser.add_argument(
        "--unblurred",
        action="store_true",
        help="also check entries whose display_photo_path still equals worn_photo_path",
    )
    args = parser.parse_args(argv)
    return asyncio.run(run(args.dry_run, include_same=args.unblurred))


if __name__ == "__main__":
    sys.exit(main())
