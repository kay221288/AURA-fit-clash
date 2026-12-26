"""Local catalog of clean product images, searched by FashionCLIP embeddings.

When Tidy Check judges a wardrobe photo messy, the app embeds the photo and
looks up the closest clean catalog image to swap in.

On-disk layout, all under ``Settings.catalog_dir``::

    images/               clean PNGs, optionally in category subfolders
    manifest.json         {"model", "dim", "items": [{file, name, category}]}
    embeddings.npy        float32 (n, dim), L2-normalised, rows match items
    fashionclip-vision.onnx   optional, for request-time embedding

The ``aura-catalog`` CLI builds and inspects these files. Building needs the
optional ``ml`` extra (torch + open_clip); searching at request time does not.
"""

from __future__ import annotations

import argparse
import json
import logging
import shutil
import sys
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import numpy as np

log = logging.getLogger(__name__)

CATEGORIES = ("top", "bottom", "dress", "shoes", "outerwear", "accessory")
IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg", ".webp"}
MANIFEST_FILE = "manifest.json"
EMBEDDINGS_FILE = "embeddings.npy"
ONNX_FILE = "fashionclip-vision.onnx"
DEFAULT_MODEL = "hf-hub:Marqo/marqo-fashionCLIP"
DEDUPE_THRESHOLD = 0.985
ML_HINT = 'Building the catalog needs torch and open_clip. Install with: pip install -e "server[ml]"'


# --------------------------------------------------------------------------
# Pure helpers (no I/O, easy to test)
# --------------------------------------------------------------------------

def infer_category(relative: Path) -> str | None:
    """Category from the first subfolder, else from a filename prefix.

    ``top/x.png`` and ``top-white-tee.png`` both give ``"top"``.
    """
    parts = relative.parts
    if len(parts) > 1 and parts[0].lower() in CATEGORIES:
        return parts[0].lower()
    prefix = relative.stem.lower().replace("_", "-").split("-", 1)[0]
    return prefix if prefix in CATEGORIES else None


def format_name(relative: Path) -> str:
    """Human name from the filename stem: ``white_tee-01`` -> ``White Tee 01``."""
    return relative.stem.replace("-", " ").replace("_", " ").title()


def normalize_rows(matrix: np.ndarray) -> np.ndarray:
    """L2-normalise each row of a 2-D array; all-zero rows stay zero."""
    matrix = np.asarray(matrix, dtype=np.float32)
    norms = np.linalg.norm(matrix, axis=1, keepdims=True)
    return matrix / np.where(norms == 0, 1.0, norms)


def dedupe_indices(embeddings: np.ndarray, threshold: float = DEDUPE_THRESHOLD) -> list[int]:
    """Indices to keep when dropping near-duplicates (cosine > ``threshold``).

    Greedy: the first image of a duplicate group is kept, later ones dropped.
    Expects L2-normalised rows.
    """
    n = len(embeddings)
    if n == 0:
        return []
    kept: list[int] = [0]
    kept_vecs = np.empty_like(embeddings)
    kept_vecs[0] = embeddings[0]
    count = 1
    for i in range(1, n):
        row = embeddings[i]
        if float(np.max(kept_vecs[:count] @ row)) > threshold:
            continue
        kept.append(i)
        kept_vecs[count] = row
        count += 1
    return kept


# --------------------------------------------------------------------------
# Search
# --------------------------------------------------------------------------

@dataclass(frozen=True)
class CatalogMatch:
    """One search hit."""

    file: str  # path relative to images/, forward slashes
    url: str  # "/catalog/" + file, served by the FastAPI app
    name: str
    category: str | None
    score: float  # cosine similarity in [-1, 1]


