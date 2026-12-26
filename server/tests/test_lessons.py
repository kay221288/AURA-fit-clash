"""Style Academy: manifest checks, the stage mechanics, grading, progress, the build, the routes and the rules."""

from __future__ import annotations

import copy
import json
from datetime import datetime, timezone

import httpx
import pytest
from PIL import Image

from fastapi import HTTPException

from aura.routes.school import _check_cap
from aura import figures, lessons, rules

from conftest import AUTH, USER_ID

REST = "https://example.supabase.co/rest/v1"
OTHER = "99999999-9999-4999-8999-999999999999"
SW = {"swatches": ["#1d1d1d", "#f4efe6"]}


def concept(lesson="c1-l1"):
    return {"id": f"{lesson}-s1", "kind": "concept", "mechanic": "concept", "rule": "color", "title": "Anchor",
            "params": {"caption": "Start with a neutral.", "art": {"swatches": ["#1d1d1d"]}}}


def choice(n=2, lesson="c1-l1", **over):
    base = {
        "id": f"{lesson}-s{n}", "kind": "diagnostic", "mechanic": "choice", "prompt": "Which works?", "rule": "color",
        "why": "Neutrals anchor a look.", "answer": "B",
        "params": {"type": "pick", "images": [SW, SW], "options": ["A", "B"]},
    }
    return {**base, **over}


def loupe(n=2, **over):
    base = {
        "id": f"c1-l1-s{n}", "kind": "diagnostic", "mechanic": "loupe", "prompt": "Tap it.", "rule": "fit",
        "why": "Seams sit on the bone.", "answer": "seam",
        "params": {"looks": [SW, SW], "hotspots": [
            {"id": "seam", "x": 0.3, "y": 0.25, "r": 0.07, "label": "Seam"},
            {"id": "cuff", "x": 0.3, "y": 0.6, "r": 0.05, "label": "Cuff"}]},
    }
    return {**base, **over}


def slider(n=2, **over):
    base = {
        "id": f"c1-l1-s{n}", "kind": "diagnostic", "mechanic": "slider", "prompt": "Tuck it.", "rule": "proportion",
        "why": "Thirds.", "answer": 0.33,
        "params": {"control": "tuck", "min": 0.3, "max": 0.5, "step": 0.05, "start": 0.5, "tolerance": 0.03,
                   "frames": [SW] * 5},
    }
    return {**base, **over}


def autopsy(n=2, **over):
    rack = [{"id": f"p{i}", "label": f"Piece {i}", "thumb": SW, "after": SW} for i in range(3)]
    base = {
        "id": f"c1-l1-s{n}", "kind": "transfer", "mechanic": "autopsy", "prompt": "Swap one.", "rule": "silhouette",
        "why": "One slim line.", "answer": "p0", "params": {"card": SW, "tag": "proportion", "rack": rack},
    }
    return {**base, **over}


def item(n=1, **over):
    base = {
        "id": f"c1-x{n}", "image": {"swatches": ["#ff0000", "#00ff00"]}, "issue": "Too many brights",
        "fixes": ["Swap one for a neutral", "Add more colour", "Remove the shoes"],
        "fix": "Swap one for a neutral", "why": "Two brights compete.",
    }
    return {**base, **over}


def manifest(n_items=5, stages=None):
    return {"units": [{
        "id": "c1", "no": 1, "title": "The Cutting Room",
        "lessons": [{"id": "c1-l1", "title": "Neutrals", "plate": {"no": "I.1", "title": "Neutrals", "caption": "Start neutral."},
                     "stages": stages if stages is not None else [concept(), choice(2), choice(3)]}],
        "exam": {"id": "c1-exam", "title": "Synthesis", "issues": ["Too many brights", "No neutral anchor"],
                 "items": [item(i + 1) for i in range(n_items)]},
    }]}


def clean(data=None, images_dir=None):
    return lessons.validate(data if data is not None else manifest(), images_dir)


def stage_ids(result):
    return [stage["id"] for stage in result["units"][0]["lessons"][0]["stages"]]


# -- validate ------------------------------------------------------------------


def test_good_manifest_is_ready_and_has_no_errors():
    result, errors = clean()
    assert errors == []
    unit = result["units"][0]
    assert unit["no"] == 1 and unit["lessons"][0]["ready"] and unit["exam"]["ready"]
    assert unit["lessons"][0]["plate"] == {"no": "I.1", "title": "Neutrals", "caption": "Start neutral."}
    assert unit["lessons"][0]["stages"][0]["params"]["art"] == {"swatches": ["#1d1d1d"]}


def test_every_mechanic_validates():
    result, errors = clean(manifest(stages=[concept(), loupe(2), slider(3), autopsy(4), choice(5)]))
    assert errors == []
    assert stage_ids(result) == ["c1-l1-s1", "c1-l1-s2", "c1-l1-s3", "c1-l1-s4", "c1-l1-s5"]
    assert result["units"][0]["lessons"][0]["stages"][2]["answer"] == 0.33


@pytest.mark.parametrize(
    "bad",
    [
        {"mechanic": "quiz"}, {"answer": "C"}, {"rule": "vibes"}, {"why": ""}, {"why": "x" * 161}, {"prompt": " "},
        {"id": "c1-l1-x9"}, {"kind": "concept"},
        {"params": {"type": "pick", "images": [SW], "options": ["A", "B"]}},
        {"params": {"type": "list", "images": [], "options": ["A"]}},
        {"params": {"type": "list", "images": [], "options": ["A", "A"]}},
        {"params": {"type": "grid", "images": [], "options": ["A", "B"]}},
        {"params": {"type": "pick", "images": [{"swatches": ["red"]}, SW], "options": ["A", "B"]}},
        {"params": {"type": "pick", "images": [{"file": "../x.webp"}, SW], "options": ["A", "B"]}},
        {"params": {"type": "pick", "images": [{"svg": "<svg onload=alert(1)></svg>"}, SW], "options": ["A", "B"]}},
        {"params": {"type": "pick", "images": [{"svg": '<svg x="1"><a href="x"/></svg>'}, SW], "options": ["A", "B"]}},
        {"params": {"type": "pick", "images": [{"svg": "<svg ><script>1</script></svg>"}, SW], "options": ["A", "B"]}},
        {"params": {"type": "pick", "images": [{"svg": "<div></div>"}, SW], "options": ["A", "B"]}},
    ],
)
def test_bad_choice_stage_is_dropped_with_an_error(bad):
    data = manifest()
    data["units"][0]["lessons"][0]["stages"][1] = choice(2, **bad)
    result, errors = clean(data)
    assert len(errors) == 1 and errors[0].startswith("c1-l1-")
    assert stage_ids(result) == ["c1-l1-s1", "c1-l1-s3"]


