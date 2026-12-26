"""Practice duels: curated event looks a new player can judge before real duels exist.

Layout, under ``Settings.practice_dir``::

    manifest.json      {"looks": [{"id": "campus-001", "file": "campus-001.webp", "title": "...", "event": "Campus"}]}
    images/<file>      900x1200 webp, served at ``/practice/<file>`` (or ``AURA_PRACTICE_BASE_URL/<file>``)

Build it from either:
- a folder of style subfolders (e.g. ``Outfit/Campus/*.jpg``), or
- a flat folder of ``<id>__<Title words>__<Event>.png|jpg|webp`` files:

    python -m aura.practice build SRC_DIR [--out practice] [--images-dir practice/upload_cache]

Upload built WebPs to a public Supabase Storage bucket:

    python -m aura.practice upload practice/upload_cache --bucket aura-practice
"""

from __future__ import annotations

import argparse
import asyncio
import io
import json
import os
import random
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from itertools import zip_longest
from pathlib import Path
from typing import Any, Sequence

import httpx
import numpy as np
from PIL import Image

from . import blur_heads, matchmaking
from .images import _UPRIGHT

ID_RE = re.compile(r"^[a-z]+-[0-9]{2,4}$")
SOURCE_SUFFIXES = {".png", ".jpg", ".jpeg", ".webp"}
SIZE = (900, 1200)  # 3:4
START_QUALITY = 82
MAX_BYTES = 220 * 1024
MIN_QUALITY = 30

# Folder name (lowercased) -> (id prefix, canonical category label, creative inclusive themes).
# Every theme is gender-neutral, color-agnostic, and 2-4 words so it fits any two looks in that folder.
CATEGORY_SPEC: dict[str, tuple[str, str, tuple[str, ...]]] = {
    "campus": (
        "campus",
        "Campus",
        (
            "Quad Walk",
            "Morning Lecture",
            "Library Chic",
            "Between Classes",
            "Study Hall",
            "Campus Coffee Run",
            "Creative Major",
            "Late-Night Cram",
            "Club Fair",
            "Dean's List",
        ),
    ),
    "daily casual": (
        "casual",
        "Daily Casual",
        (
            "Off-Duty Ease",
            "Coffee Run",
            "Weekend Errands",
            "Sunday Stroll",
            "Effortless Everyday",
            "Neighborhood Favorite",
            "Market Morning",
            "Low-Key Cool",
            "Main Character Errands",
            "City Errands",
        ),
    ),
    "date": (
        "date",
        "Date",
        (
            "First Impression",
            "Candlelight Table",
            "Golden Hour Date",
            "Rooftop Drinks",
            "Gallery Walk",
            "Dinner for Two",
            "Late-Night Espresso",
            "Second Date Energy",
            "Jazz Bar",
            "Sunset Stroll",
            "Sweet Escape",
            "Starlight Evening",
        ),
    ),
    "formal gala": (
        "gala",
        "Formal Gala",
        (
            "Black-Tie Drama",
            "Red Carpet Arrival",
            "Opening Night",
            "Grand Ballroom",
            "Velvet Rope",
            "Champagne Toast",
            "After-Party Entrance",
            "Museum Gala",
        ),
    ),
    "homewear": (
        "homewear",
        "Homewear",
        (
            "Sunday Morning",
            "Cozy In",
            "Slow Day at Home",
            "Soft & Unbothered",
            "Rainy Day Indoors",
            "Coffee on the Couch",
            "Movie Night In",
            "Lazy Afternoon",
            "Lounge Luxe",
            "Weekend Reset",
        ),
    ),
    "office": (
        "office",
        "Office",
        (
            "Corner Office",
            "Monday Power Move",
            "Client Pitch",
            "Desk to Dinner",
            "Creative Director",
            "9-to-5 Polish",
            "Boardroom Ready",
            "Studio Workday",
        ),
    ),
    "party": (
        "party",
        "Party",
        (
            "After-Hours Glow",
            "Midnight Entry",
            "Guest List Only",
            "Dance Floor Ready",
            "Neon Night Out",
            "Friday Night Energy",
            "House Party Icon",
            "VIP Lounge",
            "Spotlight Stealer",
            "Last Call Look",
        ),
    ),
    "sports": (
        "sports",
        "Sports",
        (
            "Studio to Street",
            "Morning Run",
            "Active & Sharp",
            "Court Ready",
            "Gym to Smoothie",
            "Move in Style",
            "Warm-Up Fit",
            "Track Club",
            "High-Tempo",
            "Weekend Match",
            "Post-Workout Cool",
        ),
    ),
    "traveling": (
        "travel",
        "Traveling",
        (
            "Airport Lounge",
            "Boarding Call",
            "Weekend Getaway",
            "City Explorer",
            "Carry-On Only",
            "Window Seat",
            "Jet-Lag Proof",
            "Passport Ready",
            "Sightseeing Stroll",
            "Departure Gate",
        ),
    ),
    "wedding": (
        "wedding",
        "Wedding",
        (
            "Best-Dressed Guest",
            "Garden Ceremony",
            "Champagne Reception",
            "Toast-Worthy",
            "Golden Hour Vows",
            "Cocktail Hour",
            "Aisle-Side Chic",
            "Save the Date",
            "Evening Reception",
            "Celebration Ready",
        ),
    ),
    "winter": (
        "winter",
        "Winter",
        (
            "Frost & Flair",
            "Cold-Weather Polish",
            "Crisp Air Walk",
            "Snow-Day Style",
            "Bundled & Chic",
            "Fireside Arrival",
            "Chilly City Stroll",
            "Winter Layering",
        ),
    ),
}