class Catalog:
    """An in-memory embedding index over the catalog images."""

    def __init__(self, items: list[dict], embeddings: np.ndarray, model: str = "") -> None:
        self.items = items
        self.embeddings = embeddings
        self.model = model

    @classmethod
    def load(cls, directory: Path) -> "Catalog | None":
        """Load the index, or return ``None`` if files are missing or invalid."""
        try:
            manifest = json.loads((directory / MANIFEST_FILE).read_text(encoding="utf-8"))
            embeddings = np.load(directory / EMBEDDINGS_FILE, allow_pickle=False)
            items = manifest["items"]
        except (OSError, ValueError, KeyError, TypeError):
            return None
        if (
            not isinstance(items, list)
            or embeddings.ndim != 2
            or len(items) != embeddings.shape[0]
            or len(items) == 0
            or not all(isinstance(it, dict) and "file" in it for it in items)
        ):
            log.warning("Catalog at %s is inconsistent; ignoring it", directory)
            return None
        return cls(items, normalize_rows(embeddings), str(manifest.get("model", "")))

    def __len__(self) -> int:
        return len(self.items)

    def search(
        self, embedding: np.ndarray, category: str | None = None, k: int = 1
    ) -> list[CatalogMatch]:
        """Top-``k`` matches by cosine similarity, best first.

        If ``category`` is given and some items have it, only those are
        searched; otherwise the whole catalog is.
        """
        query = np.asarray(embedding, dtype=np.float32).reshape(-1)
        norm = float(np.linalg.norm(query))  # defensive: callers may not normalise
        if norm > 0:
            query = query / norm

        candidates = np.arange(len(self.items))
        if category:
            in_category = [i for i, it in enumerate(self.items) if it.get("category") == category]
            if in_category:
                candidates = np.array(in_category)

        scores = self.embeddings[candidates] @ query
        order = np.argsort(-scores)[: max(k, 0)]
        matches = []
        for pos in order:
            item = self.items[int(candidates[pos])]
            matches.append(
                CatalogMatch(
                    file=item["file"],
                    url="/catalog/" + item["file"],
                    name=item.get("name") or format_name(Path(item["file"])),
                    category=item.get("category"),
                    score=float(scores[pos]),
                )
            )
        return matches


@lru_cache(maxsize=4)
def _cached_catalog(path: str) -> Catalog | None:
    return Catalog.load(Path(path))


def get_catalog(directory: Path) -> Catalog | None:
    """Load the catalog once per directory and reuse it."""
    return _cached_catalog(str(directory))


# --------------------------------------------------------------------------
# CLI
# --------------------------------------------------------------------------

def _default_dir() -> Path:
    from aura.config import get_settings

    return get_settings().catalog_dir


def _import_ml():
    """Import torch and open_clip, or print the install hint and exit 2."""
    try:
        import open_clip
        import torch
    except ImportError:
        print(ML_HINT, file=sys.stderr)
        raise SystemExit(2)
    return torch, open_clip


def _find_images(root: Path) -> list[Path]:
    return sorted(p for p in root.rglob("*") if p.is_file() and p.suffix.lower() in IMAGE_SUFFIXES)


def cmd_build(args: argparse.Namespace) -> int:
    """Embed every image, dedupe, and write manifest + embeddings."""
    torch, open_clip = _import_ml()
    from PIL import Image

    source = Path(args.images)
    out = Path(args.out) if args.out else _default_dir()
    files = _find_images(source)
    if not files:
        print(f"No images found in {source}", file=sys.stderr)
        return 1

    model, _, transform = open_clip.create_model_and_transforms(args.model)
    model.eval()

    vectors: list[np.ndarray] = []
    for start in range(0, len(files), args.batch):
        batch = []
        for path in files[start : start + args.batch]:
            with Image.open(path) as img:
                batch.append(transform(img.convert("RGB")))
        with torch.no_grad():
            features = model.encode_image(torch.stack(batch))
        vectors.append(features.cpu().numpy())
        print(f"Embedded {min(start + args.batch, len(files))}/{len(files)}")
    embeddings = normalize_rows(np.concatenate(vectors))

    keep = dedupe_indices(embeddings)
    dropped = len(files) - len(keep)
    files = [files[i] for i in keep]
    embeddings = embeddings[keep]

    items = []
    for path in files:
        rel = path.relative_to(source)
        items.append(
            {
                "file": rel.as_posix(),
                "name": format_name(rel),
                "category": infer_category(rel),
            }
        )

    out.mkdir(parents=True, exist_ok=True)
    if out.resolve() != source.resolve():
        images_dir = out / "images"
        for path in files:
            target = images_dir / path.relative_to(source)
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(path, target)

    # Keep an earlier export's preprocess settings if the manifest has them.
    from aura.ai.fashionclip import read_manifest

    manifest = read_manifest(out)
    manifest.update({"model": args.model, "dim": int(embeddings.shape[1]), "items": items})
    (out / MANIFEST_FILE).write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    np.save(out / EMBEDDINGS_FILE, embeddings.astype(np.float32))
    print(f"Wrote {len(items)} items to {out} ({dropped} near-duplicates dropped)")
    return 0


