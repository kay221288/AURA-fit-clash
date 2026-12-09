"""C.L.O.S.E.T.'s voice clips: which lines to record, and saving the recordings.

``python3 scripts/closet_voice.py list`` prints every fixed line (lines that name a piece or a
count are never recorded). ``python3 scripts/closet_voice.py save clips.json`` downloads
``{"line": "url"}`` pairs into public/voice/. Keep clips.json out of git: its URLs are
account-linked (higgsfield/ is already ignored).
"""

from __future__ import annotations

import json
import sys
import urllib.request
from collections.abc import Iterator
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
LINES = ROOT / "src" / "lib" / "closetLines.json"
OUT = ROOT / "public" / "voice"


def file_name(line: str) -> str:
    """The same hash as src/lib/closetVoice.js."""
    value = 0
    for char in line:
        value = (value * 31 + ord(char)) & 0xFFFFFFFF
    digits = ""
    while True:
        value, rest = divmod(value, 36)
        digits = "0123456789abcdefghijklmnopqrstuvwxyz"[rest] + digits
        if not value:
            return f"{digits}.mp3"


def _strings(node: Any) -> Iterator[str]:
    if isinstance(node, str):
        yield node
    elif isinstance(node, dict):
        for key, child in node.items():
            if key not in ("blocking", "pendingVoice"):
                yield from _strings(child)
    elif isinstance(node, list):
        for child in node:
            yield from _strings(child)


def fixed_lines(include_pending: bool = False) -> list[str]:
    data = json.loads(LINES.read_text(encoding="utf-8"))
    pending = set() if include_pending else set(data.get("pendingVoice") or [])
    return list(dict.fromkeys(line for line in _strings(data) if "{" not in line and line not in pending))


def save(clips: dict[str, str]) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    wanted = set(fixed_lines(include_pending=True))
    for line, url in clips.items():
        if line not in wanted or not url.startswith("https://"):
            print(f"skipped: {line}")
            continue
        with urllib.request.urlopen(url, timeout=30) as reply:  # noqa: S310 - https only, checked above
            (OUT / file_name(line)).write_bytes(reply.read())
    missing = [line for line in fixed_lines() if not (OUT / file_name(line)).exists()]
    print(f"{len(wanted) - len(missing)} of {len(wanted)} lines have a clip")


if __name__ == "__main__":
    if sys.argv[1:] == ["list"]:
        print("\n".join(fixed_lines()))
    elif len(sys.argv) == 3 and sys.argv[1] == "save":
        save(json.loads(Path(sys.argv[2]).read_text(encoding="utf-8")))
    else:
        sys.exit(__doc__)
