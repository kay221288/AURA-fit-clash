"""Style Academy: chapters of 3-stage lessons and chapter exams, served from a manifest.

No lesson content lives in SQL. Layout, under ``Settings.lessons_dir``::

    manifest.json      {"units": [CHAPTER, ...]}
    images/<file>      900x1200 webp photos, served at ``/lessons/<file>``

A CHAPTER is ``{"id": "c1", "no": 1, "title", "lessons": [LESSON], "exam": EXAM?}``.

A LESSON is ``{"id": "c1-l1", "title", "plate": {"no": "I.1", "title", "caption"}, "stages": [STAGE]}``.

A STAGE is ``{"id", "kind", "mechanic", "prompt", "rule", "why", "params", "answer"}``:

- ``kind`` is ``concept``, ``diagnostic`` or ``transfer``.
- ``mechanic`` is one of:

  - ``concept``: the editorial plate, with ``params`` ``{art, caption}`` and no answer.
  - ``choice``: ``params`` ``{type: pick|list, images, options}``. The answer is an option.
  - ``loupe``: ``params`` ``{looks: [IMAGE, IMAGE], hotspots: [{id, x, y, r, label}]}`` (0-1
    coordinates on look A). The answer is a hotspot id.
  - ``slider``: ``params`` ``{control, min, max, step, start, tolerance, frames: [IMAGE]}``.
    The answer is the target number; anything within ``tolerance`` is right.
  - ``autopsy``: ``params`` ``{card: IMAGE, tag, rack: [{id, label, thumb, after}]}``. The answer
    is a rack id.

An EXAM is ``{"id": "c1-exam", "title", "issues", "items": [{id, prompt, image, issue, fixes, fix,
why}]}``. The player names each look's issue and picks its fix.

An IMAGE is one of:

- a photo, ``{"file": "c2-l1-q4.webp"}``;
- colours drawn in code, ``{"swatches": [...], "weights": [...]}``;
- an SVG drawn by ``figures``, ``{"svg": "<svg ...>"}``.

Build everything with ``python -m aura.lessons build lessons/src``. Each ``chapter-N/`` folder holds
a ``chapter.toml`` (lessons drawn with ``figures``, plus the exam) and optionally a
``questions.csv`` (choice lessons and exam rows, see ``CSV_COLUMNS``) with ``photos/``.

The server never trusts the player's score. ``grade_lesson`` and ``grade_exam`` check the
answers again before ``aura_grant_lesson`` pays, and that function allows ``rules.LESSONS_PER_DAY``
new lessons a day after Chapter I.
"""

from __future__ import annotations

import argparse
import copy
import csv
import gzip
import hashlib
import json
import math
import os
import re
import sys
import tomllib
from collections.abc import Iterable, Mapping
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from pathlib import Path
from typing import Any

from . import figures, rules