def _with(base, **params):
    stage = copy.deepcopy(base)
    stage["params"].update(params)
    return stage


@pytest.mark.parametrize(
    "bad",
    [
        loupe(answer="lapel"),
        _with(loupe(), looks=[SW]),
        _with(loupe(), hotspots=[{"id": "seam", "x": 0.3, "y": 0.2, "r": 0.07, "label": "Seam"}]),
        _with(loupe(), hotspots=[{"id": "seam", "x": 1.3, "y": 0.2, "r": 0.07, "label": "S"}, {"id": "b", "x": 0.1, "y": 0.1, "r": 0.05, "label": "B"}]),
        _with(loupe(), hotspots=[{"id": "seam", "x": 0.3, "y": 0.2, "r": 0.07, "label": "S"}, {"id": "seam", "x": 0.1, "y": 0.1, "r": 0.05, "label": "B"}]),
        _with(loupe(), hotspots=[{"id": "Seam!", "x": 0.3, "y": 0.2, "r": 0.07, "label": "S"}, {"id": "b", "x": 0.1, "y": 0.1, "r": 0.05, "label": "B"}]),
        # the c1-l6 shoe and hem spots as first drawn: on a phone a tap on the shoe hit the hem
        _with(loupe(answer="shoe"), hotspots=[{"id": "shoe", "x": 0.443, "y": 0.932, "r": 0.07, "label": "Shoe"}, {"id": "hem", "x": 0.42, "y": 0.902, "r": 0.07, "label": "Hem"}]),
        slider(answer=0.9),
        slider(answer=0.49),  # starts on the answer
        slider(answer="x"),
        _with(slider(), control="sleeve"),
        _with(slider(), frames=[SW] * 4),
        _with(slider(), step=0.07),
        _with(slider(), min=0.6),
        autopsy(answer="p9"),
        _with(autopsy(), tag="vibes"),
        _with(autopsy(), rack=[{"id": "p0", "label": "A", "thumb": SW, "after": SW}]),
        _with(autopsy(), card=None),
    ],
)
def test_bad_mechanic_stage_is_dropped_with_an_error(bad):
    data = manifest()
    data["units"][0]["lessons"][0]["stages"][1] = bad
    result, errors = clean(data)
    assert len(errors) == 1, errors
    assert stage_ids(result) == ["c1-l1-s1", "c1-l1-s3"]


@pytest.mark.parametrize(
    "bad", [{"issue": "Nope"}, {"fix": "Nope"}, {"why": ""}, {"image": None}, {"id": "c1-q1"}, {"fixes": ["only one"]}]
)
def test_bad_exam_item_is_dropped_with_an_error(bad):
    data = manifest()
    data["units"][0]["exam"]["items"][0] = item(1, **bad)
    result, errors = clean(data)
    assert len(errors) == 1
    assert len(result["units"][0]["exam"]["items"]) == 4


def test_duplicate_ids_and_bad_chapter_or_lesson_ids_are_reported():
    data = manifest()
    data["units"][0]["lessons"][0]["stages"][2]["id"] = "c1-l1-s2"
    _, errors = clean(data)
    assert any("duplicate" in error for error in errors)
    data = manifest()
    data["units"][0]["lessons"].append({"id": "lesson-2", "title": "x", "stages": []})
    data["units"][0]["lessons"].append({"id": "c2-l1", "title": "wrong chapter", "stages": []})
    data["units"].append({"id": "u1", "title": "old unit id"})
    data["units"][0]["exam"]["id"] = "c2-exam"
    result, errors = clean(data)
    assert len(errors) == 4 and len(result["units"]) == 1 and len(result["units"][0]["lessons"]) == 1
    assert "exam" not in result["units"][0]


def test_chapters_are_sorted_by_number():
    data = manifest()
    data["units"].insert(0, {"id": "c2", "no": 2, "title": "The Dye House", "lessons": []})
    result, _ = clean(data)
    assert [unit["id"] for unit in result["units"]] == ["c1", "c2"]


def test_never_raises_on_garbage():
    for junk in (None, 5, [], {"units": "x"}, {"units": [None, 3, {"id": "c1"}]},
                 {"units": [{"id": "c1", "title": "T", "lessons": [None, {"id": "c1-l1", "title": "L", "stages": [7, {"id": "c1-l1-s1", "mechanic": "slider", "params": "x"}]}],
                             "exam": {"id": "c1-exam", "title": "E", "issues": "x", "items": None}}]}):
        result, errors = clean(junk)
        assert isinstance(result["units"], list) and isinstance(errors, list)


def test_lesson_with_only_a_plate_is_not_ready():
    result, errors = clean(manifest(stages=[concept(), choice(2, answer="Z")]))
    assert errors and result["units"][0]["lessons"][0]["ready"] is False


def test_missing_photo_makes_the_lesson_and_exam_not_ready(tmp_path):
    data = manifest()
    data["units"][0]["lessons"][0]["stages"][1]["params"]["images"][0] = {"file": "c1-l1-s2.webp"}
    data["units"][0]["exam"]["items"][0]["image"] = {"file": "c1-x1.webp"}
    result, errors = clean(data, tmp_path)
    assert errors == []
    assert result["units"][0]["lessons"][0]["ready"] is False and result["units"][0]["exam"]["ready"] is False
    (tmp_path / "c1-l1-s2.webp").write_bytes(b"x")
    (tmp_path / "c1-x1.webp").write_bytes(b"x")
    result, _ = clean(data, tmp_path)
    assert result["units"][0]["lessons"][0]["ready"] and result["units"][0]["exam"]["ready"]


def test_drawn_and_swatch_images_need_no_files():
    svg = figures.look_svg({}, "A look")
    data = manifest(stages=[concept(), choice(2, params={"type": "pick", "images": [{"svg": svg}, SW], "options": ["A", "B"]})])
    result, errors = clean(data, None)
    assert errors == [] and result["units"][0]["lessons"][0]["ready"]


# -- loading and the public manifest -----------------------------------------------


