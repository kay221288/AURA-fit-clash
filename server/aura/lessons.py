"""Style School: lessons and unit exams, served from a manifest (no lesson content lives in SQL).

Layout, under ``Settings.lessons_dir``::

    manifest.json      {"units": [{"id": "u1", "title": "Color", "lessons": [...], "exam": {...}}]}
    images/<file>      900x1200 webp, served at ``/lessons/<file>``

A lesson is a card plus questions (``pick``, ``spot``, ``fix`` or ``term``); an exam is
items where the player names the issue and picks the fix. An IMAGE is a photo
``{"file": "u1-l1-q1.webp"}`` or colours drawn in code ``{"swatches": ["#1d1d1d"], "weights": [60]}``.

Build it from a CSV and a folder of photos: ``python -m aura.lessons build SRC_DIR``,
where SRC_DIR holds ``questions.csv`` and ``photos/``. The CSV columns are
``unit,unit_title,lesson,lesson_title,qid,type,prompt,image_1,image_2,options,answer,rule,why,
fix_answer,card_title,card_body,card_swatches`` and an optional ``issues``. ``options`` and
``card_swatches`` are ``|`` separated; an image cell is a photo file name or
``swatch:#hex|#hex@60|30|10``. A row of type ``exam`` is an exam item: ``qid`` is its id,
``options`` the fixes, ``answer`` the issue, ``fix_answer`` the right fix, and ``issues``
(on the unit's first exam row) lists the issues to choose from.

The server never trusts the player's score: ``grade_lesson`` and ``grade_exam`` check the
answers again before ``aura_grant_lesson`` pays.
"""

from __future__ import annotations

import argparse
import copy
import csv
import json
import re
import sys
from collections.abc import Iterable, Mapping
from functools import lru_cache
from pathlib import Path
from typing import Any

from . import rules

UNIT_RE = re.compile(r"^u\d+$")
LESSON_RE = re.compile(r"^u\d+-l\d+$")
QUESTION_RE = re.compile(r"^u\d+-l\d+-q\d+$")
EXAM_RE = re.compile(r"^u\d+-exam$")
ITEM_RE = re.compile(r"^u\d+-x\d+$")
HEX_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
FILE_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")
QUESTION_TYPES = ("pick", "spot", "fix", "term")
WHY_MAX = 160
MAX_IMAGES = 4
EMPTY: dict[str, Any] = {"units": []}


class Invalid(ValueError):
    """One field of the manifest is wrong; the message says which."""


# -- validation -------------------------------------------------------------


def _text(value: Any, name: str, limit: int = 200) -> str:
    if not isinstance(value, str) or not value.strip():
        raise Invalid(f"{name} must be a non-empty string")
    if len(value) > limit:
        raise Invalid(f"{name} is longer than {limit} characters")
    return value.strip()


def _hexes(value: Any, name: str) -> list[str]:
    if not isinstance(value, list) or not value or len(value) > 12:
        raise Invalid(f"{name} must be a list of colours")
    if not all(isinstance(color, str) and HEX_RE.match(color) for color in value):
        raise Invalid(f"{name} must be #rrggbb colours")
    return list(value)


def _image(value: Any, name: str) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise Invalid(f"{name} must be an object")
    if "file" in value:
        file = value["file"]
        if not isinstance(file, str) or not FILE_RE.match(file):
            raise Invalid(f"{name}.file is not a plain file name")
        return {"file": file}
    swatches = _hexes(value.get("swatches"), f"{name}.swatches")
    image: dict[str, Any] = {"swatches": swatches}
    if value.get("weights") is not None:
        weights = value["weights"]
        if (
            not isinstance(weights, list)
            or len(weights) != len(swatches)
            or not all(isinstance(w, int) and not isinstance(w, bool) and w > 0 for w in weights)
        ):
            raise Invalid(f"{name}.weights must be positive whole numbers, one per swatch")
        image["weights"] = list(weights)
    return image


def _choices(value: Any, name: str) -> list[str]:
    if not isinstance(value, list) or len(value) < 2 or len(value) > 6:
        raise Invalid(f"{name} must list 2 to 6 choices")
    choices = [_text(choice, name, 80) for choice in value]
    if len(set(choices)) != len(choices):
        raise Invalid(f"{name} repeats a choice")
    return choices