UNIT_RE = re.compile(r"^c\d+$")
LESSON_RE = re.compile(r"^c\d+-l\d+$")
STAGE_RE = re.compile(r"^c\d+-l\d+-[sq]\d+$")
EXAM_RE = re.compile(r"^c\d+-exam$")
ITEM_RE = re.compile(r"^c\d+-x\d+$")
SLUG_RE = re.compile(r"^[a-z][a-z0-9-]{0,39}$")
HEX_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
FILE_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")
SVG_BANNED = re.compile(r"<script|<foreignobject|\son[a-z]+\s*=|href|javascript:|<iframe|<use\b|url\(", re.IGNORECASE)
STAGE_KINDS = ("concept", "diagnostic", "transfer")
MECHANICS = ("concept", "choice", "loupe", "slider", "autopsy")
CHOICE_TYPES = ("pick", "list")
SLIDER_CONTROLS = ("tuck", "rise", "jacket", "hem")
WHY_MAX = 160
MAX_IMAGES = 4
MAX_FRAMES = 41
SVG_MAX = 24_000
ROMAN = ("", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X")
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


def _number(value: Any, name: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise Invalid(f"{name} must be a number")
    return float(value)


def _hexes(value: Any, name: str) -> list[str]:
    if not isinstance(value, list) or not value or len(value) > 12:
        raise Invalid(f"{name} must be a list of colours")
    if not all(isinstance(color, str) and HEX_RE.match(color) for color in value):
        raise Invalid(f"{name} must be #rrggbb colours")
    return list(value)


def _svg(value: Any, name: str) -> str:
    """Drawn art is the build's own output, but it is inlined, so check it is inert SVG."""
    if not isinstance(value, str) or not value.startswith("<svg ") or not value.endswith("</svg>"):
        raise Invalid(f"{name} must be an <svg> element")
    if len(value) > SVG_MAX:
        raise Invalid(f"{name} is larger than {SVG_MAX} characters")
    if SVG_BANNED.search(value):
        raise Invalid(f"{name} has scripts, links or handlers")
    return value


def _image(value: Any, name: str) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise Invalid(f"{name} must be an object")
    if "file" in value:
        file = value["file"]
        if not isinstance(file, str) or not FILE_RE.match(file):
            raise Invalid(f"{name}.file is not a plain file name")
        return {"file": file}
    if "svg" in value:
        return {"svg": _svg(value["svg"], f"{name}.svg")}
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


def _choices(value: Any, name: str, low: int = 2, high: int = 6) -> list[str]:
    if not isinstance(value, list) or len(value) < low or len(value) > high:
        raise Invalid(f"{name} must list {low} to {high} choices")
    choices = [_text(choice, name, 80) for choice in value]
    if len(set(choices)) != len(choices):
        raise Invalid(f"{name} repeats a choice")
    return choices


def _params_choice(params: Mapping[str, Any]) -> dict[str, Any]:
    kind = params.get("type", "list")
    if kind not in CHOICE_TYPES:
        raise Invalid(f"type must be one of {', '.join(CHOICE_TYPES)}")
    images = params.get("images", [])
    if not isinstance(images, list) or len(images) > MAX_IMAGES:
        raise Invalid(f"images must be a list of at most {MAX_IMAGES}")
    options = _choices(params.get("options"), "options", 2, 4 if kind == "pick" else 6)
    if kind == "pick" and len(images) != len(options):
        raise Invalid("a pick needs one image per option")
    return {"type": kind, "images": [_image(image, f"images[{i}]") for i, image in enumerate(images)], "options": options}


# Each hotspot is a tap target of at least 44px. On a 390px phone a loupe look is about 170x227px,
# so two spots need their centres 22px apart on one axis, or one centre sits inside the other's target.
SPOT_GAP_X = 0.13
SPOT_GAP_Y = 0.097


def _params_loupe(params: Mapping[str, Any]) -> dict[str, Any]:
    looks = params.get("looks")
    if not isinstance(looks, list) or len(looks) != 2:
        raise Invalid("a loupe compares exactly 2 looks")
    hotspots_raw = params.get("hotspots")
    if not isinstance(hotspots_raw, list) or not 2 <= len(hotspots_raw) <= 6:
        raise Invalid("a loupe needs 2 to 6 hotspots")
    hotspots = []
    for index, spot in enumerate(hotspots_raw):
        if not isinstance(spot, dict) or not isinstance(spot.get("id"), str) or not SLUG_RE.match(spot["id"]):
            raise Invalid(f"hotspots[{index}].id must be a short slug")
        x, y, r = (_number(spot.get(key), f"hotspots[{index}].{key}") for key in ("x", "y", "r"))
        if not (0 <= x <= 1 and 0 <= y <= 1 and 0.02 <= r <= 0.2):
            raise Invalid(f"hotspots[{index}] must sit inside the look (x, y 0-1; r 0.02-0.2)")
        hotspots.append({"id": spot["id"], "x": x, "y": y, "r": r, "label": _text(spot.get("label"), f"hotspots[{index}].label", 40)})
    ids = [spot["id"] for spot in hotspots]
    if len(set(ids)) != len(ids):
        raise Invalid("hotspots repeat an id")
    for index, one in enumerate(hotspots):
        for other in hotspots[index + 1:]:
            if abs(one["x"] - other["x"]) < SPOT_GAP_X and abs(one["y"] - other["y"]) < SPOT_GAP_Y:
                raise Invalid(f"hotspots {one['id']} and {other['id']} overlap: a tap on one would hit the other")
    return {"looks": [_image(look, f"looks[{i}]") for i, look in enumerate(looks)], "hotspots": hotspots}


def _params_slider(params: Mapping[str, Any]) -> dict[str, Any]:
    control = params.get("control")
    if control not in SLIDER_CONTROLS:
        raise Invalid(f"control must be one of {', '.join(SLIDER_CONTROLS)}")
    low, high, step, start, tolerance = (
        _number(params.get(key), key) for key in ("min", "max", "step", "start", "tolerance")
    )
    if not (low < high and step > 0 and low <= start <= high and 0 <= tolerance < high - low):
        raise Invalid("slider needs min < max, a positive step, start inside, and a small tolerance")
    count = round((high - low) / step) + 1
    if abs(low + (count - 1) * step - high) > 1e-6 or count > MAX_FRAMES:
        raise Invalid(f"slider steps must land on max, with at most {MAX_FRAMES} positions")
    frames = params.get("frames")
    if not isinstance(frames, list) or len(frames) != count:
        raise Invalid("slider needs one frame per position")
    return {
        "control": control, "min": low, "max": high, "step": step, "start": start, "tolerance": tolerance,
        "frames": [_image(frame, f"frames[{i}]") for i, frame in enumerate(frames)],
    }


def _params_autopsy(params: Mapping[str, Any]) -> dict[str, Any]:
    if params.get("tag") not in rules.CRITIQUE_TAGS:
        raise Invalid(f"tag must be one of {', '.join(rules.CRITIQUE_TAGS)}")
    rack_raw = params.get("rack")
    if not isinstance(rack_raw, list) or len(rack_raw) != 3:
        raise Invalid("the rack holds exactly 3 pieces")
    rack = []
    for index, piece in enumerate(rack_raw):
        if not isinstance(piece, dict) or not isinstance(piece.get("id"), str) or not SLUG_RE.match(piece["id"]):
            raise Invalid(f"rack[{index}].id must be a short slug")
        rack.append({
            "id": piece["id"], "label": _text(piece.get("label"), f"rack[{index}].label", 60),
            "thumb": _image(piece.get("thumb"), f"rack[{index}].thumb"), "after": _image(piece.get("after"), f"rack[{index}].after"),
        })
    if len({piece["id"] for piece in rack}) != 3:
        raise Invalid("rack repeats an id")
    return {"card": _image(params.get("card"), "card"), "tag": params["tag"], "rack": rack}


def _panels(value: Any) -> list[dict[str, Any]]:
    """A photo plate: up to 5 pictures side by side, each with an optional label and tick or cross."""
    if not isinstance(value, list) or not 1 <= len(value) <= 5:
        raise Invalid("a plate has 1 to 5 panels")
    panels = []
    for index, raw in enumerate(value):
        if not isinstance(raw, dict):
            raise Invalid(f"panels[{index}] must be an object")
        panel: dict[str, Any] = {"image": _image(raw.get("image"), f"panels[{index}].image")}
        if raw.get("label"):
            panel["label"] = _text(raw["label"], f"panels[{index}].label", 40)
        if raw.get("mark") is not None:
            if raw["mark"] not in ("yes", "no"):
                raise Invalid(f"panels[{index}].mark must be yes or no")
            panel["mark"] = raw["mark"]
        panels.append(panel)
    return panels


def _stage(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict):
        raise Invalid("must be an object")
    if not isinstance(raw.get("id"), str) or not STAGE_RE.match(raw["id"]):
        raise Invalid("id must look like c1-l1-s1")
    mechanic = raw.get("mechanic")
    if mechanic not in MECHANICS:
        raise Invalid(f"mechanic must be one of {', '.join(MECHANICS)}")
    kind = raw.get("kind", "concept" if mechanic == "concept" else "diagnostic")
    if kind not in STAGE_KINDS or (kind == "concept") != (mechanic == "concept"):
        raise Invalid("kind must be concept for the plate, and diagnostic or transfer otherwise")
    params = raw.get("params") or {}
    if not isinstance(params, dict):
        raise Invalid("params must be an object")
    stage: dict[str, Any] = {"id": raw["id"], "kind": kind, "mechanic": mechanic}
    if raw.get("rule") not in rules.RULE_TAGS:
        raise Invalid(f"rule must be one of {', '.join(rules.RULE_TAGS)}")
    stage["rule"] = raw["rule"]
    if mechanic == "concept":
        stage["title"] = _text(raw.get("title"), "title", 80)
        stage["params"] = {"caption": _text(params.get("caption"), "caption", 600)}
        if params.get("art") is not None:
            stage["params"]["art"] = _image(params["art"], "art")
        if params.get("panels") is not None:
            stage["params"]["panels"] = _panels(params["panels"])
        return stage
    stage["prompt"] = _text(raw.get("prompt"), "prompt")
    stage["why"] = _text(raw.get("why"), "why", WHY_MAX)
    answer = raw.get("answer")
    if mechanic == "choice":
        stage["params"] = _params_choice(params)
        if answer not in stage["params"]["options"]:
            raise Invalid("answer is not one of the options")
    elif mechanic == "loupe":
        stage["params"] = _params_loupe(params)
        if answer not in {spot["id"] for spot in stage["params"]["hotspots"]}:
            raise Invalid("answer is not one of the hotspots")
    elif mechanic == "slider":
        stage["params"] = _params_slider(params)
        target = _number(answer, "answer")
        slider = stage["params"]
        if not slider["min"] <= target <= slider["max"]:
            raise Invalid("answer is outside the slider")
        if abs(slider["start"] - target) <= slider["tolerance"]:
            raise Invalid("the slider must not start on the answer")
        answer = target
    else:
        stage["params"] = _params_autopsy(params)
        if answer not in {piece["id"] for piece in stage["params"]["rack"]}:
            raise Invalid("answer is not on the rack")
    stage["answer"] = answer
    return stage


def _plate(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict):
        raise Invalid("plate must be an object")
    return {"no": _text(raw.get("no"), "plate no", 8), "title": _text(raw.get("title"), "plate title", 60),
            "caption": _text(raw.get("caption"), "plate caption", 200)}


def _item(raw: Any, issues: list[str]) -> dict[str, Any]:
    if not isinstance(raw, dict):
        raise Invalid("must be an object")
    if not isinstance(raw.get("id"), str) or not ITEM_RE.match(raw["id"]):
        raise Invalid("id must look like c1-x1")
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


def _images_of(stage: Mapping[str, Any]) -> Iterable[Mapping[str, Any]]:
    params = stage.get("params", {})
    yield from params.get("images", [])
    yield from params.get("looks", [])
    yield from params.get("frames", [])
    if params.get("art"):
        yield params["art"]
    for panel in params.get("panels", []):
        yield panel["image"]
    if params.get("card"):
        yield params["card"]
    for piece in params.get("rack", []):
        yield piece["thumb"]
        yield piece["after"]


def _photos_exist(images: Iterable[Mapping[str, Any]], images_dir: Path | None) -> bool:
    """True when every photo among ``images`` is a file in ``images_dir``."""
    files = [image["file"] for image in images if "file" in image]
    return not files or (images_dir is not None and all((images_dir / file).is_file() for file in files))


def validate(data: Any, images_dir: Path | None) -> tuple[dict[str, Any], list[str]]:
    """Return ``(clean manifest, errors)``. Invalid stages and items are dropped, never raised.

    Each error starts with the id it is about (``c1-l1-s2: answer is not ...``). A lesson is
    ``ready`` when it keeps at least one answerable stage and all its photos are on disk; an exam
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
        except (Invalid, figures.LookError) as exc:
            errors.append(f"{ident}: {exc}")
            return None

    units_raw = data.get("units") if isinstance(data, dict) else None
    if not isinstance(units_raw, list):
        return copy.deepcopy(EMPTY), ['manifest: expected {"units": [...]}']
    units = []
    for unit_raw in units_raw:
        unit_id = unit_raw.get("id") if isinstance(unit_raw, dict) else None
        if not isinstance(unit_id, str) or not UNIT_RE.match(unit_id):
            errors.append(f"{unit_id}: chapter id must look like c1")
            continue
        title = attempt(unit_id, _text, unit_raw.get("title"), "title", 80)
        if title is None or not claim(unit_id, "chapter"):
            continue
        lessons = []
        lessons_raw = unit_raw.get("lessons")
        for lesson_raw in lessons_raw if isinstance(lessons_raw, list) else []:
            lesson_id = lesson_raw.get("id") if isinstance(lesson_raw, dict) else None
            if not isinstance(lesson_id, str) or not LESSON_RE.match(lesson_id) or not lesson_id.startswith(unit_id + "-"):
                errors.append(f"{lesson_id}: lesson id must look like {unit_id}-l1")
                continue
            lesson_title = attempt(lesson_id, _text, lesson_raw.get("title"), "title", 80)
            if lesson_title is None or not claim(lesson_id, "lesson"):
                continue
            lesson: dict[str, Any] = {"id": lesson_id, "title": lesson_title}
            if lesson_raw.get("plate") is not None:
                plate = attempt(lesson_id, _plate, lesson_raw["plate"])
                if plate:
                    lesson["plate"] = plate
            stages = []
            stages_raw = lesson_raw.get("stages")
            for stage_raw in stages_raw if isinstance(stages_raw, list) else []:
                sid = stage_raw.get("id") if isinstance(stage_raw, dict) else None
                stage = attempt(sid, _stage, stage_raw)
                if stage and claim(stage["id"], "stage"):
                    stages.append(stage)
            lesson["stages"] = stages
            lesson["ready"] = any(stage["mechanic"] != "concept" for stage in stages) and _photos_exist(
                (image for stage in stages for image in _images_of(stage)), images_dir
            )
            lessons.append(lesson)
        no = unit_raw.get("no")
        unit: dict[str, Any] = {"id": unit_id, "no": no if isinstance(no, int) and 0 < no < len(ROMAN) else int(unit_id[1:]),
                                "title": title, "lessons": lessons}
        exam_raw = unit_raw.get("exam")
        if isinstance(exam_raw, dict):
            exam_id = exam_raw.get("id")
            exam_title = attempt(exam_id, _text, exam_raw.get("title"), "title", 80)
            issues = attempt(exam_id, _choices, exam_raw.get("issues"), "issues")
            if not isinstance(exam_id, str) or exam_id != f"{unit_id}-exam":
                errors.append(f"{exam_id}: exam id must be {unit_id}-exam")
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
    units.sort(key=lambda unit: unit["no"])
    return {"units": units}, errors


# -- loading ----------------------------------------------------------------


@lru_cache(maxsize=8)
def _load_cached_manifest(path: str, mtime_ns: int) -> dict[str, Any]:
    """The validated manifest dict, cached per file path and mtime."""
    del mtime_ns
    try:
        data = json.loads(Path(path).read_text())
    except (OSError, ValueError):
        return copy.deepcopy(EMPTY)
    clean, _errors = validate(data, Path(path).parent / "images")
    return clean


def load_manifest(path: Path | None = None) -> dict[str, Any]:
    """The validated manifest, cached. A missing or invalid file gives ``{"units": []}``."""
    if path is None:
        from .config import get_settings

        path = get_settings().lessons_dir / "manifest.json"
    try:
        mtime_ns = path.stat().st_mtime_ns
    except OSError:
        mtime_ns = -1
    return _load_cached_manifest(str(path), mtime_ns)


_PUBLIC_PAYLOAD_CACHE: tuple[Mapping[str, Any], bytes, bytes, str] | None = None


def public_manifest_payload(manifest: Mapping[str, Any]) -> tuple[bytes, bytes, str]:
    """Pre-serialized ``(json_bytes, gzip_bytes, etag)`` for ``GET /api/lessons``.

    Reuses the last built payload when ``manifest`` is the same cached object,
    avoiding repeated 460 KB JSON encoding and zlib work on every request while
    staying transparent to tests that monkeypatch ``load_manifest``.
    """
    global _PUBLIC_PAYLOAD_CACHE
    cached = _PUBLIC_PAYLOAD_CACHE
    if cached is not None and cached[0] is manifest:
        return cached[1], cached[2], cached[3]
    raw = json.dumps(public_manifest(manifest), separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    gz = gzip.compress(raw, compresslevel=6, mtime=0)
    etag = f'"{hashlib.sha256(raw).hexdigest()[:16]}"'
    _PUBLIC_PAYLOAD_CACHE = (manifest, raw, gz, etag)
    return raw, gz, etag


def find_lesson(manifest: Mapping[str, Any], lesson_id: str) -> dict[str, Any] | None:
    """The ready lesson with this id, or ``None``."""
    return next(
        (lesson for unit in manifest.get("units", []) for lesson in unit.get("lessons", [])
         if lesson["id"] == lesson_id and lesson.get("ready")),
        None,
    )


EXAM_KEY = ("issue", "fix", "why")


def _public_image(image: Mapping[str, Any]) -> dict[str, Any]:
    return {"url": f"/lessons/{image['file']}"} if "file" in image else dict(image)


def _public_params(params: Mapping[str, Any]) -> dict[str, Any]:
    out = dict(params)
    for key in ("images", "looks", "frames"):
        if key in out:
            out[key] = [_public_image(image) for image in out[key]]
    for key in ("art", "card"):
        if key in out:
            out[key] = _public_image(out[key])
    if "panels" in out:
        out["panels"] = [{**panel, "image": _public_image(panel["image"])} for panel in out["panels"]]
    if "rack" in out:
        out["rack"] = [{**piece, "thumb": _public_image(piece["thumb"]), "after": _public_image(piece["after"])} for piece in out["rack"]]
    return out


def public_manifest(manifest: Mapping[str, Any]) -> dict[str, Any]:
    """What ``GET /api/lessons`` returns. Lesson answers are included (the client checks each tap
    at once); an exam's are not, since grade_exam hands them back with the results.

    Photos become ``{"url": "/lessons/<file>"}``. A lesson or exam that is not ready keeps only
    its id and title, with no stages.
    """
    units = []
    for unit in manifest.get("units", []):
        lessons = []
        for lesson in unit.get("lessons", []):
            if not lesson.get("ready"):
                lessons.append({"id": lesson["id"], "title": lesson["title"], "ready": False})
                continue
            entry = {key: lesson[key] for key in ("id", "title", "plate") if key in lesson}
            entry["ready"] = True
            entry["stages"] = [{**stage, "params": _public_params(stage.get("params", {}))} for stage in lesson["stages"]]
            lessons.append(entry)
        out: dict[str, Any] = {"id": unit["id"], "no": unit.get("no"), "title": unit["title"], "lessons": lessons}
        exam = unit.get("exam")
        if exam and exam.get("ready"):
            items = [
                {**{key: value for key, value in item.items() if key not in EXAM_KEY}, "image": _public_image(item["image"])}
                for item in exam["items"]
            ]
            out["exam"] = {**exam, "items": items, "pass": min(rules.EXAM_PASS, len(items))}
        elif exam:
            out["exam"] = {"id": exam["id"], "title": exam["title"], "ready": False}
        units.append(out)
    return {"units": units}


# -- grading ----------------------------------------------------------------


def stage_correct(stage: Mapping[str, Any], given: Any) -> bool:
    """Is ``given`` (the string the client sent) right for this stage? A concept plate always is."""
    mechanic = stage["mechanic"]
    if mechanic == "concept":
        return True
    if mechanic == "slider":
        try:
            value = float(given)
        except (TypeError, ValueError):
            return False
        return math.isfinite(value) and abs(value - float(stage["answer"])) <= stage["params"]["tolerance"] + 1e-9
    return given == stage["answer"]


def grade_lesson(lesson: Mapping[str, Any], answers: Mapping[str, str]) -> dict[str, Any]:
    """Count the right final answers. ``complete`` means every answerable stage is right.

    The client re-queues wrong answers until they are right, so a finished lesson sends
    all-correct final answers.
    """
    stages = [stage for stage in lesson.get("stages", []) if stage["mechanic"] != "concept"]
    correct = sum(1 for stage in stages if stage_correct(stage, answers.get(stage["id"])))
    return {"total": len(stages), "correct": correct, "complete": bool(stages) and correct == len(stages)}


def grade_exam(exam: Mapping[str, Any], answers: Mapping[str, Mapping[str, str]]) -> dict[str, Any]:
    """Grade each item on its issue and its fix; an item counts only when both are right.

    Each result carries the item's key (issue, fix, why), which the public manifest leaves out,
    plus ``whyZh`` when a Traditional Mandarin explanation exists in server-only exam keys.
    """
    from . import i18n

    results = []
    for item in exam.get("items", []):
        given = answers.get(item["id"])
        given = given if isinstance(given, Mapping) else {}
        issue_ok = given.get("issue") == item["issue"]
        fix_ok = given.get("fix") == item["fix"]
        why_zh = i18n.exam_why_zh(item["id"])
        row: dict[str, Any] = {
            "id": item["id"],
            "issueOk": issue_ok,
            "fixOk": fix_ok,
            "ok": issue_ok and fix_ok,
            "issue": item["issue"],
            "fix": item["fix"],
            "why": item["why"],
        }
        if why_zh:
            row["whyZh"] = why_zh
        results.append(row)
    correct = sum(1 for result in results if result["ok"])
    total = len(results)
    return {
        "results": results,
        "correct": correct,
        "total": total,
        "passed": total > 0 and correct >= min(rules.EXAM_PASS, total),
    }


# -- progress ---------------------------------------------------------------


def new_left(today_refs: Iterable[str]) -> int:
    """Chapters still open to finish today (1 chapter per UTC day; owner, 2026-12-10)."""
    finished_chapters = {
        rules.chapter_of(ref)
        for ref in today_refs
        if isinstance(ref, str) and ref.startswith("exam:")
    }
    return max(0, rules.CHAPTERS_PER_DAY - len(finished_chapters))


SKIPPABLE_UNIT = "c1"  # a passed placement check counts as this chapter done


def school_progress(
    manifest: Mapping[str, Any],
    paid_refs: Iterable[str],
    today_refs: Iterable[str] = (),
    placement_passed: bool = False,
) -> dict[str, Any]:
    """Where the player is: done lessons, unlocked and passed exams, the next step, the judge badge,
    and ``newLeft``, the new lessons still open today.

    ``lesson:<lesson id>`` in the ledger means a lesson is done, ``exam:<chapter id>`` a passed exam.
    A passed placement check (``placement_passed``) counts Chapter I as done in full, its exam
    included, so the next chapter opens. It pays nothing extra and does not make a Judge.

    A chapter is ``open`` once every earlier one is finished: its ready lessons done and its exam,
    if it has a ready one, passed. ``current`` never points into a closed chapter.
    """
    paid = set(paid_refs)
    units = []
    is_open = True
    current: str | None = None
    done_count = 0
    judge = False
    for unit in manifest.get("units", []):
        lessons = []
        skipped = placement_passed and unit["id"] == SKIPPABLE_UNIT
        for lesson in unit.get("lessons", []):
            done = skipped or f"lesson:{lesson['id']}" in paid
            done_count += done
            ready = bool(lesson.get("ready"))
            row = {"id": lesson["id"], "title": lesson["title"], "ready": ready, "done": done}
            if lesson.get("plate"):
                row["plate"] = lesson["plate"]["no"]
            lessons.append(row)
            if is_open and current is None and ready and not done:
                current = lesson["id"]
        ready_lessons = [lesson for lesson in lessons if lesson["ready"]]
        exam = None
        if unit.get("exam"):
            real = f"exam:{unit['id']}" in paid
            passed = skipped or real
            judge = judge or real
            unlocked = (is_open or passed) and bool(ready_lessons) and all(lesson["done"] for lesson in ready_lessons)
            exam = {"id": unit["exam"]["id"], "title": unit["exam"]["title"], "ready": bool(unit["exam"].get("ready")),
                    "unlocked": unlocked, "passed": passed}
            if current is None and is_open and exam["ready"] and unlocked and not passed:
                current = exam["id"]
        units.append({"id": unit["id"], "no": unit.get("no"), "title": unit["title"], "lessons": lessons, "exam": exam, "open": is_open,
                      **({"skipped": True} if skipped else {})})
        exam_due = bool(ready_lessons) and exam is not None and exam["ready"] and not exam["passed"]
        is_open = is_open and all(lesson["done"] for lesson in ready_lessons) and not exam_due
    return {"units": units, "current": current, "judge": judge, "lessonsDone": done_count,
            "newLeft": new_left(today_refs)}


# -- build: CSV choice lessons -------------------------------------------------

CSV_COLUMNS = (
    "unit,unit_title,lesson,lesson_title,qid,type,prompt,image_1,image_2,options,answer,rule,why,"
    "fix_answer,card_title,card_body,card_swatches"
).split(",")


def _split(cell: str) -> list[str]:
    return [part.strip() for part in cell.split("|") if part.strip()]


_PhotoCache = tuple[dict[Path, bytes], dict[Path, Exception]]


def _image_cell(
    cell: str,
    qid: str,
    suffix: str,
    photos: Path,
    images: Path,
    pending: list[tuple[Path, Path]] | None = None,
    cache: _PhotoCache | None = None,
) -> dict[str, Any] | None:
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
    out_webp = images / name
    if cache is not None:
        results, bad = cache
        if source in bad:
            raise Invalid(f"photo {cell} could not be read: {bad[source]}") from bad[source]
        data = results[source] if source in results else encode_look(source)
        out_webp.write_bytes(data)
    elif pending is not None:
        pending.append((source, out_webp))
    else:
        try:
            out_webp.write_bytes(encode_look(source))
        except Exception as exc:  # an unreadable image is a content error, not a crash
            raise Invalid(f"photo {cell} could not be read: {exc}") from exc
    return {"file": name}


def _read_csv(
    src: Path,
    images: Path,
    chapter: dict[str, Any],
    errors: list[str],
    rows_by_id: dict[str, str],
    pending: list[tuple[Path, Path]] | None = None,
    cache: _PhotoCache | None = None,
) -> None:
    """Add the CSV's choice lessons (a rule card becomes the concept plate) and exam rows to ``chapter``."""
    path = src / "questions.csv"
    if not path.is_file():
        return
    lessons: dict[str, dict[str, Any]] = {}
    with path.open(newline="", encoding="utf-8-sig") as handle:
        reader = csv.DictReader(handle)
        missing = [column for column in CSV_COLUMNS if column not in (reader.fieldnames or [])]
        if missing:
            errors.append(f"{path.name} row 1: missing columns {', '.join(missing)}")
            return
        for number, raw in enumerate(reader, start=2):
            row = {key: (value or "").strip() for key, value in raw.items() if key}
            qid = row["qid"]
            where = f"{src.name}/questions.csv row {number}"
            if row["unit"] != chapter["id"] or not qid:
                errors.append(f"{where}: unit must be {chapter['id']} and qid is required")
                continue
            rows_by_id.setdefault(qid, where)
            row_jobs: list[tuple[Path, Path]] | None = [] if pending is not None and cache is None else None
            try:
                first = _image_cell(row["image_1"], qid, "", src / "photos", images, row_jobs, cache)
                second = _image_cell(row["image_2"], qid, "-b", src / "photos", images, row_jobs, cache)
            except Invalid as exc:
                errors.append(f"{where}: {qid}: {exc}")
                continue
            if pending is not None and row_jobs:
                pending.extend(row_jobs)
            pictures = [image for image in (first, second) if image]
            if row["type"] == "exam":
                exam = chapter.setdefault("exam", {"id": f"{chapter['id']}-exam", "title": "", "issues": [], "items": []})
                exam["title"] = exam["title"] or row["lesson_title"]
                exam["issues"] = exam["issues"] or _split(row.get("issues", ""))
                exam["items"].append(
                    {"id": qid, "prompt": row.get("prompt", ""), "image": pictures[0] if pictures else None, "issue": row["answer"],
                     "fixes": _split(row["options"]), "fix": row["fix_answer"], "why": row["why"]}
                )
                continue
            lesson = lessons.get(row["lesson"])
            if lesson is None:
                lesson = lessons[row["lesson"]] = {"id": row["lesson"], "title": row["lesson_title"], "stages": []}
                chapter["lessons"].append(lesson)
            if row["card_title"] or row["card_body"]:
                if not lesson["stages"] or lesson["stages"][0]["mechanic"] != "concept":
                    art = {"swatches": _split(row["card_swatches"])} if row["card_swatches"] else None
                    lesson["stages"].insert(0, {
                        "id": f"{row['lesson']}-s0", "kind": "concept", "mechanic": "concept", "rule": row["rule"],
                        "title": row["card_title"], "params": {"caption": row["card_body"], **({"art": art} if art else {})},
                    })
                    lesson["plate"] = {"title": row["card_title"], "caption": row["card_body"]}
            lesson["stages"].append({
                "id": qid, "kind": "diagnostic", "mechanic": "choice", "prompt": row["prompt"], "rule": row["rule"],
                "why": row["why"], "answer": row["answer"],
                "params": {"type": "pick" if row["type"] == "pick" else "list", "images": pictures, "options": _split(row["options"])},
            })


# -- build: drawn lessons (chapter.toml) ---------------------------------------


def _look(looks: Mapping[str, Any], name: Any, where: str) -> dict[str, Any]:
    if isinstance(name, Mapping):
        return figures.normalize(name)
    if not isinstance(name, str) or name not in looks:
        raise Invalid(f"{where}: unknown look {name!r}")
    return figures.normalize(looks[name])


def _swap(look: Mapping[str, Any], piece: Mapping[str, Any]) -> dict[str, Any]:
    """The look with one garment replaced: ``piece`` names the part and its new fields."""
    part = piece.get("part")
    if part not in ("top", "bottom", "shoes", "layer"):
        raise Invalid("rack piece part must be top, bottom, shoes or layer")
    out = {key: dict(value) for key, value in look.items()}
    out[part] = {**out.get(part, {}), **{key: value for key, value in piece.items() if key not in ("part", "id", "label")}}
    return figures.normalize(out)


CROP_FOR = {"top": "waist", "layer": "waist", "bottom": "legs", "shoes": "hem"}


def _toml_photo(
    name: Any,
    ident: str,
    suffix: str,
    photos: Path,
    images: Path,
    pending: list[tuple[Path, Path]] | None = None,
    cache: _PhotoCache | None = None,
) -> dict[str, Any]:
    """A ``photo`` named in chapter.toml, encoded from the chapter's ``photos/`` folder."""
    if not isinstance(name, str) or not FILE_RE.match(name):
        raise Invalid(f"{ident}: photo must be a plain file name")
    return _image_cell(name, ident, suffix, photos, images, pending, cache)


def _photo_panels(
    panels: Sequence[Mapping[str, Any]],
    sid: str,
    photos: Path,
    images: Path,
    pending: list[tuple[Path, Path]] | None = None,
    cache: _PhotoCache | None = None,
) -> list[dict[str, Any]]:
    return [{"image": _toml_photo(panel.get("photo"), sid, f"-p{index}", photos, images, pending, cache),
             "label": panel.get("label"), "mark": panel.get("mark")}
            for index, panel in enumerate(panels, start=1)]


def _drawn_stage(
    raw: Mapping[str, Any],
    looks: Mapping[str, Any],
    sid: str,
    kind: str,
    rule: str,
    photos: Path,
    images_dir: Path,
    pending: list[tuple[Path, Path]] | None = None,
    cache: _PhotoCache | None = None,
) -> dict[str, Any]:
    """Turn one ``[[lessons.stages]]`` table into a STAGE, drawing its art or encoding its photos."""
    mechanic = raw.get("mechanic")
    stage: dict[str, Any] = {"id": sid, "kind": kind, "mechanic": mechanic, "rule": raw.get("rule", rule),
                             "prompt": raw.get("prompt"), "why": raw.get("why"), "answer": raw.get("answer")}
    labels = raw.get("labels") or []
    if raw.get("photos") and mechanic != "choice":
        raise Invalid(f"{sid}: only choice stages take photos; the others need drawn frames")
    if mechanic == "choice":
        files = raw.get("photos") or []
        names = raw.get("looks") or []
        if files:
            images = [_toml_photo(name, sid, f"-{chr(97 + i)}", photos, images_dir, pending, cache) for i, name in enumerate(files)]
        else:
            images = [{"svg": figures.look_svg(_look(looks, name, sid), labels[i] if i < len(labels) else f"Look {chr(65 + i)}")}
                      for i, name in enumerate(names)]
        options = raw.get("options") or [chr(65 + i) for i in range(len(images))]
        stage["params"] = {"type": "pick" if images else "list", "images": images, "options": options}
    elif mechanic == "loupe":
        names = raw.get("looks") or []
        if len(names) != 2:
            raise Invalid(f"{sid}: a loupe needs looks = [A, B]")
        first, second = (_look(looks, name, sid) for name in names)
        hotspots = []
        for spot in raw.get("hotspots") or []:
            x, y = figures.anchor(first, spot.get("at", spot.get("id")))
            hotspots.append({"id": spot.get("id"), "x": x, "y": y, "r": spot.get("r", 0.07), "label": spot.get("label")})
        stage["params"] = {"looks": [{"svg": figures.look_svg(first, "Look A")}, {"svg": figures.look_svg(second, "Look B")}],
                           "hotspots": hotspots}
    elif mechanic == "slider":
        look = _look(looks, raw.get("look"), sid)
        control = raw.get("control")
        low, high, step = (float(raw.get(key, 0)) for key in ("min", "max", "step"))
        count = round((high - low) / step) + 1 if step > 0 else 0
        if not 1 < count <= MAX_FRAMES:
            raise Invalid(f"{sid}: slider needs between 2 and {MAX_FRAMES} positions")
        values = [round(low + index * step, 4) for index in range(count)]
        target, tolerance = float(raw.get("answer", 0)), float(raw.get("tolerance", 0))
        if control in ("tuck", "rise") and abs(figures.measure(look, control, target) - 1 / 3) > 0.01:
            raise Invalid(f"{sid}: the target does not draw a one-third break")
        frames = figures.slider_frames(look, control, values, target, tolerance, raw.get("label") or "The look")
        stage["params"] = {"control": control, "min": low, "max": high, "step": step, "start": float(raw.get("start", low)),
                           "tolerance": tolerance, "frames": [{"svg": frame} for frame in frames]}
        stage["answer"] = target
    elif mechanic == "autopsy":
        look = _look(looks, raw.get("look"), sid)
        rack = []
        for piece in raw.get("rack") or []:
            after = _swap(look, piece)
            crop = CROP_FOR.get(piece.get("part"), "full")
            rack.append({"id": piece.get("id"), "label": piece.get("label"),
                         "thumb": {"svg": figures.crop_svg(after, crop, piece.get("label") or "")},
                         "after": {"svg": figures.look_svg(after, f"With the {piece.get('label', 'swap')}")}})
        stage["params"] = {"card": {"svg": figures.look_svg(look, "The losing look")}, "tag": raw.get("tag"), "rack": rack}
    else:
        raise Invalid(f"{sid}: mechanic must be choice, loupe, slider or autopsy")
    return stage


def _drawn_chapter(
    spec: Mapping[str, Any],
    chapter: dict[str, Any],
    errors: list[str],
    photos: Path,
    images: Path,
    pending: list[tuple[Path, Path]] | None = None,
    cache: _PhotoCache | None = None,
) -> None:
    """Add a chapter.toml's lessons (plate, then stages) and exam to ``chapter``.

    A concept panel, a choice stage or an exam item may name photos instead of looks.
    """
    looks = spec.get("looks") or {}
    for raw in spec.get("lessons") or []:
        lid = raw.get("id")
        lesson_jobs: list[tuple[Path, Path]] | None = [] if pending is not None and cache is None else None
        try:
            rule = raw.get("rule", "proportion")
            concept_raw = raw.get("concept") or []
            photographed = any("photo" in panel for panel in concept_raw)
            if photographed:
                art = {"panels": _photo_panels(concept_raw, f"{lid}-s1", photos, images, lesson_jobs, cache)}
            else:
                panels = [{**panel, "look": _look(looks, panel.get("look"), str(lid))} for panel in concept_raw]
                art = {"art": {"svg": figures.plate_svg(panels, raw.get("title") or "Plate")}} if panels else {}
            plate_no = raw.get("plate")
            concept = {
                "id": f"{lid}-s1", "kind": "concept", "mechanic": "concept", "rule": rule, "title": raw.get("title"),
                "params": {"caption": raw.get("caption"), **art},
            }
            stages = [concept]
            for index, stage_raw in enumerate(raw.get("stages") or [], start=2):
                kind = stage_raw.get("kind", "diagnostic" if index == 2 else "transfer")
                stages.append(_drawn_stage(stage_raw, looks, f"{lid}-s{index}", kind, rule, photos, images, lesson_jobs, cache))
        except (Invalid, figures.LookError) as exc:
            errors.append(f"{lid}: {exc}")
            continue
        if pending is not None and lesson_jobs:
            pending.extend(lesson_jobs)
        chapter["lessons"].append({"id": lid, "title": raw.get("title"),
                                   "plate": {"no": plate_no, "title": raw.get("title"), "caption": raw.get("caption")},
                                   "stages": stages})
    exam = spec.get("exam")
    if isinstance(exam, Mapping):
        items = []
        for raw in exam.get("items") or []:
            ident = str(raw.get("id"))
            item_jobs: list[tuple[Path, Path]] | None = [] if pending is not None and cache is None else None
            try:
                if "photo" in raw:
                    image = _toml_photo(raw["photo"], ident, "", photos, images, item_jobs, cache)
                else:
                    image = {"svg": figures.look_svg(_look(looks, raw.get("look"), ident), "The look to judge")}
            except (Invalid, figures.LookError) as exc:
                errors.append(f"{ident}: {exc}")
                continue
            if pending is not None and item_jobs:
                pending.extend(item_jobs)
            items.append({**{key: value for key, value in raw.items() if key not in ("look", "photo")}, "image": image})
        chapter["exam"] = {"id": f"{chapter['id']}-exam", "title": exam.get("title"), "issues": exam.get("issues"), "items": items}


def _number_plates(chapter: Mapping[str, Any]) -> None:
    """CSV lessons have no plate number: give them ``<roman>.<n>`` in order."""
    roman = ROMAN[chapter["no"]] if 0 < chapter["no"] < len(ROMAN) else str(chapter["no"])
    for index, lesson in enumerate(chapter["lessons"], start=1):
        plate = lesson.setdefault("plate", {"title": lesson["title"], "caption": lesson["title"]})
        plate.setdefault("no", f"{roman}.{index}")
        plate["title"] = plate.get("title") or lesson["title"]
        plate["caption"] = plate.get("caption") or lesson["title"]


def _build_chapters(
    folders: Sequence[Path],
    images: Path,
    pending: list[tuple[Path, Path]] | None = None,
    cache: _PhotoCache | None = None,
) -> tuple[list[dict[str, Any]], list[str], dict[str, str]]:
    errors: list[str] = []
    rows_by_id: dict[str, str] = {}
    chapters: list[dict[str, Any]] = []
    for folder in folders:
        try:
            spec = tomllib.loads((folder / "chapter.toml").read_text(encoding="utf-8"))
        except (OSError, tomllib.TOMLDecodeError) as exc:
            errors.append(f"{folder.name}/chapter.toml: {exc}")
            continue
        head = spec.get("chapter") or {}
        chapter: dict[str, Any] = {"id": head.get("id"), "no": head.get("no"), "title": head.get("title"), "lessons": []}
        if not isinstance(chapter["id"], str) or not UNIT_RE.match(chapter["id"]) or not isinstance(chapter["no"], int):
            errors.append(f"{folder.name}/chapter.toml: [chapter] needs id like c1 and a whole-number no")
            continue
        _drawn_chapter(spec, chapter, errors, folder / "photos", images, pending, cache)
        _read_csv(folder, images, chapter, errors, rows_by_id, pending, cache)
        _number_plates(chapter)
        chapters.append(chapter)
    return chapters, errors, rows_by_id


def build(src: Path, out: Path) -> tuple[dict[str, Any], list[str]]:
    """Read every ``src/chapter-N/`` folder and write ``out/images`` and ``out/manifest.json``.

    Returns ``(manifest, errors)``. Each error names the file row or the id it is about.
    """
    images = out / "images"
    images.mkdir(parents=True, exist_ok=True)
    folders = sorted((path for path in src.glob("chapter-*") if path.is_dir()), key=lambda path: path.name)
    if not folders:
        return copy.deepcopy(EMPTY), [f"{src}: no chapter-N folders"]

    pending: list[tuple[Path, Path]] = []
    chapters, errors, rows_by_id = _build_chapters(folders, images, pending=pending)
    if pending:
        from .practice import encode_look

        sources = list(dict.fromkeys(source for source, _ in pending))
        results: dict[Path, bytes] = {}
        bad: dict[Path, Exception] = {}
        max_workers = min(8, os.cpu_count() or 4)
        with ThreadPoolExecutor(max_workers=max_workers) as pool:
            futures = {source: pool.submit(encode_look, source) for source in sources}
            for source, future in futures.items():
                try:
                    results[source] = future.result()
                except Exception as exc:
                    bad[source] = exc
        if bad:
            chapters, errors, rows_by_id = _build_chapters(folders, images, cache=(results, bad))
        else:
            out_map = {out_webp: source for source, out_webp in pending}
            for out_webp, source in out_map.items():
                out_webp.write_bytes(results[source])

    manifest, problems = validate({"units": chapters}, images)
    private = public = None
    for folder in folders:
        if (folder / "placement.toml").is_file():
            try:
                placement_spec = tomllib.loads((folder / "placement.toml").read_text(encoding="utf-8"))
            except (OSError, tomllib.TOMLDecodeError) as exc:
                errors.append(f"{folder.name}/placement.toml: {exc}")
                break
            private, public = build_placement(placement_spec, errors)
            break
    for problem in problems:
        where = rows_by_id.get(problem.split(":", 1)[0])
        errors.append(f"{where}: {problem}" if where else f"manifest: {problem}")
    if public is not None:
        manifest["placement"] = public  # keyless: the design preview grades its own way
    (out / "manifest.json").write_text(json.dumps(manifest, indent=1, ensure_ascii=False) + "\n")
    if private is not None:
        (out / PLACEMENT_FILE).write_text(json.dumps(private, indent=1, ensure_ascii=False) + "\n")
    (out / "outline.json").write_text(json.dumps(outline(manifest), indent=1, ensure_ascii=False) + "\n")
    return manifest, errors


# -- placement check (skill 3 and 4) ------------------------------------------------------

PLACEMENT_FILE = "placement.json"
PLACEMENT_ID_RE = re.compile(r"^p\d+$")
EMPTY_PLACEMENT: dict[str, Any] = {"prompt": "", "items": []}


def _placement_item(raw: Any, looks: Mapping[str, Any]) -> dict[str, Any]:
    """One placement item: two pictures (drawn looks or swatches) and which one is right (A or B)."""
    ident = raw.get("id") if isinstance(raw, Mapping) else None
    if not isinstance(ident, str) or not PLACEMENT_ID_RE.match(ident):
        raise Invalid(f"{ident}: placement id must look like p1")
    key = raw.get("key")
    if key not in ("A", "B"):
        raise Invalid(f"{ident}: key must be A or B")
    if raw.get("looks"):
        names, labels = raw["looks"], raw.get("labels") or []
        images = [{"svg": figures.look_svg(_look(looks, name, ident), labels[i] if i < len(labels) else f"Look {chr(65 + i)}")}
                  for i, name in enumerate(names)]
    else:
        images = [{"swatches": colors} for colors in raw.get("swatches") or []]
    if len(images) != 2:
        raise Invalid(f"{ident}: needs exactly two pictures")
    return {"id": ident, "topic": _text(raw.get("topic"), f"{ident}.topic", 80),
            "images": [_image(image, f"{ident}.images") for image in images], "key": key}


def build_placement(spec: Mapping[str, Any], errors: list[str]) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
    """``(private, public)`` placement from a parsed ``placement.toml``. Private keeps the keys
    (``lessons/placement.json``, server only); public is what the design preview may bundle."""
    head = spec.get("placement") or {}
    looks = spec.get("looks") or {}
    items, shown = [], []
    for raw in spec.get("items") or []:
        try:
            item = _placement_item(raw, looks)
        except (Invalid, figures.LookError) as exc:
            errors.append(f"placement: {exc}")
            continue
        items.append(item)
        shown.append({"id": item["id"], "images": item["images"]})
    if len(items) != rules.PLACEMENT_ITEMS:
        errors.append(f"placement: needs {rules.PLACEMENT_ITEMS} valid items, found {len(items)}")
        return None, None
    prompt = _text(head.get("prompt") or "Which works?", "placement.prompt", 80)
    return {"prompt": prompt, "items": items}, {"prompt": prompt, "items": shown}


@lru_cache(maxsize=4)
def _read_placement(path: str) -> str:
    try:
        data = json.loads(Path(path).read_text())
        items = [
            {"id": item["id"], "topic": item["topic"], "key": item["key"],
             "images": [_image(image, f"{item['id']}.images") for image in item["images"]]}
            for item in data["items"]
        ]
        if len(items) != rules.PLACEMENT_ITEMS or any(len(i["images"]) != 2 or i["key"] not in ("A", "B") for i in items):
            raise Invalid("placement needs three items with two pictures and a key each")
        return json.dumps({"prompt": str(data.get("prompt") or ""), "items": items})
    except (OSError, ValueError, KeyError, TypeError, Invalid):
        return json.dumps(EMPTY_PLACEMENT)


def load_placement(path: Path | None = None) -> dict[str, Any]:
    """The placement items WITH keys (server only), or an empty one when the file is missing or invalid."""
    if path is None:
        from .config import get_settings

        path = get_settings().lessons_dir / PLACEMENT_FILE
    return json.loads(_read_placement(str(path)))


def outline(manifest: Mapping[str, Any]) -> dict[str, Any]:
    """The chapters without their stages: ids, titles, plates and readiness. The design preview
    (``VITE_DEMO``) bundles this small file and loads the full manifest only on the Learn page."""
    units = []
    for unit in manifest.get("units", []):
        lessons = [{"id": lesson["id"], "title": lesson["title"], "ready": lesson.get("ready", False),
                    **({"plate": lesson["plate"]["no"]} if lesson.get("plate") else {})} for lesson in unit.get("lessons", [])]
        exam = unit.get("exam")
        units.append({"id": unit["id"], "no": unit.get("no"), "title": unit["title"], "lessons": lessons,
                      "exam": {"id": exam["id"], "title": exam["title"], "ready": exam.get("ready", False)} if exam else None})
    return {"units": units}


def main(argv: list[str] | None = None) -> int:
    """Entry point for the ``aura-lessons`` command."""
    parser = argparse.ArgumentParser(prog="aura-lessons", description=__doc__.splitlines()[0])
    sub = parser.add_subparsers(dest="command", required=True)
    cmd = sub.add_parser("build", help="turn lessons/src/chapter-N folders into the manifest and images")
    cmd.add_argument("src", help="folder holding the chapter-N folders")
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
    print(f"wrote {len(manifest['units'])} chapters and {count} lessons to {out}")
    return 1 if errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