def test_load_manifest_missing_or_invalid_gives_no_units(tmp_path):
    assert lessons.load_manifest(tmp_path / "none.json") == {"units": []}
    bad = tmp_path / "bad.json"
    bad.write_text("{nope")
    assert lessons.load_manifest(bad) == {"units": []}
    good = tmp_path / "good" / "manifest.json"
    good.parent.mkdir()
    good.write_text(json.dumps(manifest()))
    assert lessons.load_manifest(good)["units"][0]["lessons"][0]["ready"]


def test_public_manifest_turns_files_into_urls_and_hides_unready_lessons(tmp_path):
    for name in ("a.webp", "x.webp"):
        (tmp_path / name).write_bytes(b"x")
    data = manifest(stages=[concept(), choice(2), autopsy(3)])
    data["units"][0]["lessons"][0]["stages"][1]["params"]["images"] = [{"file": "a.webp"}, {"swatches": ["#111111"]}]
    data["units"][0]["lessons"][0]["stages"][2]["params"]["card"] = {"file": "a.webp"}
    data["units"][0]["lessons"].append({"id": "c1-l2", "title": "Soon", "stages": [choice(2, "c1-l2")]})
    data["units"][0]["exam"]["items"][0]["image"] = {"file": "x.webp"}
    built, _ = clean(data, tmp_path)
    built["units"][0]["lessons"][1]["ready"] = False  # e.g. its photo is missing
    public = lessons.public_manifest(built)
    first, second = public["units"][0]["lessons"]
    assert first["stages"][1]["params"]["images"] == [{"url": "/lessons/a.webp"}, {"swatches": ["#111111"]}]
    assert first["stages"][2]["params"]["card"] == {"url": "/lessons/a.webp"}
    assert first["stages"][1]["answer"] == "B" and first["plate"]["no"] == "I.1"  # answers go to the client
    assert second == {"id": "c1-l2", "title": "Soon", "ready": False}
    exam = public["units"][0]["exam"]
    assert exam["items"][0]["image"] == {"url": "/lessons/x.webp"} and exam["pass"] == rules.EXAM_PASS
    assert not {"issue", "fix", "why"} & exam["items"][0].keys()  # the exam key never reaches the client
    assert exam["items"][0]["fixes"] and exam["issues"]  # the choices do
    assert built["units"][0]["lessons"][0]["stages"][1]["params"]["images"][0] == {"file": "a.webp"}  # input untouched
    built["units"][0]["exam"]["ready"] = False
    assert lessons.public_manifest(built)["units"][0]["exam"] == {"id": "c1-exam", "title": "Synthesis", "ready": False}


# -- grading -------------------------------------------------------------------


def test_grade_lesson_needs_every_answerable_stage_right():
    lesson = clean()[0]["units"][0]["lessons"][0]
    assert lessons.grade_lesson(lesson, {"c1-l1-s2": "B", "c1-l1-s3": "B"}) == {"total": 2, "correct": 2, "complete": True}
    assert lessons.grade_lesson(lesson, {"c1-l1-s2": "B"}) == {"total": 2, "correct": 1, "complete": False}
    assert lessons.grade_lesson(lesson, {"c1-l1-s2": "B", "c1-l1-s3": "A"})["complete"] is False
    assert lessons.grade_lesson({"stages": [concept()]}, {})["complete"] is False


def test_stage_correct_per_mechanic():
    stage = clean(manifest(stages=[concept(), slider(2), loupe(3), autopsy(4)]))[0]["units"][0]["lessons"][0]["stages"]
    plate, ruler, lens, rack = stage
    assert lessons.stage_correct(plate, None)
    assert lessons.stage_correct(ruler, "0.35") and lessons.stage_correct(ruler, "0.30") and lessons.stage_correct(ruler, "0.36")
    for wrong in ("0.37", "0.29", "nan", "inf", "", None, "x"):
        assert not lessons.stage_correct(ruler, wrong), wrong
    assert lessons.stage_correct(lens, "seam") and not lessons.stage_correct(lens, "cuff")
    assert lessons.stage_correct(rack, "p0") and not lessons.stage_correct(rack, "p1")


def exam_answers(right: int):
    answers = {}
    for n in range(1, 6):
        ok = n <= right
        answers[f"c1-x{n}"] = {"issue": "Too many brights" if ok else "No neutral anchor",
                               "fix": "Swap one for a neutral" if ok else "Add more colour"}
    return answers


def test_exam_passes_at_four_of_five_and_fails_at_three():
    exam = clean()[0]["units"][0]["exam"]
    four = lessons.grade_exam(exam, exam_answers(4))
    assert (four["correct"], four["total"], four["passed"]) == (4, 5, True)
    assert lessons.grade_exam(exam, exam_answers(3))["passed"] is False
    assert lessons.grade_exam(exam, exam_answers(5))["passed"] is True


def test_exam_item_needs_both_issue_and_fix():
    exam = clean()[0]["units"][0]["exam"]
    answers = exam_answers(5)
    answers["c1-x1"]["fix"] = "Add more colour"
    answers["c1-x2"]["issue"] = "No neutral anchor"
    graded = lessons.grade_exam(exam, answers)
    marks = [{key: row[key] for key in ("id", "issueOk", "fixOk", "ok")} for row in graded["results"][:2]]
    assert marks[0] == {"id": "c1-x1", "issueOk": True, "fixOk": False, "ok": False}
    assert marks[1] == {"id": "c1-x2", "issueOk": False, "fixOk": True, "ok": False}
    assert graded["correct"] == 3 and graded["passed"] is False
    assert lessons.grade_exam(exam, {})["correct"] == 0


def test_a_short_exam_passes_when_all_its_items_are_right():
    exam = clean(manifest(n_items=2))[0]["units"][0]["exam"]
    assert lessons.grade_exam(exam, exam_answers(2))["passed"] is True
    assert lessons.grade_exam({"items": []}, {})["passed"] is False


# -- progress ------------------------------------------------------------------


def two_chapter_manifest():
    data = manifest()
    data["units"][0]["lessons"].append({"id": "c1-l2", "title": "Brights", "stages": [choice(1, "c1-l2")]})
    data["units"].append({"id": "c2", "no": 2, "title": "Dye", "lessons": [
        {"id": "c2-l1", "title": "Value", "stages": [choice(1, "c2-l1", rule="proportion")]}]})
    return clean(data)[0]