def _question(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict):
        raise Invalid("must be an object")
    if not isinstance(raw.get("id"), str) or not QUESTION_RE.match(raw["id"]):
        raise Invalid("id must look like u1-l1-q1")
    if raw.get("type") not in QUESTION_TYPES:
        raise Invalid(f"type must be one of {', '.join(QUESTION_TYPES)}")
    images = raw.get("images", [])
    if not isinstance(images, list) or len(images) > MAX_IMAGES:
        raise Invalid(f"images must be a list of at most {MAX_IMAGES}")
    options = _choices(raw.get("options"), "options")
    if raw.get("answer") not in options:
        raise Invalid("answer is not one of the options")
    if raw.get("rule") not in rules.RULE_TAGS:
        raise Invalid(f"rule must be one of {', '.join(rules.RULE_TAGS)}")
    return {
        "id": raw["id"],
        "type": raw["type"],
        "prompt": _text(raw.get("prompt"), "prompt"),
        "images": [_image(image, f"images[{index}]") for index, image in enumerate(images)],
        "options": options,
        "answer": raw["answer"],
        "rule": raw["rule"],
        "why": _text(raw.get("why"), "why", WHY_MAX),
    }


def _item(raw: Any, issues: list[str]) -> dict[str, Any]:
    if not isinstance(raw, dict):
        raise Invalid("must be an object")
    if not isinstance(raw.get("id"), str) or not ITEM_RE.match(raw["id"]):
        raise Invalid("id must look like u1-x1")
    if raw.get("issue") not in issues:
        raise Invalid("issue is not one of the exam's issues")
    fixes = _choices(raw.get("fixes"), "fixes")
    if raw.get("fix") not in fixes:
        raise Invalid("fix is not one of the fixes")
    prompt = raw.get("prompt")
    return {
        "id": raw["id"],
        # optional: a dress code or context line shown above the outfit ("Dress code: job interview")
        "prompt": prompt.strip()[:120] if isinstance(prompt, str) and prompt.strip() else "Judge this fit",
        "image": _image(raw.get("image"), "image"),
        "issue": raw["issue"],
        "fixes": fixes,
        "fix": raw["fix"],
        "why": _text(raw.get("why"), "why", WHY_MAX),
    }


def _card(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict):
        raise Invalid("card must be an object")
    card = {"title": _text(raw.get("title"), "card title"), "body": _text(raw.get("body"), "card body", 600)}
    if raw.get("swatches"):
        card["swatches"] = _hexes(raw["swatches"], "card swatches")
    return card


def _photos_exist(images: Iterable[Mapping[str, Any]], images_dir: Path | None) -> bool:
    """True when every photo among ``images`` is a file in ``images_dir``."""
    files = [image["file"] for image in images if "file" in image]
    return not files or (images_dir is not None and all((images_dir / file).is_file() for file in files))


