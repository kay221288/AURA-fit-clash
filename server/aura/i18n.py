"""Traditional Mandarin (zh-Hant) localization catalog loader and integrity validator.

Keeps translation verification in Python alongside the game rules, lessons, and
stylist banks so any future English copy addition without a matching zh-Hant
entry fails pytest immediately.

Files validated:
- ``src/i18n/ui.zh-Hant.json`` — UI chrome, C.L.O.S.E.T. lines, ranks, earn table,
  starter quests, weekly fallback themes, Practice Clash events/themes, and server errors.
- ``lessons/zh-Hant.json`` — Style Academy chapters, lessons, stages, exam prompts/choices,
  and placement prompt (strictly WITHOUT exam answer keys ``issue``/``fix``/``why``).
- ``lessons/exam-keys.zh-Hant.json`` — server-only post-grade ``why`` explanations
  attached by ``aura.lessons.grade_exam`` so exam answers never leak before grading.
"""

from __future__ import annotations

import json
import re
import sys
from functools import lru_cache
from pathlib import Path
from typing import Any

from . import guide, jobs, practice, rules, state, stylist

REPO_ROOT = Path(__file__).resolve().parents[2]
UI_CATALOG_REL = Path("src/i18n/ui.zh-Hant.json")
LESSONS_CATALOG_REL = Path("lessons/zh-Hant.json")
EXAM_KEYS_REL = Path("lessons/exam-keys.zh-Hant.json")
MANIFEST_REL = Path("lessons/manifest.json")
CLOSET_LINES_REL = Path("src/lib/closetLines.json")
INDEX_HTML_REL = Path("index.html")

PLACEHOLDER_RE = re.compile(r"\{([a-zA-Z0-9_]+)\}")
FORBIDDEN_EXAM_ITEM_KEYS = ("issue", "fix", "why")
BRAND_TITLE_KEYS = ("AURA", "AURA — Fit & Clash", "AURA Fit & Clash")