def test_progress_current_lesson_and_locked_exam():
    progress = lessons.school_progress(two_chapter_manifest(), [])
    assert progress["current"] == "c1-l1" and progress["judge"] is False and progress["lessonsDone"] == 0
    assert progress["units"][0]["exam"] == {"id": "c1-exam", "title": "Synthesis", "ready": True, "unlocked": False, "passed": False}
    assert progress["units"][0]["lessons"][0]["plate"] == "I.1" and progress["units"][1]["no"] == 2
    assert progress["units"][1]["exam"] is None and progress["newLeft"] == rules.CHAPTERS_PER_DAY
    some = lessons.school_progress(two_chapter_manifest(), ["lesson:c1-l1"])
    assert some["current"] == "c1-l2" and some["lessonsDone"] == 1
    assert some["units"][0]["lessons"][0]["done"] and some["units"][0]["exam"]["unlocked"] is False


def test_progress_exam_unlocks_then_passes_and_judge_flips():
    refs = ["lesson:c1-l1", "lesson:c1-l2"]
    progress = lessons.school_progress(two_chapter_manifest(), refs)
    assert progress["units"][0]["exam"]["unlocked"] is True
    assert progress["current"] == "c1-exam" and progress["units"][1]["open"] is False
    skipped_ahead = lessons.school_progress(two_chapter_manifest(), refs + ["lesson:c2-l1"])
    assert skipped_ahead["current"] == "c1-exam" and skipped_ahead["judge"] is False
    opened = lessons.school_progress(two_chapter_manifest(), refs + ["exam:c1"])
    assert opened["current"] == "c2-l1" and opened["units"][1]["open"] is True
    passed = lessons.school_progress(two_chapter_manifest(), refs + ["lesson:c2-l1", "exam:c1"])
    assert passed["current"] is None and passed["judge"] is True
    assert passed["units"][0]["exam"]["passed"] is True and passed["lessonsDone"] == 3


def test_progress_ignores_unready_lessons_for_unlocking():
    data = two_chapter_manifest()
    data["units"][0]["lessons"][1]["ready"] = False
    progress = lessons.school_progress(data, ["lesson:c1-l1"])
    assert progress["units"][0]["exam"]["unlocked"] is True
    assert lessons.school_progress({"units": []}, [])["current"] is None
    empty = copy.deepcopy(data)
    empty["units"][0]["lessons"] = []
    assert lessons.school_progress(empty, [])["units"][0]["exam"]["unlocked"] is False


def test_new_left_counts_finished_chapters_today():
    assert lessons.new_left([]) == 1
    assert lessons.new_left(["lesson:c1-l1", "lesson:c1-l2"]) == 1
    assert lessons.new_left(["lesson:c1-l1", "exam:c1"]) == 0
    assert lessons.new_left(["lesson:c2-l1", "exam:c2"]) == 0
    assert lessons.new_left(["streak:2026-11-24", "vote:x", None, "starter:piece"]) == 1
    progress = lessons.school_progress(two_chapter_manifest(), ["lesson:c1-l1"], ["lesson:c1-l1", "streak:x"])
    assert progress["newLeft"] == 1


# -- the build -----------------------------------------------------------------

HEADER = ("unit,unit_title,lesson,lesson_title,qid,type,prompt,image_1,image_2,options,answer,rule,why,"
          "fix_answer,card_title,card_body,card_swatches,issues")

CHAPTER_TOML = '''
[chapter]
id = "c1"
no = 1
title = "The Cutting Room"

[looks.untucked]
top = { kind = "shirt", length = 0.5 }
bottom = { rise = 0.30, width = "slim" }

[looks.tucked]
top = { kind = "shirt", tuck = true }
bottom = { rise = 0.333, width = "slim" }

[looks.big]
top = { kind = "hoodie", fit = "oversized", length = 0.55 }
bottom = { kind = "cargo", width = "wide", hem = 3 }

[[lessons]]
id = "c1-l1"
plate = "I.2"
title = "Thirds"
caption = "Break the body at a third."
rule = "proportion"
concept = [{ look = "untucked", mark = "no", grid = true }, { look = "tucked", mark = "yes", grid = true, hit = true }]

[[lessons.stages]]
mechanic = "slider"
prompt = "Tuck to the third."
why = "Short top half, long legs."
look = "untucked"
control = "tuck"
min = 0.30
max = 0.55
step = 0.05
start = 0.50
answer = 0.333
tolerance = 0.03

[[lessons.stages]]
mechanic = "loupe"
prompt = "Tap why A wins."
why = "The waist sits at a third."
looks = ["tucked", "untucked"]
answer = "waist"
hotspots = [{ id = "waist", label = "Waist" }, { id = "collar", label = "Collar" }]

[[lessons]]
id = "c1-l2"
plate = "I.5"
title = "Volume"
caption = "One volume, one slim line."
rule = "silhouette"

[[lessons.stages]]
mechanic = "autopsy"
prompt = "Swap one piece."
why = "A slim leg frames a big top."
look = "big"
tag = "proportion"
answer = "slim"
rack = [
  { id = "slim", label = "Slim jeans", part = "bottom", kind = "jeans", width = "slim", hem = 1 },
  { id = "wide", label = "Wide trousers", part = "bottom", width = "wide" },
  { id = "cargo", label = "Cargo", part = "bottom", kind = "cargo", width = "wide" },
]

[[lessons.stages]]
mechanic = "choice"
prompt = "Which reads taller?"
why = "One break at a third."
looks = ["tucked", "untucked"]
answer = "A"

[exam]
title = "Synthesis"
issues = ["Halves, not thirds", "Volume everywhere"]

[[exam.items]]
id = "c1-x1"
look = "untucked"
issue = "Halves, not thirds"
fixes = ["Front-tuck at the waist", "Add a coat"]
fix = "Front-tuck at the waist"
why = "A long shirt splits the body in half."
'''


def write_source(tmp_path, toml=CHAPTER_TOML, csv_rows=None, folder="chapter-1"):
    src = tmp_path / "src"
    chapter = src / folder
    (chapter / "photos").mkdir(parents=True)
    (chapter / "chapter.toml").write_text(toml)
    if csv_rows is not None:
        Image.new("RGB", (400, 300), "red").save(chapter / "photos" / "look.png")
        (chapter / "questions.csv").write_text("\n".join([HEADER, *csv_rows]) + "\n")
    return src