def themes_for_event(event: str) -> tuple[str, ...]:
    """Creative theme pool for a practice category, falling back to the category name itself."""
    spec = CATEGORY_SPEC.get(event.strip().lower())
    return spec[2] if spec else (event,)


def image_url(filename: str, base_url: str | None = None) -> str:
    """Public URL for a practice image (Supabase Storage when configured, else local ``/practice/``)."""
    if base_url is None:
        from .config import get_settings

        base_url = get_settings().practice_base_url
    base = base_url.rstrip("/")
    return f"{base}/{filename}" if base else f"/practice/{filename}"


# -- manifest ---------------------------------------------------------------


@lru_cache(maxsize=4)
def _read_manifest(path: str) -> tuple[dict[str, str], ...]:
    try:
        data = json.loads(Path(path).read_text())
        looks = data["looks"]
    except (OSError, ValueError, KeyError, TypeError):
        return ()
    good = [
        {key: str(look[key]) for key in ("id", "file", "title", "event")}
        for look in looks
        if isinstance(look, dict)
        and all(isinstance(look.get(key), str) and look[key] for key in ("id", "file", "title", "event"))
        and ID_RE.match(look["id"])
    ]
    return tuple(good)


def load_manifest(path: Path | None = None) -> list[dict[str, str]]:
    """The practice looks, cached. A missing or invalid manifest gives ``[]``."""
    if path is None:
        from .config import get_settings

        path = get_settings().practice_dir / "manifest.json"
    return [dict(look) for look in _read_manifest(str(path))]


# -- pairs ------------------------------------------------------------------


def pair_key(left_id: str, right_id: str) -> str:
    """The key the database stores for a pair: both ids, sorted, joined by ``:``."""
    return matchmaking.pair_key(left_id, right_id)