def cmd_export_onnx(args: argparse.Namespace) -> int:
    """Export the open_clip vision tower to ONNX and record preprocessing."""
    torch, open_clip = _import_ml()
    from aura.ai.fashionclip import CLIP_MEAN, CLIP_STD, DEFAULT_SIZE, read_manifest

    out = Path(args.out) if args.out else _default_dir()
    out.mkdir(parents=True, exist_ok=True)
    model, _, _ = open_clip.create_model_and_transforms(args.model)
    model.eval()

    cfg = getattr(model.visual, "preprocess_cfg", None) or {}
    size = cfg.get("size", DEFAULT_SIZE)
    size = int(size[0] if isinstance(size, (tuple, list)) else size)
    preprocess_cfg = {
        "size": size,
        "mean": list(cfg.get("mean", CLIP_MEAN)),
        "std": list(cfg.get("std", CLIP_STD)),
    }

    dummy = torch.zeros(1, 3, size, size)
    torch.onnx.export(
        model.visual,
        dummy,
        str(out / ONNX_FILE),
        input_names=["image"],
        output_names=["embedding"],
        dynamic_axes={"image": {0: "batch"}, "embedding": {0: "batch"}},
        opset_version=17,
    )

    manifest = read_manifest(out)
    manifest.setdefault("model", args.model)
    manifest["preprocess"] = preprocess_cfg
    (out / MANIFEST_FILE).write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"Exported {out / ONNX_FILE}")
    return 0


def cmd_search(args: argparse.Namespace) -> int:
    """Embed an image and print the closest catalog items."""
    from aura.ai.fashionclip import load_encoder

    directory = _default_dir()
    catalog = Catalog.load(directory)
    if catalog is None:
        print(f"No catalog found in {directory}", file=sys.stderr)
        return 1
    encoder = load_encoder(directory)
    if encoder is None:
        print("No encoder available (need the ONNX export or the ml extra).", file=sys.stderr)
        return 1
    embedding = encoder.embed(Path(args.image).read_bytes())
    for match in catalog.search(embedding, args.category, args.k):
        print(f"{match.score:.3f}  {match.file}  ({match.name}, {match.category})")
    return 0


def cmd_stats(args: argparse.Namespace) -> int:
    """Print item counts, the model and whether an ONNX file is present."""
    directory = _default_dir()
    catalog = Catalog.load(directory)
    if catalog is None:
        print(f"No catalog found in {directory}")
        return 1
    counts: dict[str, int] = {}
    for item in catalog.items:
        key = item.get("category") or "uncategorised"
        counts[key] = counts.get(key, 0) + 1
    print(f"Items: {len(catalog)}")
    for key in sorted(counts):
        print(f"  {key}: {counts[key]}")
    print(f"Model: {catalog.model or 'unknown'}")
    print(f"ONNX: {'present' if (directory / ONNX_FILE).is_file() else 'missing'}")
    return 0


def main(argv: list[str] | None = None) -> int:
    """Entry point for the ``aura-catalog`` command."""
    parser = argparse.ArgumentParser(prog="aura-catalog", description=__doc__.splitlines()[0])
    sub = parser.add_subparsers(dest="command", required=True)

    build = sub.add_parser("build", help="embed images and write the index")
    build.add_argument("--images", required=True, help="folder of source images")
    build.add_argument("--out", help="catalog directory (default: AURA_CATALOG_DIR)")
    build.add_argument("--model", default=DEFAULT_MODEL)
    build.add_argument("--batch", type=int, default=32)
    build.set_defaults(func=cmd_build)

    export = sub.add_parser("export-onnx", help="export the vision tower to ONNX")
    export.add_argument("--out", help="catalog directory (default: AURA_CATALOG_DIR)")
    export.add_argument("--model", default=DEFAULT_MODEL)
    export.set_defaults(func=cmd_export_onnx)

    search = sub.add_parser("search", help="find catalog items similar to an image")
    search.add_argument("image")
    search.add_argument("--category", choices=CATEGORIES)
    search.add_argument("-k", type=int, default=5)
    search.set_defaults(func=cmd_search)

    stats = sub.add_parser("stats", help="show catalog statistics")
    stats.set_defaults(func=cmd_stats)

    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