def test_build_draws_toml_lessons_and_writes_manifest_and_outline(tmp_path):
    src = write_source(tmp_path)
    out = tmp_path / "out"
    assert lessons.main(["build", str(src), "--out", str(out)]) == 0
    data = json.loads((out / "manifest.json").read_text())
    unit = data["units"][0]
    first, second = unit["lessons"]
    assert first["ready"] and first["plate"] == {"no": "I.2", "title": "Thirds", "caption": "Break the body at a third."}
    plate, ruler, lens = first["stages"]
    assert plate["mechanic"] == "concept" and plate["params"]["art"]["svg"].startswith("<svg ")
    assert ruler["mechanic"] == "slider" and ruler["kind"] == "diagnostic" and len(ruler["params"]["frames"]) == 6
    assert ruler["answer"] == pytest.approx(0.333)
    assert lens["kind"] == "transfer" and [spot["id"] for spot in lens["params"]["hotspots"]] == ["waist", "collar"]
    waist = lens["params"]["hotspots"][0]
    assert (waist["x"], waist["y"]) == figures.anchor({"top": {"kind": "shirt", "tuck": True}, "bottom": {"rise": 0.333, "width": "slim"}}, "waist")
    rack = second["stages"][1]["params"]["rack"]
    assert [piece["id"] for piece in rack] == ["slim", "wide", "cargo"] and rack[0]["after"]["svg"] != rack[1]["after"]["svg"]
    assert unit["exam"]["ready"] and unit["exam"]["items"][0]["image"]["svg"].startswith("<svg ")
    outline = json.loads((out / "outline.json").read_text())
    assert outline == {"units": [{"id": "c1", "no": 1, "title": "The Cutting Room", "lessons": [
        {"id": "c1-l1", "title": "Thirds", "ready": True, "plate": "I.2"},
        {"id": "c1-l2", "title": "Volume", "ready": True, "plate": "I.5"}],
        "exam": {"id": "c1-exam", "title": "Synthesis", "ready": True}}]}


def test_build_refuses_a_slider_target_that_is_not_a_third(tmp_path, capsys):
    src = write_source(tmp_path, CHAPTER_TOML.replace("answer = 0.333\ntolerance", "answer = 0.45\ntolerance"))
    assert lessons.main(["build", str(src), "--out", str(tmp_path / "out")]) == 1
    assert "c1-l1: c1-l1-s2: the target does not draw a one-third break" in capsys.readouterr().err


def test_build_reports_a_bad_look(tmp_path, capsys):
    src = write_source(tmp_path, CHAPTER_TOML.replace('kind = "hoodie"', 'kind = "cape"'))
    assert lessons.main(["build", str(src), "--out", str(tmp_path / "out")]) == 1
    assert "top.kind must be one of" in capsys.readouterr().err


def test_build_reads_csv_choice_lessons_and_exam_rows(tmp_path):
    src = write_source(tmp_path, '[chapter]\nid = "c2"\nno = 2\ntitle = "The Dye House"\n', [
        "c2,Dye,c2-l1,Neutrals,c2-l1-q1,pick,Which?,look.png,swatch:#111111|#eeeeee@60|40,A|B,B,color,Because.,,Anchor,Start neutral,#111111|#eeeeee,",
        "c2,Dye,c2-l1,Neutrals,c2-l1-q2,term,What is it?,,,X|Y,X,color,Because.,,,,,",
        "c2,Dye,,Color exam,c2-x1,exam,,look.png,,Fix 1|Fix 2|Fix 3,Too many brights,color,Two compete.,Fix 2,,,,Too many brights|No anchor",
    ], folder="chapter-2")
    out = tmp_path / "out"
    assert lessons.main(["build", str(src), "--out", str(out)]) == 0
    unit = json.loads((out / "manifest.json").read_text())["units"][0]
    lesson = unit["lessons"][0]
    assert lesson["ready"] and lesson["plate"] == {"no": "II.1", "title": "Anchor", "caption": "Start neutral"}
    plate, pick, term = lesson["stages"]
    assert plate == {"id": "c2-l1-s0", "kind": "concept", "mechanic": "concept", "rule": "color", "title": "Anchor",
                     "params": {"caption": "Start neutral", "art": {"swatches": ["#111111", "#eeeeee"]}}}
    assert pick["params"] == {"type": "pick", "images": [{"file": "c2-l1-q1.webp"}, {"swatches": ["#111111", "#eeeeee"], "weights": [60, 40]}], "options": ["A", "B"]}
    assert term["params"]["type"] == "list" and term["answer"] == "X"
    assert unit["exam"]["issues"] == ["Too many brights", "No anchor"] and unit["exam"]["items"][0]["fix"] == "Fix 2"
    with Image.open(out / "images" / "c2-l1-q1.webp") as image:
        assert image.size == (900, 1200)


def test_build_reports_csv_errors_with_row_numbers(tmp_path, capsys):
    src = write_source(tmp_path, '[chapter]\nid = "c2"\nno = 2\ntitle = "Dye"\n', [
        "c2,Dye,c2-l1,Neutrals,c2-l1-q1,pick,Ok?,,,A|B,B,color,Fine.,,,,,",
        "c2,Dye,c2-l1,Neutrals,c2-l1-q2,list,Bad answer?,,,A|B,C,color,Fine.,,,,,",
        "c2,Dye,c2-l1,Neutrals,c2-l1-q3,pick,Missing photo?,nope.png,,A|B,A,color,Fine.,,,,,",
        "u1,Dye,u1-l1,Neutrals,u1-l1-q4,pick,Old id?,,,A|B,A,color,Fine.,,,,,",
    ], folder="chapter-2")
    out = tmp_path / "out"
    assert lessons.main(["build", str(src), "--out", str(out)]) == 1
    err = capsys.readouterr().err
    assert "chapter-2/questions.csv row 3: c2-l1-q2: answer is not one of the options" in err
    assert "row 4: c2-l1-q3: photo nope.png is not in" in err
    assert "row 5: unit must be c2" in err


def test_build_with_no_chapters_or_bad_toml_fails_cleanly(tmp_path, capsys):
    assert lessons.main(["build", str(tmp_path / "none"), "--out", str(tmp_path / "o1")]) == 1
    src = write_source(tmp_path, "[chapter\nnope")
    assert lessons.main(["build", str(src), "--out", str(tmp_path / "o2")]) == 1
    src2 = tmp_path / "two"
    (src2 / "chapter-1").mkdir(parents=True)
    (src2 / "chapter-1" / "chapter.toml").write_text('[chapter]\nid = "u1"\n')
    assert lessons.main(["build", str(src2), "--out", str(tmp_path / "o3")]) == 1
    assert "needs id like c1" in capsys.readouterr().err


