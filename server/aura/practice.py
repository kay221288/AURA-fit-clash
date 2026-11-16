"""Practice duels: AI-generated event looks a new player can judge before real duels exist.

Layout, under ``Settings.practice_dir``::

    manifest.json      {"looks": [{"id": "met-01", "file": "met-01.webp", "title": "...", "event": "Met Gala"}]}
    images/<file>      900x1200 webp, served at ``/practice/<file>``

Build it from a folder of renders: ``python -m aura.practice build SRC_DIR``,
where files are named ``<id>__<Title words>__<Event>.png|jpg|webp``.
"""

from __future__ import annotations

import argparse
import io
import json
import re
import sys
from functools import lru_cache
from itertools import combinations, zip_longest
from pathlib import Path
from typing import Any, Sequence

from PIL import Image

from . import matchmaking

ID_RE = re.compile(r"^[a-z]+-[0-9]{2}$")
SOURCE_SUFFIXES = {".png", ".jpg", ".jpeg", ".webp"}
SIZE = (900, 1200)  # 3:4
START_QUALITY = 82
MAX_BYTES = 220 * 1024
MIN_QUALITY = 30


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


def practice_pairs(looks: Sequence[dict[str, str]], voted_keys: Sequence[str] = (), limit: int = 20) -> list[dict[str, str]]:
    """Unvoted pairs to judge: same-event pairs first (events interleaved), then cross-event.

    Deterministic. A first pass takes pairs that reuse no look, so the early
    pairs show as many different looks as possible; the rest follow in order.
    """
    voted = set(voted_keys)
    by_event: dict[str, list[str]] = {}
    for look in sorted(looks, key=lambda look: look["id"]):
        by_event.setdefault(look["event"], []).append(look["id"])
    within = [list(combinations(ids, 2)) for _, ids in sorted(by_event.items())]
    interleaved = [pair for row in zip_longest(*within) for pair in row if pair]
    event_of = {look["id"]: look["event"] for look in looks}
    ids = sorted(event_of)
    cross = [(a, b) for a, b in combinations(ids, 2) if event_of[a] != event_of[b]]
    fresh = [(a, b) for a, b in interleaved + cross if pair_key(a, b) not in voted]
    used: set[str] = set()
    spread = []
    for a, b in fresh:
        if a not in used and b not in used:
            spread.append((a, b))
            used.update((a, b))
    chosen = spread + [pair for pair in fresh if pair not in set(spread)]
    return [{"left": a, "right": b, "pairKey": pair_key(a, b)} for a, b in chosen[:limit]]


# -- build ------------------------------------------------------------------


def parse_source_name(path: Path) -> dict[str, str] | None:
    """``met-01__Crimson_armour__Met Gala.png`` to an id, title and event, or ``None``."""
    parts = path.stem.split("__")
    if len(parts) != 3 or not ID_RE.match(parts[0]):
        return None
    title, event = (re.sub(r"[_]+", " ", part).strip() for part in parts[1:])
    return {"id": parts[0], "title": title, "event": event} if title and event else None


def encode_look(path: Path) -> bytes:
    """Centre-crop to 3:4, resize to 900x1200 and save a webp under ``MAX_BYTES`` when it can."""
    with Image.open(path) as source:
        image = source.convert("RGB")
    width, height = image.size
    crop_w = min(width, height * 3 // 4)
    crop_h = crop_w * 4 // 3
    left, top = (width - crop_w) // 2, (height - crop_h) // 2
    image = image.crop((left, top, left + crop_w, top + crop_h)).resize(SIZE, Image.LANCZOS)
    quality = START_QUALITY
    while True:
        buffer = io.BytesIO()
        image.save(buffer, "WEBP", quality=quality, method=6)
        if buffer.tell() <= MAX_BYTES or quality <= MIN_QUALITY:
            return buffer.getvalue()
        quality -= 6


def build(src: Path, out: Path) -> list[dict[str, str]]:
    """Convert every well-named image in ``src`` into ``out`` and write the manifest."""
    images = out / "images"
    images.mkdir(parents=True, exist_ok=True)
    looks = []
    for path in sorted(p for p in src.iterdir() if p.suffix.lower() in SOURCE_SUFFIXES):
        meta = parse_source_name(path)
        if meta is None:
            print(f"skipped {path.name}: expected <id>__<Title>__<Event>.png|jpg|webp", file=sys.stderr)
            continue
        (images / f"{meta['id']}.webp").write_bytes(encode_look(path))
        looks.append({"id": meta["id"], "file": f"{meta['id']}.webp", "title": meta["title"], "event": meta["event"]})
    (out / "manifest.json").write_text(json.dumps({"looks": looks}, indent=2) + "\n")
    return looks


def main(argv: list[str] | None = None) -> int:
    """Entry point for the ``aura-practice`` command."""
    parser = argparse.ArgumentParser(prog="aura-practice", description=__doc__.splitlines()[0])
    sub = parser.add_subparsers(dest="command", required=True)
    cmd = sub.add_parser("build", help="convert a folder of renders and write the manifest")
    cmd.add_argument("src", help="folder of <id>__<Title>__<Event>.png|jpg|webp files")
    cmd.add_argument("--out", help="practice directory (default: AURA_PRACTICE_DIR)")
    args = parser.parse_args(argv)
    if args.out:
        out = Path(args.out)
    else:
        from .config import get_settings

        out = get_settings().practice_dir
    looks = build(Path(args.src), out)
    print(f"wrote {len(looks)} looks to {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