def validate(data: Any, images_dir: Path | None) -> tuple[dict[str, Any], list[str]]:
    """Return ``(clean manifest, errors)``. Invalid questions and items are dropped, never raised.

    Each error starts with the id it is about (``u1-l1-q2: answer is not ...``). A lesson is
    ``ready`` when it keeps at least one question and all its photos are on disk; an exam
    likewise with at least one item.
    """
    errors: list[str] = []
    seen: set[str] = set()

    def claim(ident: str, what: str) -> bool:
        if ident in seen:
            errors.append(f"{ident}: duplicate {what} id")
            return False
        seen.add(ident)
        return True

    def attempt(ident: Any, build, *args):
        try:
            return build(*args)
        except Invalid as exc:
            errors.append(f"{ident}: {exc}")
            return None

    units_raw = data.get("units") if isinstance(data, dict) else None
    if not isinstance(units_raw, list):
        return copy.deepcopy(EMPTY), ['manifest: expected {"units": [...]}']
    units = []
    for unit_raw in units_raw:
        unit_id = unit_raw.get("id") if isinstance(unit_raw, dict) else None
        if not isinstance(unit_id, str) or not UNIT_RE.match(unit_id):
            errors.append(f"{unit_id}: unit id must look like u1")
            continue
        title = attempt(unit_id, _text, unit_raw.get("title"), "title", 80)
        if title is None or not claim(unit_id, "unit"):
            continue
        lessons = []
        lessons_raw = unit_raw.get("lessons")
        for lesson_raw in lessons_raw if isinstance(lessons_raw, list) else []:
            lesson_id = lesson_raw.get("id") if isinstance(lesson_raw, dict) else None
            if not isinstance(lesson_id, str) or not LESSON_RE.match(lesson_id):
                errors.append(f"{lesson_id}: lesson id must look like u1-l1")
                continue
            lesson_title = attempt(lesson_id, _text, lesson_raw.get("title"), "title", 80)
            if lesson_title is None or not claim(lesson_id, "lesson"):
                continue
            lesson: dict[str, Any] = {"id": lesson_id, "title": lesson_title}
            if lesson_raw.get("card") is not None:
                card = attempt(lesson_id, _card, lesson_raw["card"])
                if card:
                    lesson["card"] = card
            questions = []
            questions_raw = lesson_raw.get("questions")
            for question_raw in questions_raw if isinstance(questions_raw, list) else []:
                qid = question_raw.get("id") if isinstance(question_raw, dict) else None
                question = attempt(qid, _question, question_raw)
                if question and claim(question["id"], "question"):
                    questions.append(question)
            lesson["questions"] = questions
            lesson["ready"] = bool(questions) and _photos_exist(
                (image for question in questions for image in question["images"]), images_dir
            )
            lessons.append(lesson)
        unit: dict[str, Any] = {"id": unit_id, "title": title, "lessons": lessons}
        exam_raw = unit_raw.get("exam")
        if isinstance(exam_raw, dict):
            exam_id = exam_raw.get("id")
            exam_title = attempt(exam_id, _text, exam_raw.get("title"), "title", 80)
            issues = attempt(exam_id, _choices, exam_raw.get("issues"), "issues")
            if not isinstance(exam_id, str) or not EXAM_RE.match(exam_id):
                errors.append(f"{exam_id}: exam id must look like u1-exam")
            elif exam_title and issues and claim(exam_id, "exam"):
                items = []
                items_raw = exam_raw.get("items")
                for item_raw in items_raw if isinstance(items_raw, list) else []:
                    item_id = item_raw.get("id") if isinstance(item_raw, dict) else None
                    item = attempt(item_id, _item, item_raw, issues)
                    if item and claim(item["id"], "exam item"):
                        items.append(item)
                unit["exam"] = {
                    "id": exam_id,
                    "title": exam_title,
                    "issues": issues,
                    "items": items,
                    "ready": bool(items) and _photos_exist((item["image"] for item in items), images_dir),
                }
        elif exam_raw is not None:
            errors.append(f"{unit_id}: exam must be an object")
        units.append(unit)
    return {"units": units}, errors


# -- loading ----------------------------------------------------------------


@lru_cache(maxsize=4)
def _read_manifest(path: str) -> str:
    """The validated manifest as JSON text (cached, so the file is read once)."""
    try:
        data = json.loads(Path(path).read_text())
    except (OSError, ValueError):
        return json.dumps(EMPTY)
    clean, _errors = validate(data, Path(path).parent / "images")
    return json.dumps(clean)


def load_manifest(path: Path | None = None) -> dict[str, Any]:
    """The validated manifest, cached. A missing or invalid file gives ``{"units": []}``."""
    if path is None:
        from .config import get_settings

        path = get_settings().lessons_dir / "manifest.json"
    return json.loads(_read_manifest(str(path)))


EXAM_KEY = ("issue", "fix", "why")


def _public_image(image: Mapping[str, Any]) -> dict[str, Any]:
    return {"url": f"/lessons/{image['file']}"} if "file" in image else dict(image)


def public_manifest(manifest: Mapping[str, Any]) -> dict[str, Any]:
    """What ``GET /api/lessons`` returns. Lesson answers are included (the client checks each tap
    at once); an exam's are not, since passing it unlocks creating clashes.

    Photos become ``{"url": "/lessons/<file>"}``. A lesson or exam that is not ready keeps only
    its id and title, with no questions.
    """
    units = []
    for unit in manifest.get("units", []):
        lessons = []
        for lesson in unit.get("lessons", []):
            if not lesson.get("ready"):
                lessons.append({"id": lesson["id"], "title": lesson["title"], "ready": False})
                continue
            entry = {key: lesson[key] for key in ("id", "title", "card") if key in lesson}
            entry["ready"] = True
            entry["questions"] = [
                {**question, "images": [_public_image(image) for image in question["images"]]}
                for question in lesson["questions"]
            ]
            lessons.append(entry)
        out: dict[str, Any] = {"id": unit["id"], "title": unit["title"], "lessons": lessons}
        exam = unit.get("exam")
        if exam and exam.get("ready"):
            # the exam's key (issue, fix, why) stays here: grade_exam hands it back with the results
            items = [
                {**{key: value for key, value in item.items() if key not in EXAM_KEY}, "image": _public_image(item["image"])}
                for item in exam["items"]
            ]
            out["exam"] = {**exam, "items": items}
        elif exam:
            out["exam"] = {"id": exam["id"], "title": exam["title"], "ready": False}
        units.append(out)
    return {"units": units}


# -- grading ----------------------------------------------------------------