def test_chapter_one_has_four_stages_and_covers_all_six_issues():
    from pathlib import Path

    checked_in = json.loads((Path(__file__).resolve().parents[2] / "lessons" / "manifest.json").read_text())
    c1 = checked_in["units"][0]
    assert c1["id"] == "c1" and len(c1["lessons"]) == 6 and all(lesson["ready"] for lesson in c1["lessons"])
    assert all(len(lesson["stages"]) == 4 for lesson in c1["lessons"])
    assert len(c1["exam"]["items"]) == 6 and c1["exam"]["ready"]
    assert {item["issue"] for item in c1["exam"]["items"]} == set(c1["exam"]["issues"])


def test_the_real_chapters_build_cleanly(tmp_path):
    """The checked-in sources build cleanly for Chapters I, II, and III."""
    from pathlib import Path

    src = Path(__file__).resolve().parents[2] / "lessons" / "src"
    manifest_data, errors = lessons.build(src, tmp_path)
    assert errors == [], errors
    c1 = manifest_data["units"][0]
    assert c1["id"] == "c1" and len(c1["lessons"]) == 6 and all(lesson["ready"] for lesson in c1["lessons"])
    assert all(len(lesson["stages"]) == 4 for lesson in c1["lessons"])
    assert len(c1["exam"]["items"]) == 6 and c1["exam"]["ready"]
    mechanics = {stage["mechanic"] for lesson in c1["lessons"] for stage in lesson["stages"]}
    assert mechanics == {"concept", "choice", "loupe", "slider", "autopsy"}
    c3 = manifest_data["units"][2]
    assert c3["id"] == "c3" and len(c3["lessons"]) == 6 and all(lesson["ready"] for lesson in c3["lessons"])
    assert all(len(lesson["stages"]) == 3 for lesson in c3["lessons"])
    assert len(c3["exam"]["items"]) == 5 and c3["exam"]["ready"]
    assert {item["issue"] for item in c3["exam"]["items"]} == set(c3["exam"]["issues"])
    checked_in = json.loads((src.parent / "manifest.json").read_text())
    assert checked_in == json.loads((tmp_path / "manifest.json").read_text()), "rebuild lessons/manifest.json"


# -- routes --------------------------------------------------------------------


@pytest.fixture
def school(monkeypatch):
    data = clean(manifest())[0]
    data["units"][0]["lessons"].append({"id": "c1-l2", "title": "Later", "stages": [], "ready": False})
    monkeypatch.setattr(lessons, "load_manifest", lambda path=None: data)
    return data


TODAY = datetime.now(timezone.utc).date().isoformat()


def grant(supabase, paid=10, streak=2, left=1, **extra):
    return supabase.post(f"{REST}/rpc/aura_grant_lesson").mock(
        return_value=httpx.Response(200, json={"paid": paid, "streak": streak, "left": left, "replay": paid == 0, **extra})
    )


def read_rewards(supabase, refs, today=()):
    rows = [{"ref": ref, "reward_day": "2026-01-01"} for ref in refs] + [{"ref": ref, "reward_day": TODAY} for ref in today]
    return supabase.get(f"{REST}/aura_rewards").mock(return_value=httpx.Response(200, json=rows))


DONE = {"answers": {"c1-l1-s2": "B", "c1-l1-s3": "B"}}


def test_lessons_need_a_signed_in_player_and_return_the_public_manifest(client, supabase, school):
    assert client.get("/api/lessons").status_code == 401
    body = client.get("/api/lessons", headers=AUTH).json()
    assert body["units"][0]["lessons"][0]["stages"][1]["answer"] == "B"
    assert body["units"][0]["lessons"][1] == {"id": "c1-l2", "title": "Later", "ready": False}


def test_complete_unknown_or_unready_lesson_is_404(client, supabase, school):
    for lesson_id in ("c9-l1", "c1-l2"):
        assert client.post(f"/api/lessons/{lesson_id}/complete", headers=AUTH, json={"answers": {}}).status_code == 404


def test_complete_incomplete_lesson_is_400_and_pays_nothing(client, supabase, school):
    route = grant(supabase)
    response = client.post("/api/lessons/c1-l1/complete", headers=AUTH, json={"answers": {"c1-l1-s2": "B", "c1-l1-s3": "A"}})
    assert response.status_code == 400 and response.json()["detail"] == "Finish every question first."
    assert not route.called


def test_complete_pays_for_the_token_user_with_the_right_ref_and_amount(client, supabase, school):
    reads = read_rewards(supabase, [])
    route = grant(supabase, paid=10, streak=3, left=1)
    response = client.post("/api/lessons/c1-l1/complete", headers=AUTH, json={**DONE, "p_user_id": OTHER, "user_id": OTHER})
    assert response.status_code == 200
    assert response.json() == {"paid": 10, "bonus": 0, "streak": 3, "left": 1, "correct": 2, "total": 2}
    request = route.calls.last.request
    assert request.headers["authorization"] == "Bearer service"
    assert json.loads(request.content) == {"p_user_id": USER_ID, "p_ref": "lesson:c1-l1", "p_amount": rules.LESSON_REWARD}
    params = reads.calls.last.request.url.params
    assert params["user_id"] == f"eq.{USER_ID}" and params["kind"] == 'in.("lesson","exam")'
    assert reads.calls.last.request.headers["authorization"] == "Bearer player-jwt"


def test_the_first_lesson_bonus_is_passed_through(client, supabase, school):
    read_rewards(supabase, [])
    grant(supabase, bonus=rules.FIRST_LESSON_BONUS)
    body = client.post("/api/lessons/c1-l1/complete", headers=AUTH, json=DONE).json()
    assert (body["paid"], body["bonus"]) == (10, 90)


def test_same_chapter_lessons_today_are_allowed(client, supabase, school):
    read_rewards(supabase, [], today=["lesson:c1-l0"])
    route = grant(supabase)
    assert client.post("/api/lessons/c1-l1/complete", headers=AUTH, json=DONE).status_code == 200
    assert route.called


@pytest.mark.parametrize("ref", ["lesson:c2-l1", "exam:c2", "lesson:c10-l1"])
def test_a_second_chapter_today_is_429(ref):
    with pytest.raises(HTTPException) as caught:
        _check_cap(ref, set(), ["lesson:c1-l1", "exam:c1"])
    assert (caught.value.status_code, caught.value.detail) == (429, "One chapter a day. More tomorrow.")


