"""The Docker "web" stage builds the site from only the files it copies.

Production broke once (2026-11-24) when src/lib/demoLessons.js began importing lessons/outline.json:
CI builds from the whole repo and passed, but the Docker stage had no lessons/ and Vite failed.
"""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
IMPORT_RE = re.compile(r"""(?:from\s+|import\s*\(\s*)['"](\.{1,2}/[^'"]+)['"]""")


def _web_stage_copies() -> list[str]:
    """Paths the web stage COPYs from the build context (``COPY a b ./`` gives ``a`` and ``b``)."""
    lines = (ROOT / "Dockerfile").read_text(encoding="utf-8").splitlines()
    copies, in_web = [], False
    for line in lines:
        if line.startswith("FROM "):
            in_web = " AS web" in line
        elif in_web and line.startswith("COPY ") and "--from" not in line:
            copies += line.split()[1:-1]
    return copies


def _outside_imports() -> set[str]:
    """Files under src/ import from outside src/, as repo-relative paths."""
    found = set()
    for path in (ROOT / "src").rglob("*.js"):
        for target in IMPORT_RE.findall(path.read_text(encoding="utf-8")):
            resolved = (path.parent / target).resolve()
            if ROOT / "src" not in resolved.parents and resolved.is_relative_to(ROOT):
                found.add(resolved.relative_to(ROOT).as_posix())
    return found


def test_web_stage_copies_every_file_the_site_imports_from_outside_src():
    copies = _web_stage_copies()
    assert "src" in copies
    missing = sorted(
        target for target in _outside_imports()
        if not any(target == c.rstrip("/") or target.startswith(c.rstrip("/") + "/") for c in copies)
    )
    assert not missing, f"Dockerfile web stage does not COPY: {missing}"


def test_the_lesson_outline_import_is_seen():
    assert "lessons/outline.json" in _outside_imports()
