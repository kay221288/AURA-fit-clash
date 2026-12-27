"""Build-time and request-time helpers for pre-compressed static assets.

Running ``python -m aura.static_compress dist`` creates ``.gz`` sidecars next to
compressible assets (JS, CSS, SVG, GLB, WASM) once at image build time so the
web process serves them with zero runtime zlib CPU.
"""

from __future__ import annotations

import gzip
import sys
from pathlib import Path

PRECOMPRESS_EXTS = frozenset({
    ".js", ".mjs", ".css", ".html", ".svg", ".json", ".glb", ".wasm", ".txt",
})
MIN_PRECOMPRESS_BYTES = 1024
MIN_SAVINGS_RATIO = 0.95  # only keep .gz when it trims at least 5%


def accepts_gzip(accept_encoding: str | None) -> bool:
    """True when the client's Accept-Encoding header permits gzip (q > 0)."""
    if not accept_encoding:
        return False
    for part in accept_encoding.lower().split(","):
        token, *params = [piece.strip() for piece in part.split(";")]
        if token != "gzip":
            continue
        for param in params:
            if param.startswith("q="):
                try:
                    return float(param[2:].strip()) > 0.0
                except ValueError:
                    return False
        return True
    return False


def precompressed_path(path: Path) -> Path | None:
    """Return the fresh ``.gz`` sidecar next to ``path``, or ``None``."""
    gz = Path(f"{path}.gz")
    try:
        src_stat = path.stat()
        gz_stat = gz.stat()
    except OSError:
        return None
    if gz_stat.st_mtime_ns < src_stat.st_mtime_ns:
        return None
    return gz


def is_sidecar_gz(path: Path) -> bool:
    """True for a build-generated ``foo.js.gz`` whose uncompressed sibling exists."""
    return path.suffix == ".gz" and path.with_suffix("").is_file()


def precompress_file(path: Path, *, level: int = 9) -> bool:
    """Write ``<path>.gz`` if ``path`` is eligible and compresses cleanly."""
    if path.suffix.lower() not in PRECOMPRESS_EXTS or not path.is_file():
        return False
    raw = path.read_bytes()
    if len(raw) < MIN_PRECOMPRESS_BYTES:
        return False
    compressed = gzip.compress(raw, compresslevel=level, mtime=0)
    if len(compressed) >= len(raw) * MIN_SAVINGS_RATIO:
        return False
    gz = Path(f"{path}.gz")
    gz.write_bytes(compressed)
    return True


def precompress_dir(directory: Path, *, level: int = 9) -> int:
    """Pre-compress all eligible static assets under ``directory``. Returns count written."""
    if not directory.is_dir():
        return 0
    count = 0
    for path in sorted(directory.rglob("*")):
        if path.is_file() and precompress_file(path, level=level):
            count += 1
    return count


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    target = Path(args[0]) if args else Path("dist")
    written = precompress_dir(target)
    print(f"Pre-compressed {written} assets under {target}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