def test_a_replay_is_allowed_after_the_cap_and_pays_nothing(client, supabase, school):
    read_rewards(supabase, ["lesson:c1-l1"], today=["lesson:c2-l1", "lesson:c2-l2"])
    route = grant(supabase, paid=0, streak=3, left=0)
    response = client.post("/api/lessons/c1-l1/complete", headers=AUTH, json=DONE)
    assert response.status_code == 200 and response.json()["paid"] == 0
    assert route.called


def test_complete_rejects_oversized_answers(client, supabase, school):
    answers = {f"q{n}": "A" for n in range(51)}
    assert client.post("/api/lessons/c1-l1/complete", headers=AUTH, json={"answers": answers}).status_code == 422
    assert client.post("/api/lessons/c1-l1/complete", headers=AUTH, json={"answers": {"c1-l1-s2": "x" * 300}}).status_code == 400


def exam_body(right):
    return {"answers": exam_answers(right)}


def test_exam_unknown_chapter_is_404(client, supabase, school):
    assert client.post("/api/exams/c9/submit", headers=AUTH, json=exam_body(5)).status_code == 404


def test_locked_exam_is_403(client, supabase, school):
    read_rewards(supabase, [])
    route = grant(supabase)
    response = client.post("/api/exams/c1/submit", headers=AUTH, json=exam_body(5))
    assert response.status_code == 403 and response.json()["detail"] == "Finish the chapter's lessons first."
    assert not route.called


def test_passing_the_exam_pays_exam_reward_for_the_token_user(client, supabase, school):
    read_rewards(supabase, ["lesson:c1-l1"])
    route = grant(supabase, paid=10, streak=4)
    response = client.post("/api/exams/c1/submit", headers=AUTH, json={**exam_body(4), "user_id": OTHER})
    body = response.json()
    assert response.status_code == 200
    assert (body["passed"], body["correct"], body["total"], body["paid"], body["streak"]) == (True, 4, 5, 10, 4)
    assert [r["ok"] for r in body["results"]] == [True, True, True, True, False]
    assert json.loads(route.calls.last.request.content) == {
        "p_user_id": USER_ID, "p_ref": "exam:c1", "p_amount": rules.EXAM_REWARD}


def test_same_chapter_exam_after_lessons_today_is_allowed(client, supabase, school):
    read_rewards(supabase, ["lesson:c1-l1"], today=["lesson:c1-l1"])
    route = grant(supabase)
    assert client.post("/api/exams/c1/submit", headers=AUTH, json=exam_body(5)).status_code == 200
    assert route.called


def test_failing_the_exam_pays_nothing(client, supabase, school):
    read_rewards(supabase, ["lesson:c1-l1"])
    route = grant(supabase)
    body = client.post("/api/exams/c1/submit", headers=AUTH, json=exam_body(3)).json()
    assert body["passed"] is False and body["correct"] == 3 and body["paid"] == 0 and body["streak"] is None
    assert not route.called


# -- rules and the SQL ---------------------------------------------------------


def test_school_rules_constants():
    assert (rules.LESSON_REWARD, rules.EXAM_REWARD, rules.EXAM_PASS, rules.PHOTO_BONUS) == (10, 10, 4, 5)
    assert rules.LESSONS_PER_DAY == 2
    assert rules.RULE_TAGS == ("color", "proportion", "silhouette", "fit", "occasion")
    assert rules.CRITIQUE_TAGS == rules.RULE_TAGS + ("theme",)


def test_the_sql_cap_matches_the_rules():
    from pathlib import Path

    migration = (Path(__file__).resolve().parents[2] / "supabase" / "migrations" / "20261124160000_atelier_engine.sql").read_text()
    assert f"daily_new constant integer := {rules.LESSONS_PER_DAY};" in migration
    assert f"'practice:' || result.id::text, {rules.VOTE_REWARD}, {rules.VOTE_DAILY_CAP}" in migration


def test_critiques_accept_the_new_tags(client, supabase):
    route = supabase.post(f"{REST}/rpc/aura_add_vote_critique").mock(return_value=httpx.Response(200, json={"id": "c"}))
    vote = "55555555-5555-4555-8555-555555555555"
    body = {"vote_id": vote, "tags": ["Proportion", "silhouette", "bogus"]}
    assert client.post("/api/critiques", headers=AUTH, json=body).status_code == 200
    assert json.loads(route.calls.last.request.content)["p_tags"] == ["proportion", "silhouette"]


def test_vite_lessons_proxy_leaves_the_bundled_outline_alone():
    """Vite must forward lesson photos to the API but serve lessons/*.json itself (the demo imports them)."""
    import re
    from pathlib import Path

    config = (Path(__file__).resolve().parents[2] / "vite.config.js").read_text(encoding="utf-8")
    keys = re.findall(r"'(\^?/lessons[^']*)'", config)
    assert keys, "vite.config.js has no /lessons proxy"
    for key in keys:
        pattern = re.compile(key.replace("\\\\", "\\")) if key.startswith("^") else None
        def proxied(url: str) -> bool:
            return bool(pattern.match(url)) if pattern else url.startswith(key)
        assert proxied("/lessons/c2-l1-q4.webp")
        assert not proxied("/lessons/outline.json?import")
        assert not proxied("/lessons/manifest.json?import")


@pytest.mark.parametrize("paid, placed, status", [
    ([], False, 403), (["lesson:c1-l1", "lesson:c1-l2"], False, 403),
    (["lesson:c1-l1", "lesson:c1-l2", "exam:c1"], False, 200), ([], True, 200),
    (["lesson:c2-l1"], False, 200),  # a replay stays open
])
def test_a_chapter_opens_only_after_the_exam_before_it(client, supabase, monkeypatch, paid, placed, status):
    data = two_chapter_manifest()
    monkeypatch.setattr(lessons, "load_manifest", lambda path=None: data)
    read_rewards(supabase, paid)
    supabase.get("/rest/v1/profiles").respond(json=[{"placement_passed": placed}])
    route = grant(supabase)
    response = client.post("/api/lessons/c2-l1/complete", headers=AUTH, json={"answers": {"c2-l1-s1": "B"}})
    assert response.status_code == status, response.json()
    assert route.called is (status == 200)


# -- build: photos in a drawn chapter -----------------------------------------

