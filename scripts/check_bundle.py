"""Fail if the production web build ships the full lesson manifest.

lessons/manifest.json holds every lesson's answers and is only for the design preview (VITE_DEMO=1).
Production players get lessons from /api/lessons. On 2026-11-25 a demo-only dynamic import inside a
try block (Rollup keeps dead code there) put the whole manifest into dist/ as a public chunk.

Usage, after `npm run build`: python3 scripts/check_bundle.py [dist]
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def _strings(value):
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for item in value.values():
            yield from _strings(item)
    elif isinstance(value, list):
        for item in value:
            yield from _strings(item)


def manifest_only_texts() -> set[str]:
    """Lesson stage copy (captions, option labels): distinctive text the outline does not carry."""
    manifest = json.loads((ROOT / "lessons" / "manifest.json").read_text(encoding="utf-8"))
    outline = (ROOT / "lessons" / "outline.json").read_text(encoding="utf-8")
    return {
        text
        for unit in manifest["units"]
        for lesson in unit["lessons"]
        for stage in lesson.get("stages", [])
        for text in _strings(stage.get("params", {}))
        if len(text) >= 24 and not text.lstrip().startswith("<") and "/" not in text[:12] and text not in outline
    }


def leaks(dist: Path) -> list[str]:
    texts = manifest_only_texts()
    found = []
    for path in sorted(dist.rglob("*")):
        if not path.is_file() or path.suffix not in {".js", ".html", ".json", ".css"}:
            continue
        if path.name.startswith("manifest-"):
            found.append(f"{path.relative_to(dist)}: lesson manifest chunk")
            continue
        body = path.read_text(encoding="utf-8", errors="ignore")
        if any(text in body for text in texts):
            found.append(f"{path.relative_to(dist)}: contains lesson stage text")
    return found


def main() -> int:
    dist = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "dist"
    if not dist.is_dir():
        print(f"no build at {dist}; run npm run build first")
        return 2
    if not manifest_only_texts():
        print("no lesson stage text found in lessons/manifest.json; the check would pass vacuously")
        return 2
    found = leaks(dist)
    for line in found:
        print(line)
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main())
