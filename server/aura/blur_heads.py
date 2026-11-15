"""Give entries from before battle photos a mirror photo voters may see, heads blurred.

Players who entered before battles showed photos were told their photo stays
private, so their original is never shown. For each such entry this stores a
copy with every head blurred and points ``display_photo_path`` at it. When
Gemini is off or finds no head, the entry is skipped and keeps showing its
wardrobe pieces: a face is never shown by accident.

    python -m aura.blur_heads --dry-run   # list what would change
    python -m aura.blur_heads             # write (production!)
"""

from __future__ import annotations

import argparse
import asyncio
import io
import sys
from collections.abc import Sequence
from typing import Any

import httpx
from PIL import Image, ImageFilter, ImageOps

from .ai.gemini import Gemini, GeminiUnavailable, Part
from .config import get_settings
from .images import STORE_MAX_SIDE, _flatten, _fit, for_ai, storage_path
from .supabase import Supabase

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
MARGIN = 0.25  # extra room around each head, as a share of its size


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


def blur_boxes(image: Image.Image, boxes: Sequence[Box]) -> Image.Image:
    """A copy of ``image`` with each box (plus a margin) blurred beyond recognition."""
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
        radius = max(8, max(area[2] - area[0], area[3] - area[1]) // 5)
        out.paste(out.crop(area).filter(ImageFilter.GaussianBlur(radius)), area[:2])
    return out


def blurred_copy(photo: bytes, boxes: Sequence[Box]) -> bytes:
    image = _flatten(_fit(ImageOps.exif_transpose(Image.open(io.BytesIO(photo))), STORE_MAX_SIDE))
    buffer = io.BytesIO()
    blur_boxes(image, boxes).save(buffer, format="WEBP", quality=82, method=2)
    return buffer.getvalue()


async def run(dry_run: bool) -> int:
    settings = get_settings()
    if not settings.has_service_role or not settings.configured:
        print("SUPABASE_SERVICE_ROLE_KEY (and the Supabase URL) are required.", file=sys.stderr)
        return 2
    if not settings.has_gemini:
        print("GEMINI_API_KEY is required to find heads; nothing changed.", file=sys.stderr)
        return 2
    key = settings.service_role_key
    async with httpx.AsyncClient(timeout=60) as http:
        db = Supabase(settings, http)
        gemini = Gemini(settings.gemini_api_key, settings.gemini_model, http)
        rows = await db.select(
            "submissions", key, "id,user_id,worn_photo_path",
            {"display_photo_path": None}, extra={"worn_photo_path": "not.is.null"},
        )
        print(f"{len(rows)} entries without a displayed photo")
        for row in rows:
            photo = await db.download(row["worn_photo_path"], key)
            try:
                data = await gemini.generate([Part(text=HEADS_PROMPT), Part(image=for_ai(photo))], HEADS_SCHEMA, fast_first=True)
            except GeminiUnavailable as exc:
                print(f"  {row['id']}: skipped, Gemini unavailable ({exc})")
                continue
            boxes = head_boxes(data)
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
    return asyncio.run(run(parser.parse_args(argv).dry_run))


if __name__ == "__main__":
    sys.exit(main())