PHOTO_CHAPTER = """
[chapter]
id = "c1"
no = 1
title = "The Cutting Room"

[[lessons]]
id = "c1-l1"
plate = "I.1"
title = "The Canvas"
caption = "Long verticals lengthen."
rule = "proportion"
concept = [
  { photo = "one.png", label = "Verticals", mark = "yes" },
  { photo = "two.png", label = "Horizontals", mark = "no" },
]

[[lessons.stages]]
mechanic = "choice"
prompt = "Which reads taller?"
why = "One tone."
photos = ["one.png", "two.png"]
answer = "A"

[exam]
title = "Synthesis"
issues = ["Puddling hem", "Shoe too light"]

[[exam.items]]
id = "c1-x1"
photo = "one.png"
issue = "Puddling hem"
fixes = ["Hem it", "Belt it"]
fix = "Hem it"
why = "Piled fabric."
"""


def photo_source(tmp_path, toml=PHOTO_CHAPTER, files=("one.png", "two.png")):
    photos = tmp_path / "src" / "chapter-1" / "photos"
    photos.mkdir(parents=True)
    (photos.parent / "chapter.toml").write_text(toml)
    for name in files:
        Image.new("RGB", (600, 800), "red").save(photos / name)
    return tmp_path / "src", tmp_path / "out"


def test_build_encodes_the_photos_a_drawn_chapter_names(tmp_path):
    src, out = photo_source(tmp_path)
    manifest, errors = lessons.build(src, out)
    assert errors == []
    unit = manifest["units"][0]
    lesson = unit["lessons"][0]
    plate, pick = lesson["stages"]
    assert plate["params"] == {"caption": "Long verticals lengthen.", "panels": [
        {"image": {"file": "c1-l1-s1-p1.webp"}, "label": "Verticals", "mark": "yes"},
        {"image": {"file": "c1-l1-s1-p2.webp"}, "label": "Horizontals", "mark": "no"},
    ]}
    assert pick["params"]["type"] == "pick" and pick["params"]["options"] == ["A", "B"]
    assert pick["params"]["images"] == [{"file": "c1-l1-s2-a.webp"}, {"file": "c1-l1-s2-b.webp"}]
    assert unit["exam"]["items"][0]["image"] == {"file": "c1-x1.webp"}
    assert lesson["ready"] and unit["exam"]["ready"]
    public = lessons.public_manifest(manifest)["units"][0]["lessons"][0]["stages"][0]["params"]
    assert public["panels"][0]["image"] == {"url": "/lessons/c1-l1-s1-p1.webp"}
    (out / "images" / "c1-l1-s1-p2.webp").unlink()
    again, _ = lessons.validate(manifest, out / "images")
    assert again["units"][0]["lessons"][0]["ready"] is False


def test_build_reports_a_missing_photo_and_one_on_a_drawn_only_stage(tmp_path):
    src, out = photo_source(tmp_path, files=("one.png",))
    _, errors = lessons.build(src, out)
    assert any(error.startswith("c1-l1:") and "two.png" in error for error in errors)
    src, out = photo_source(tmp_path / "b", PHOTO_CHAPTER.replace('mechanic = "choice"', 'mechanic = "slider"'))
    _, errors = lessons.build(src, out)
    assert any("only choice stages take photos" in error for error in errors)


def test_build_handles_corrupt_image_and_duplicate_qid_with_rollback_parity(tmp_path):
    toml = """
[chapter]
id = "c2"
no = 2
title = "The Dye House"

[[lessons]]
id = "c2-l1"
plate = "II.1"
title = "Good"
caption = "Good lesson."
rule = "color"

[[lessons.stages]]
mechanic = "choice"
prompt = "Pick?"
why = "Because."
photos = ["good.png", "good.png"]
answer = "A"

[[lessons]]
id = "c2-l2"
plate = "II.2"
title = "Broken"
caption = "Broken lesson."
rule = "color"
concept = [
  { photo = "good.png", label = "Ok", mark = "yes" },
  { photo = "bad.png", label = "Bad", mark = "no" },
]

[[lessons.stages]]
mechanic = "choice"
prompt = "Pick?"
why = "Because."
photos = ["good.png", "good.png"]
answer = "A"
"""
    src, out = tmp_path / "src", tmp_path / "out"
    photos = src / "chapter-2" / "photos"
    photos.mkdir(parents=True)
    (src / "chapter-2" / "chapter.toml").write_text(toml)
    Image.new("RGB", (300, 400), "red").save(photos / "good.png")
    (photos / "bad.png").write_bytes(b"not-a-valid-image")
    (src / "chapter-2" / "questions.csv").write_text(
        "\n".join([
            HEADER,
            "c2,Dye,c2-l3,CsvGood,c2-l3-q1,pick,Ok?,good.png,good.png,A|B,A,color,Fine.,,,,,",
            "c2,Dye,c2-l3,CsvGood,c2-l3-q1,pick,Dup?,good.png,good.png,A|B,A,color,Fine.,,,,,",
            "c2,Dye,c2-l4,CsvBad,c2-l4-q1,pick,Corrupt?,bad.png,good.png,A|B,A,color,Fine.,,,,,",
        ]) + "\n"
    )

    manifest, errors = lessons.build(src, out)
    unit = manifest["units"][0]
    lesson_ids = [lesson["id"] for lesson in unit["lessons"]]
    assert lesson_ids == ["c2-l1", "c2-l3"]  # c2-l2 rolled back; c2-l4 never created
    assert len(unit["lessons"][1]["stages"]) == 1  # duplicate c2-l3-q1 dropped
    assert any(err.startswith("c2-l2:") and "could not be read" in err for err in errors)
    assert any("chapter-2/questions.csv row 4: c2-l4-q1:" in err and "could not be read" in err for err in errors)
    assert any("duplicate stage id" in err for err in errors)


def test_build_deduplicates_shared_source_photos(tmp_path, monkeypatch):
    from aura import practice

    src, out = photo_source(tmp_path)
    calls: list[str] = []
    orig_encode = practice.encode_look

    def spy_encode(path, *, blur_faces=True):
        calls.append(path.name)
        return orig_encode(path, blur_faces=blur_faces)

    monkeypatch.setattr(practice, "encode_look", spy_encode)
    manifest, errors = lessons.build(src, out)
    assert errors == []
    # one.png is used 3 times (concept p1, stage a, exam x1), two.png is used 2 times -> only 2 encodes!
    assert sorted(calls) == ["one.png", "two.png"]
    assert manifest["units"][0]["lessons"][0]["ready"]
    assert manifest["units"][0]["exam"]["ready"]