def grade_lesson(lesson: Mapping[str, Any], answers: Mapping[str, str]) -> dict[str, Any]:
    """Count the right final answers. ``complete`` means every question is answered correctly.

    The client re-queues wrong answers until they are right, so a finished lesson sends
    all-correct final answers.
    """
    questions = lesson.get("questions", [])
    correct = sum(1 for question in questions if answers.get(question["id"]) == question["answer"])
    return {"total": len(questions), "correct": correct, "complete": bool(questions) and correct == len(questions)}


def grade_exam(exam: Mapping[str, Any], answers: Mapping[str, Mapping[str, str]]) -> dict[str, Any]:
    """Grade each item on its issue and its fix; an item counts only when both are right.

    Each result carries the item's key (issue, fix, why), which the public manifest leaves out.
    """
    results = []
    for item in exam.get("items", []):
        given = answers.get(item["id"])
        given = given if isinstance(given, Mapping) else {}
        issue_ok = given.get("issue") == item["issue"]
        fix_ok = given.get("fix") == item["fix"]
        results.append(
            {"id": item["id"], "issueOk": issue_ok, "fixOk": fix_ok, "ok": issue_ok and fix_ok,
             "issue": item["issue"], "fix": item["fix"], "why": item["why"]}
        )
    correct = sum(1 for result in results if result["ok"])
    total = len(results)
    return {
        "results": results,
        "correct": correct,
        "total": total,
        "passed": total > 0 and correct >= min(rules.EXAM_PASS, total),
    }


# -- progress ---------------------------------------------------------------


def school_progress(manifest: Mapping[str, Any], paid_refs: Iterable[str]) -> dict[str, Any]:
    """Where the player is: done lessons, unlocked and passed exams, the next step, the judge badge.

    ``lesson:<lesson id>`` in the ledger means a lesson is done, ``exam:<unit id>`` a passed exam.
    """
    paid = set(paid_refs)
    units = []
    next_exam: str | None = None
    current: str | None = None
    done_count = 0
    judge = False
    for unit in manifest.get("units", []):
        lessons = []
        for lesson in unit.get("lessons", []):
            done = f"lesson:{lesson['id']}" in paid
            done_count += done
            ready = bool(lesson.get("ready"))
            lessons.append({"id": lesson["id"], "title": lesson["title"], "ready": ready, "done": done})
            if current is None and ready and not done:
                current = lesson["id"]
        ready_lessons = [lesson for lesson in lessons if lesson["ready"]]
        exam = None
        if unit.get("exam"):
            passed = f"exam:{unit['id']}" in paid
            judge = judge or passed
            unlocked = bool(ready_lessons) and all(lesson["done"] for lesson in ready_lessons)
            exam = {"id": unit["exam"]["id"], "ready": bool(unit["exam"].get("ready")), "unlocked": unlocked, "passed": passed}
            if next_exam is None and exam["ready"] and unlocked and not passed:
                next_exam = exam["id"]
        units.append({"id": unit["id"], "title": unit["title"], "lessons": lessons, "exam": exam})
    return {"units": units, "current": current or next_exam, "judge": judge, "lessonsDone": done_count}


# -- build ------------------------------------------------------------------

CSV_COLUMNS = (
    "unit,unit_title,lesson,lesson_title,qid,type,prompt,image_1,image_2,options,answer,rule,why,"
    "fix_answer,card_title,card_body,card_swatches"
).split(",")


def _split(cell: str) -> list[str]:
    return [part.strip() for part in cell.split("|") if part.strip()]


def _image_cell(cell: str, qid: str, suffix: str, photos: Path, images: Path) -> dict[str, Any] | None:
    """Turn an image cell into an IMAGE, encoding a photo. Raises ``Invalid`` when it cannot."""
    cell = cell.strip()
    if not cell:
        return None
    if cell.startswith("swatch:"):
        colors, _, weights = cell[len("swatch:"):].partition("@")
        image: dict[str, Any] = {"swatches": _split(colors)}
        if weights:
            try:
                image["weights"] = [int(weight) for weight in _split(weights)]
            except ValueError as exc:
                raise Invalid(f"swatch weights must be whole numbers: {cell}") from exc
        return image
    source = photos / cell
    if not source.is_file():
        raise Invalid(f"photo {cell} is not in {photos}")
    from .practice import encode_look  # here, not at the top: practice imports state, which imports this module

    name = f"{qid}{suffix}.webp"
    try:
        (images / name).write_bytes(encode_look(source))
    except Exception as exc:  # an unreadable image is a content error, not a crash
        raise Invalid(f"photo {cell} could not be read: {exc}") from exc
    return {"file": name}