def _load_json(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


@lru_cache(maxsize=4)
def _load_exam_keys_from(path_str: str) -> dict[str, str]:
    path = Path(path_str)
    if not path.exists():
        return {}
    data = _load_json(path)
    return {str(k): str(v) for k, v in data.items() if isinstance(v, str) and v.strip()}


def load_exam_keys_zh(root: Path | None = None) -> dict[str, str]:
    """Server-only Traditional Mandarin exam explanations keyed by exam item id."""
    if root is not None:
        path = root / EXAM_KEYS_REL
    else:
        from .config import get_settings

        path = get_settings().lessons_dir / "exam-keys.zh-Hant.json"
        if not path.exists():
            path = REPO_ROOT / EXAM_KEYS_REL
    return _load_exam_keys_from(str(path))


def exam_why_zh(item_id: str, root: Path | None = None) -> str | None:
    """Return the localized post-grade explanation for one exam item, or None."""
    return load_exam_keys_zh(root).get(str(item_id))


def _placeholders(text: str) -> set[str]:
    return set(PLACEHOLDER_RE.findall(text))


def _iter_closet_json_lines(node: Any) -> list[str]:
    found: list[str] = []
    if isinstance(node, str):
        found.append(node)
    elif isinstance(node, list):
        for item in node:
            found.extend(_iter_closet_json_lines(item))
    elif isinstance(node, dict):
        for key, value in node.items():
            if key in ("blocking", "pendingVoice", "max"):
                continue
            found.extend(_iter_closet_json_lines(value))
    return found


def _stylist_lines(root: Path) -> list[str]:
    lines: list[str] = []
    seen: set[str] = set()
    for attr in ("RACK_LINES", "SCAN_LINES", "PHOTO_LINES", "CALL_LINES", "DAY_LINES", "GREET_LINES", "AUTH_LINES"):
        bank = getattr(stylist, attr, {})
        for entries in bank.values():
            for line in entries:
                if line not in seen:
                    seen.add(line)
                    lines.append(line)
    cl_path = root / CLOSET_LINES_REL
    if cl_path.exists():
        for line in _iter_closet_json_lines(_load_json(cl_path)):
            if line not in seen:
                seen.add(line)
                lines.append(line)
    return lines


def validate_catalogs(root: Path = REPO_ROOT) -> list[str]:
    """Return a list of missing or malformed localization entries (empty list = 100% valid)."""
    errors: list[str] = []
    ui = _load_json(root / UI_CATALOG_REL)
    les_zh = _load_json(root / LESSONS_CATALOG_REL)
    exam_keys_zh = _load_json(root / EXAM_KEYS_REL)
    manifest = _load_json(root / MANIFEST_REL)

    exact = ui.get("exact") or {}
    if not isinstance(exact, dict):
        return ["ui.zh-Hant.json missing 'exact' object"]

    def require_exact(source: str, text: str) -> None:
        val = exact.get(text)
        if not isinstance(val, str) or not val.strip():
            errors.append(f"Missing exact zh-Hant translation ({source}): {text!r}")
            return
        if _placeholders(text) != _placeholders(val):
            errors.append(
                f"Placeholder mismatch ({source}): {text!r} ({sorted(_placeholders(text))}) "
                f"vs {val!r} ({sorted(_placeholders(val))})"
            )

    # 1. Brand titles must remain English
    for brand in BRAND_TITLE_KEYS:
        if brand in exact:
            errors.append(f"Brand title {brand!r} must not be translated in ui.zh-Hant.json")
    index_path = root / INDEX_HTML_REL
    if index_path.exists():
        html = index_path.read_text(encoding="utf-8")
        if "<title>AURA — Fit &amp; Clash</title>" not in html:
            errors.append("index.html <title> must remain 'AURA — Fit &amp; Clash'")

    # 2. C.L.O.S.E.T. lines (stylist.py + closetLines.json)
    for line in _stylist_lines(root):
        require_exact("stylist/closetLines", line)

    # 3. Ranks, earn table, starter quests, fallback themes, Practice Clash events & themes
    for _, rank in rules.LEVELS:
        require_exact("rules.LEVELS", rank)
    for row in state.earn_table():
        require_exact("state.earn_table.label", row["label"])
        require_exact("state.earn_table.note", row["note"])
    for _, title, note in guide.STARTER_STEPS:
        require_exact("guide.STARTER_STEPS.title", title)
        require_exact("guide.STARTER_STEPS.note", note)
    for idea in jobs.FALLBACK_THEMES:
        require_exact("jobs.FALLBACK_THEMES.title", idea.title)
        require_exact("jobs.FALLBACK_THEMES.theme", idea.theme)
    for _, (_, event_label, themes) in practice.CATEGORY_SPEC.items():
        require_exact("practice.CATEGORY_SPEC.event", event_label)
        for theme in themes:
            require_exact(f"practice.CATEGORY_SPEC[{event_label}]", theme)

    # 4. Style Academy lessons, stages, exams, placement + exam-key secrecy
    units_zh = les_zh.get("units") or {}
    lessons_zh = les_zh.get("lessons") or {}
    stages_zh = les_zh.get("stages") or {}
    exams_zh = les_zh.get("exams") or {}
    exam_items_zh = les_zh.get("examItems") or {}

    for unit in manifest.get("units") or []:
        uid = unit["id"]
        if not (units_zh.get(uid) or {}).get("title", "").strip():
            errors.append(f"Missing unit title translation: {uid}")
        for lesson in unit.get("lessons") or []:
            lid = lesson["id"]
            if not (lessons_zh.get(lid) or {}).get("title", "").strip():
                errors.append(f"Missing lesson title translation: {lid}")
            for stage in lesson.get("stages") or []:
                sid = stage["id"]
                ov = stages_zh.get(sid) or {}
                for field in ("title", "prompt", "why"):
                    if stage.get(field) and not str(ov.get(field) or "").strip():
                        errors.append(f"Missing stage.{field} translation: {sid}")
                params = stage.get("params") or {}
                if params.get("caption") and not str(ov.get("caption") or "").strip():
                    errors.append(f"Missing stage.caption translation: {sid}")
                if params.get("panels"):
                    zh_panels = ov.get("panels") or []
                    if len(zh_panels) != len(params["panels"]) or any(not str(x).strip() for x in zh_panels):
                        errors.append(f"Missing/mismatched stage.panels translation: {sid}")
                if params.get("hotspots"):
                    zh_spots = ov.get("hotspots") or {}
                    for spot in params["hotspots"]:
                        if spot.get("label") and not str(zh_spots.get(spot["id"]) or "").strip():
                            errors.append(f"Missing hotspot translation: {sid}.{spot['id']}")
                if params.get("options"):
                    non_letter = [o for o in params["options"] if o not in ("A", "B", "C", "D")]
                    if non_letter:
                        zh_opts = ov.get("options") or []
                        if not isinstance(zh_opts, list) or len(zh_opts) != len(params["options"]) or any(not str(x).strip() for x in zh_opts):
                            errors.append(f"Missing/mismatched stage.options translation: {sid}")
                if params.get("rack"):
                    zh_rack = ov.get("rack") or {}
                    for piece in params["rack"]:
                        if piece.get("label") and not str(zh_rack.get(piece["id"]) or "").strip():
                            errors.append(f"Missing rack piece translation: {sid}.{piece['id']}")
        exam = unit.get("exam")
        if exam:
            eid = exam["id"]
            ex_ov = exams_zh.get(eid) or {}
            if not str(ex_ov.get("title") or "").strip():
                errors.append(f"Missing exam title translation: {eid}")
            zh_issues = ex_ov.get("issues") or {}
            for iss in exam.get("issues") or []:
                if not str(zh_issues.get(iss) or "").strip():
                    errors.append(f"Missing exam issue translation: {eid} -> {iss!r}")
            for item in exam.get("items") or []:
                iid = item["id"]
                item_ov = exam_items_zh.get(iid) or {}
                for forbidden in FORBIDDEN_EXAM_ITEM_KEYS:
                    if forbidden in item_ov:
                        errors.append(f"Exam answer key '{forbidden}' leaked into lessons/zh-Hant.json: {iid}")
                if not str(item_ov.get("prompt") or "").strip():
                    errors.append(f"Missing exam item prompt translation: {iid}")
                zh_fixes = item_ov.get("fixes") or {}
                for fx in item.get("fixes") or []:
                    if not str(zh_fixes.get(fx) or "").strip():
                        errors.append(f"Missing exam fix translation: {iid} -> {fx!r}")
                if not str(exam_keys_zh.get(iid) or "").strip():
                    errors.append(f"Missing server-only exam why translation: {iid}")

    if manifest.get("placement"):
        if not str((les_zh.get("placement") or {}).get("prompt") or "").strip():
            errors.append("Missing placement prompt translation")

    return errors


def main() -> int:
    errors = validate_catalogs()
    if errors:
        for err in errors:
            print(f"ERROR: {err}", file=sys.stderr)
        print(f"Found {len(errors)} localization issue(s).", file=sys.stderr)
        return 1
    print("OK: zh-Hant catalogs cover 100% of lessons, stylist lines, ranks, earn table, starter steps, fallback themes, and Practice Clash datasets.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