def practice_pairs(
    looks: Sequence[dict[str, str]],
    voted_keys: Sequence[str] = (),
    limit: int = 20,
    user_id: str = "",
) -> list[dict[str, str]]:
    """Unvoted same-category pairs to judge, with non-repeating looks and per-player order.

    Every look belongs to at most one canonical pair within its own category,
    so:
    * outfits never compete across different categories;
    * once a player votes on a pair, neither outfit repeats;
    * every player gets the same canonical pairs (so crowd splits build up),
      but in a deterministic per-``user_id`` shuffled order interleaved across
      categories and creative themes;
    * runs in O(N) instead of O(N^2), scaling cleanly to 1,000+ looks.
    """
    voted = set(voted_keys)
    by_event: dict[str, list[str]] = {}
    for look in sorted(looks, key=lambda look: look["id"]):
        by_event.setdefault(look["event"], []).append(look["id"])

    buckets: list[list[dict[str, str]]] = []
    events = sorted(by_event)
    if user_id:
        random.Random(f"practice:{user_id}:events").shuffle(events)

    for event in events:
        ids = by_event[event]
        themes = themes_for_event(event)
        pairs: list[dict[str, str]] = []
        for idx in range(0, len(ids) - 1, 2):
            left, right = ids[idx], ids[idx + 1]
            key = pair_key(left, right)
            if key in voted:
                continue
            theme = themes[(idx // 2) % len(themes)]
            pairs.append({"left": left, "right": right, "pairKey": key, "theme": theme})
        if pairs:
            if user_id:
                random.Random(f"practice:{user_id}:{event}").shuffle(pairs)
            buckets.append(pairs)

    interleaved = [pair for row in zip_longest(*buckets) for pair in row if pair]
    return interleaved[:limit]


# -- build ------------------------------------------------------------------


def parse_source_name(path: Path) -> dict[str, str] | None:
    """``met-01__Crimson_armour__Met Gala.png`` to an id, title and event, or ``None``."""
    parts = path.stem.split("__")
    if len(parts) != 3 or not ID_RE.match(parts[0]):
        return None
    title, event = (re.sub(r"[_]+", " ", part).strip() for part in parts[1:])
    return {"id": parts[0], "title": title, "event": event} if title and event else None


_ORIG_DETECT_HEADS_OPENCV = blur_heads.detect_heads_opencv


def _upright(image: Image.Image) -> Image.Image:
    try:
        method = _UPRIGHT.get(image.getexif().get(0x0112))
    except Exception:
        method = None
    return image.transpose(method) if method else image


def _save_webp(image: Image.Image) -> bytes:
    """Encode an RGB Pillow image as WebP under ``MAX_BYTES``."""
    quality = START_QUALITY
    while True:
        buffer = io.BytesIO()
        image.save(buffer, "WEBP", quality=quality, method=2)
        if buffer.tell() <= MAX_BYTES:
            return buffer.getvalue()
        if quality <= MIN_QUALITY:
            buffer = io.BytesIO()
            image.save(buffer, "WEBP", quality=MIN_QUALITY, method=6)
            return buffer.getvalue()
        quality -= 6


def _blur_pil(image: Image.Image) -> tuple[Image.Image, int]:
    """Detect and blur any faces on an RGB image using local OpenCV (YuNet + Haar fallback)."""
    if blur_heads.detect_heads_opencv is _ORIG_DETECT_HEADS_OPENCV:
        boxes = blur_heads.detect_heads_opencv_rgb(np.asarray(image))
    else:
        buf = io.BytesIO()
        image.save(buf, "PNG")
        boxes = blur_heads.detect_heads_opencv(buf.getvalue())
    if not boxes:
        return image, 0
    return blur_heads.blur_boxes(image, boxes), len(boxes)


def encode_look(path: Path, *, blur_faces: bool = True) -> bytes:
    """Auto-rotate EXIF, centre-crop to 3:4, resize to 900x1200, blur faces, and save under ``MAX_BYTES``."""
    with Image.open(path) as source:
        image = _upright(source)
        if image.mode != "RGB":
            image = image.convert("RGB")
        width, height = image.size
        crop_w = min(width, height * 3 // 4)
        crop_h = crop_w * 4 // 3
        if (crop_w, crop_h) != (width, height):
            left, top = (width - crop_w) // 2, (height - crop_h) // 2
            image = image.crop((left, top, left + crop_w, top + crop_h))
        if image.size != SIZE:
            image = image.resize(SIZE, Image.Resampling.LANCZOS, reducing_gap=2.0)
        elif image is source:
            image = image.copy()
    if blur_faces:
        image, _ = _blur_pil(image)
    return _save_webp(image)


def blur_directory(images_dir: Path, *, dry_run: bool = False) -> tuple[int, int]:
    """Blur detected faces in-place on every ``.webp`` in ``images_dir``.

    Returns ``(blurred_count, total_count)``. Images with no detected face are left untouched.
    """
    files = sorted(p for p in images_dir.iterdir() if p.is_file() and p.suffix.lower() == ".webp")
    blurred = 0
    for path in files:
        raw = path.read_bytes()
        boxes = blur_heads.detect_heads_opencv(raw)
        if not boxes:
            continue
        blurred += 1
        if dry_run:
            continue
        with Image.open(io.BytesIO(raw)) as source:
            image = _upright(source)
            if image.mode != "RGB":
                image = image.convert("RGB")
            else:
                image.load()
        path.write_bytes(_save_webp(blur_heads.blur_boxes(image, boxes)))
    return blurred, len(files)


def _folder_prefix(name: str) -> tuple[str, str]:
    spec = CATEGORY_SPEC.get(name.strip().lower())
    if spec:
        return spec[0], spec[1]
    slug = re.sub(r"[^a-z]+", "", name.lower()) or "look"
    return slug[:12], name.strip()


def build(src: Path, out: Path, images_dir: Path | None = None, *, blur_faces: bool = True) -> list[dict[str, str]]:
    """Convert images in ``src`` into ``images_dir`` (default ``out/images``) and write ``out/manifest.json``.

    Supports both a flat folder of ``<id>__<Title>__<Event>.<ext>`` files and
    a category-subfolder tree such as ``Outfit/<Style>/*.jpg``.
    """
    images = images_dir or (out / "images")
    images.mkdir(parents=True, exist_ok=True)
    out.mkdir(parents=True, exist_ok=True)
    looks: list[dict[str, str]] = []
    max_workers = min(8, os.cpu_count() or 4)

    subdirs = sorted(p for p in src.iterdir() if p.is_dir() and not p.name.startswith("."))
    if subdirs:
        jobs: list[tuple[Path, Path, str, str, int, str]] = []
        for folder in subdirs:
            prefix, category = _folder_prefix(folder.name)
            files = sorted(
                p for p in folder.iterdir()
                if p.is_file() and not p.name.startswith(".") and p.suffix.lower() in SOURCE_SUFFIXES
            )
            width = max(3, len(str(len(files))))
            for index, path in enumerate(files, start=1):
                look_id = f"{prefix}-{index:0{width}d}"
                filename = f"{look_id}.webp"
                jobs.append((folder, path, look_id, filename, index, category))
        with ThreadPoolExecutor(max_workers=max_workers) as pool:
            futures = [pool.submit(encode_look, job[1], blur_faces=blur_faces) for job in jobs]
            for (folder, path, look_id, filename, index, category), future in zip(jobs, futures):
                try:
                    data = future.result()
                except Exception as exc:
                    print(f"skipped {folder.name}/{path.name}: {exc}", file=sys.stderr)
                    continue
                (images / filename).write_bytes(data)
                looks.append({"id": look_id, "file": filename, "title": f"{category} #{index}", "event": category})
    else:
        flat_jobs: list[tuple[Path, dict[str, str]]] = []
        for path in sorted(p for p in src.iterdir() if p.is_file() and p.suffix.lower() in SOURCE_SUFFIXES):
            meta = parse_source_name(path)
            if meta is None:
                print(f"skipped {path.name}: expected <id>__<Title>__<Event>.png|jpg|webp", file=sys.stderr)
                continue
            flat_jobs.append((path, meta))
        with ThreadPoolExecutor(max_workers=max_workers) as pool:
            futures = [pool.submit(encode_look, path, blur_faces=blur_faces) for path, _ in flat_jobs]
            for (_path, meta), future in zip(flat_jobs, futures):
                (images / f"{meta['id']}.webp").write_bytes(future.result())
                looks.append({"id": meta["id"], "file": f"{meta['id']}.webp", "title": meta["title"], "event": meta["event"]})

    (out / "manifest.json").write_text(json.dumps({"looks": looks}, indent=2) + "\n")
    return looks


# -- upload -----------------------------------------------------------------


async def upload_bucket(
    images_dir: Path,
    bucket: str,
    supabase_url: str,
    service_role_key: str,
    concurrency: int = 8,
) -> tuple[int, int]:
    """Upload all ``.webp`` files in ``images_dir`` to a public Supabase Storage bucket.

    Returns ``(uploaded_count, failed_count)``. Safe to re-run (uses ``x-upsert: true``).
    """
    files = sorted(p for p in images_dir.iterdir() if p.is_file() and p.suffix.lower() == ".webp")
    base = f"{supabase_url.rstrip('/')}/storage/v1/object/{bucket}"
    headers = {
        "Authorization": f"Bearer {service_role_key}",
        "apikey": service_role_key,
        "Content-Type": "image/webp",
        "x-upsert": "true",
        "cache-control": "public, max-age=31536000, immutable",
    }
    sem = asyncio.Semaphore(max(1, concurrency))
    uploaded = 0
    failed = 0

    async with httpx.AsyncClient(timeout=30.0) as client:
        async def _send(path: Path) -> bool:
            data = path.read_bytes()
            url = f"{base}/{path.name}"
            for attempt in range(4):
                async with sem:
                    try:
                        resp = await client.post(url, headers=headers, content=data)
                        if resp.status_code in (200, 201):
                            return True
                        if resp.status_code < 500 and resp.status_code != 429:
                            print(f"failed {path.name}: {resp.status_code} {resp.text[:160]}", file=sys.stderr)
                            return False
                    except httpx.HTTPError as exc:
                        if attempt == 3:
                            print(f"failed {path.name}: {exc}", file=sys.stderr)
                            return False
                await asyncio.sleep(0.5 * (2**attempt))
            return False

        results = await asyncio.gather(*(_send(p) for p in files))
        for ok in results:
            if ok:
                uploaded += 1
            else:
                failed += 1
    return uploaded, failed


def main(argv: list[str] | None = None) -> int:
    """Entry point for the ``aura-practice`` command."""
    parser = argparse.ArgumentParser(prog="aura-practice", description=__doc__.splitlines()[0])
    sub = parser.add_subparsers(dest="command", required=True)

    cmd = sub.add_parser("build", help="convert a folder of outfits and write the manifest")
    cmd.add_argument("src", help="folder of style subfolders or <id>__<Title>__<Event>.png|jpg|webp files")
    cmd.add_argument("--out", help="practice directory for manifest.json (default: AURA_PRACTICE_DIR)")
    cmd.add_argument("--images-dir", help="output directory for converted .webp files (default: <out>/images)")
    cmd.add_argument("--no-blur", action="store_true", help="skip automatic face blurring during build")

    bl = sub.add_parser("blur", help="blur faces in-place on converted .webp practice looks")
    bl.add_argument("images_dir", help="folder containing .webp files to blur")
    bl.add_argument("--dry-run", action="store_true", help="count faces without overwriting files")

    up = sub.add_parser("upload", help="upload converted .webp files to a Supabase Storage bucket")
    up.add_argument("images_dir", help="folder containing .webp files to upload")
    up.add_argument("--bucket", default="aura-practice", help="Supabase Storage bucket name (default: aura-practice)")
    up.add_argument("--concurrency", type=int, default=8, help="parallel uploads (default: 8)")

    args = parser.parse_args(argv)
    if args.command == "build":
        if args.out:
            out = Path(args.out)
        else:
            from .config import get_settings

            out = get_settings().practice_dir
        images_dir = Path(args.images_dir) if args.images_dir else None
        looks = build(Path(args.src), out, images_dir=images_dir, blur_faces=not args.no_blur)
        print(f"wrote {len(looks)} looks to {out}")
        return 0

    if args.command == "blur":
        blurred, total = blur_directory(Path(args.images_dir), dry_run=args.dry_run)
        tag = " (dry run)" if args.dry_run else ""
        print(f"blurred {blurred} of {total} looks in {args.images_dir}{tag}")
        return 0

    if args.command == "upload":
        from .config import get_settings

        settings = get_settings()
        if not settings.supabase_url or not settings.has_service_role:
            print("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required to upload.", file=sys.stderr)
            return 1
        uploaded, failed = asyncio.run(
            upload_bucket(
                Path(args.images_dir),
                args.bucket,
                settings.supabase_url,
                settings.service_role_key,
                concurrency=args.concurrency,
            )
        )
        print(f"uploaded {uploaded}, failed {failed} to bucket {args.bucket}")
        return 0 if failed == 0 else 1

    return 1


if __name__ == "__main__":
    raise SystemExit(main())