def build(src: Path, out: Path) -> tuple[dict[str, Any], list[str]]:
    """Read ``src/questions.csv`` and ``src/photos``, write ``out/images`` and ``out/manifest.json``.

    Returns ``(manifest, errors)``; each error starts with ``row N`` (the CSV row, header is 1).
    """
    errors: list[str] = []
    images = out / "images"
    images.mkdir(parents=True, exist_ok=True)
    rows_by_id: dict[str, int] = {}
    units: dict[str, dict[str, Any]] = {}
    lessons: dict[str, dict[str, Any]] = {}
    exams: dict[str, dict[str, Any]] = {}
    try:
        handle = (src / "questions.csv").open(newline="", encoding="utf-8-sig")
    except OSError as exc:
        return copy.deepcopy(EMPTY), [f"row 0: cannot read questions.csv: {exc}"]
    with handle:
        reader = csv.DictReader(handle)
        missing = [column for column in CSV_COLUMNS if column not in (reader.fieldnames or [])]
        if missing:
            return copy.deepcopy(EMPTY), [f"row 1: missing columns {', '.join(missing)}"]
        for number, raw in enumerate(reader, start=2):
            row = {key: (value or "").strip() for key, value in raw.items() if key}
            unit_id, qid = row["unit"], row["qid"]
            if not unit_id or not qid:
                errors.append(f"row {number}: unit and qid are required")
                continue
            rows_by_id.setdefault(qid, number)
            unit = units.setdefault(unit_id, {"id": unit_id, "title": row["unit_title"], "lessons": []})
            unit["title"] = unit["title"] or row["unit_title"]
            try:
                first = _image_cell(row["image_1"], qid, "", src / "photos", images)
                second = _image_cell(row["image_2"], qid, "-b", src / "photos", images)
            except Invalid as exc:
                errors.append(f"row {number}: {qid}: {exc}")
                continue
            pictures = [image for image in (first, second) if image]
            if row["type"] == "exam":
                exam = exams.setdefault(unit_id, {"id": f"{unit_id}-exam", "title": "", "issues": [], "items": []})
                exam["title"] = exam["title"] or row["lesson_title"] or f"{unit['title']} exam"
                exam["issues"] = exam["issues"] or _split(row.get("issues", ""))
                exam["items"].append(
                    {"id": qid, "prompt": row.get("prompt", ""), "image": pictures[0] if pictures else None, "issue": row["answer"],
                     "fixes": _split(row["options"]), "fix": row["fix_answer"], "why": row["why"]}
                )
                continue
            lesson = lessons.get(row["lesson"])
            if lesson is None:
                lesson = lessons[row["lesson"]] = {"id": row["lesson"], "title": row["lesson_title"], "questions": []}
                unit["lessons"].append(lesson)
            if (row["card_title"] or row["card_body"]) and "card" not in lesson:
                lesson["card"] = {
                    "title": row["card_title"], "body": row["card_body"], "swatches": _split(row["card_swatches"])
                }
            lesson["questions"].append(
                {"id": qid, "type": row["type"], "prompt": row["prompt"], "images": pictures,
                 "options": _split(row["options"]), "answer": row["answer"], "rule": row["rule"], "why": row["why"]}
            )
    for unit_id, exam in exams.items():
        units[unit_id]["exam"] = exam
    manifest, problems = validate({"units": list(units.values())}, images)
    for problem in problems:
        where = rows_by_id.get(problem.split(":", 1)[0])
        errors.append(f"row {where}: {problem}" if where else f"manifest: {problem}")
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    return manifest, errors


def main(argv: list[str] | None = None) -> int:
    """Entry point for the ``aura-lessons`` command."""
    parser = argparse.ArgumentParser(prog="aura-lessons", description=__doc__.splitlines()[0])
    sub = parser.add_subparsers(dest="command", required=True)
    cmd = sub.add_parser("build", help="turn questions.csv and photos/ into the manifest and images")
    cmd.add_argument("src", help="folder holding questions.csv and photos/")
    cmd.add_argument("--out", help="lessons directory (default: AURA_LESSONS_DIR)")
    args = parser.parse_args(argv)
    if args.out:
        out = Path(args.out)
    else:
        from .config import get_settings

        out = get_settings().lessons_dir
    manifest, errors = build(Path(args.src), out)
    for error in errors:
        print(error, file=sys.stderr)
    count = sum(len(unit["lessons"]) for unit in manifest["units"])
    print(f"wrote {len(manifest['units'])} units and {count} lessons to {out}")
    return 1 if errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
