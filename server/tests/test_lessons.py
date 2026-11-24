"""Style School: manifest checks, grading, progress, the CSV build, the routes and the rules."""

from __future__ import annotations

import copy
import json

import httpx
import pytest
from PIL import Image

from aura import lessons, rules

from conftest import AUTH, USER_ID

REST = "https://example.supabase.co/rest/v1"
OTHER = "99999999-9999-4999-8999-999999999999"


def question(n=1, lesson="u1-l1", **over):
    base = {
        "id": f"{lesson}-q{n}", "type": "pick", "prompt": "Which works?",
        "images": [{"swatches": ["#1d1d1d", "#f4efe6"], "weights": [60, 40]}], "options": ["A", "B"],
        "answer": "B", "rule": "color", "why": "Neutrals anchor a look.",
    }
    return {**base, **over}


def item(n=1, **over):
    base = {
        "id": f"u1-x{n}", "image": {"swatches": ["#ff0000", "#00ff00"]}, "issue": "Too many brights",
        "fixes": ["Swap one for a neutral", "Add more colour", "Remove the shoes"],
        "fix": "Swap one for a neutral", "why": "Two brights compete.",
    }
    return {**base, **over}


def manifest(n_items=5, n_questions=2):
    return {"units": [{
        "id": "u1", "title": "Color",
        "lessons": [{"id": "u1-l1", "title": "Neutrals",
                     "card": {"title": "Anchor", "body": "Start with a neutral.", "swatches": ["#1d1d1d"]},
                     "questions": [question(i + 1) for i in range(n_questions)]}],
        "exam": {"id": "u1-exam", "title": "Color exam", "issues": ["Too many brights", "No neutral anchor"],
                 "items": [item(i + 1) for i in range(n_items)]},
    }]}


def clean(data=None, images_dir=None):
    return lessons.validate(data if data is not None else manifest(), images_dir)


# -- validate ------------------------------------------------------------------


def test_good_manifest_is_ready_and_has_no_errors():
    result, errors = clean()
    assert errors == []
    unit = result["units"][0]
    assert unit["lessons"][0]["ready"] and unit["exam"]["ready"]
    assert unit["lessons"][0]["card"]["swatches"] == ["#1d1d1d"]


@pytest.mark.parametrize(
    "bad",
    [
        {"type": "quiz"}, {"answer": "C"}, {"rule": "vibes"}, {"why": ""}, {"why": "x" * 161}, {"prompt": " "},
        {"options": ["A"]}, {"options": ["A", "A"]}, {"id": "u1-l1-x9"},
        {"images": [{"swatches": ["red"]}]}, {"images": [{"swatches": ["#111111"], "weights": [1, 2]}]},
        {"images": [{"swatches": ["#111111"], "weights": [0]}]}, {"images": [{"file": "../x.webp"}]},
        {"images": "no"},
    ],
)
def test_bad_question_is_dropped_with_an_error(bad):
    data = manifest()
    data["units"][0]["lessons"][0]["questions"][0] = question(1, **bad)
    result, errors = clean(data)
    assert len(errors) == 1 and errors[0].startswith("u1-l1-")
    assert [q["id"] for q in result["units"][0]["lessons"][0]["questions"]] == ["u1-l1-q2"]


@pytest.mark.parametrize(
    "bad", [{"issue": "Nope"}, {"fix": "Nope"}, {"why": ""}, {"image": None}, {"id": "u1-q1"}, {"fixes": ["only one"]}]
)
def test_bad_exam_item_is_dropped_with_an_error(bad):
    data = manifest()
    data["units"][0]["exam"]["items"][0] = item(1, **bad)
    result, errors = clean(data)
    assert len(errors) == 1
    assert len(result["units"][0]["exam"]["items"]) == 4


def test_duplicate_ids_and_bad_unit_or_lesson_ids_are_reported():
    data = manifest()
    data["units"][0]["lessons"][0]["questions"][1]["id"] = "u1-l1-q1"
    _, errors = clean(data)
    assert any("duplicate" in error for error in errors)
    data = manifest()
    data["units"][0]["lessons"].append({"id": "lesson-2", "title": "x", "questions": []})
    data["units"].append({"id": "unit2", "title": "x"})
    result, errors = clean(data)
    assert len(errors) == 2 and len(result["units"]) == 1 and len(result["units"][0]["lessons"]) == 1


def test_never_raises_on_garbage():
    for junk in (None, 5, [], {"units": "x"}, {"units": [None, 3, {"id": "u1"}]},
                 {"units": [{"id": "u1", "title": "T", "lessons": [None, {"id": "u1-l1", "title": "L", "questions": [7]}],
                             "exam": {"id": "u1-exam", "title": "E", "issues": "x", "items": None}}]}):
        result, errors = clean(junk)
        assert isinstance(result["units"], list) and isinstance(errors, list)


def test_lesson_without_valid_questions_is_not_ready():
    data = manifest()
    data["units"][0]["lessons"][0]["questions"] = [question(1, answer="Z")]
    result, errors = clean(data)
    assert errors and result["units"][0]["lessons"][0]["ready"] is False


def test_missing_photo_makes_the_lesson_and_exam_not_ready(tmp_path):
    data = manifest()
    data["units"][0]["lessons"][0]["questions"][0]["images"] = [{"file": "u1-l1-q1.webp"}]
    data["units"][0]["exam"]["items"][0]["image"] = {"file": "u1-x1.webp"}
    result, errors = clean(data, tmp_path)
    assert errors == []
    assert result["units"][0]["lessons"][0]["ready"] is False and result["units"][0]["exam"]["ready"] is False
    (tmp_path / "u1-l1-q1.webp").write_bytes(b"x")
    (tmp_path / "u1-x1.webp").write_bytes(b"x")
    result, _ = clean(data, tmp_path)
    assert result["units"][0]["lessons"][0]["ready"] and result["units"][0]["exam"]["ready"]


def test_swatch_images_need_no_files():
    result, _ = clean(manifest(), None)
    assert result["units"][0]["lessons"][0]["ready"]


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
    data = manifest()
    data["units"][0]["lessons"][0]["questions"][0]["images"] = [{"file": "a.webp"}, {"swatches": ["#111111"]}]
    data["units"][0]["lessons"].append({"id": "u1-l2", "title": "Soon", "questions": [question(1, "u1-l2")]})
    data["units"][0]["exam"]["items"][0]["image"] = {"file": "x.webp"}
    built, _ = clean(data, tmp_path)
    built["units"][0]["lessons"][1]["ready"] = False  # e.g. its photo is missing
    public = lessons.public_manifest(built)
    first, second = public["units"][0]["lessons"]
    assert first["questions"][0]["images"] == [{"url": "/lessons/a.webp"}, {"swatches": ["#111111"]}]
    assert first["questions"][0]["answer"] == "B"  # answers go to the client
    assert second == {"id": "u1-l2", "title": "Soon", "ready": False}
    item = public["units"][0]["exam"]["items"][0]
    assert item["image"] == {"url": "/lessons/x.webp"}
    assert not {"issue", "fix", "why"} & item.keys()  # the exam key never reaches the client
    assert item["fixes"] and public["units"][0]["exam"]["issues"]  # the choices do
    assert built["units"][0]["lessons"][0]["questions"][0]["images"][0] == {"file": "a.webp"}  # input untouched
    built["units"][0]["exam"]["ready"] = False
    assert lessons.public_manifest(built)["units"][0]["exam"] == {"id": "u1-exam", "title": "Color exam", "ready": False}


# -- grading -------------------------------------------------------------------


def test_grade_lesson_needs_every_answer_right():
    lesson = clean()[0]["units"][0]["lessons"][0]
    assert lessons.grade_lesson(lesson, {"u1-l1-q1": "B", "u1-l1-q2": "B"}) == {"total": 2, "correct": 2, "complete": True}
    assert lessons.grade_lesson(lesson, {"u1-l1-q1": "B"}) == {"total": 2, "correct": 1, "complete": False}
    assert lessons.grade_lesson(lesson, {"u1-l1-q1": "B", "u1-l1-q2": "A"})["complete"] is False
    assert lessons.grade_lesson({"questions": []}, {})["complete"] is False


def exam_answers(right: int, fix_wrong=0):
    answers = {}
    for n in range(1, 6):
        ok = n <= right
        answers[f"u1-x{n}"] = {"issue": "Too many brights" if ok else "No neutral anchor",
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
    answers["u1-x1"]["fix"] = "Add more colour"
    answers["u1-x2"]["issue"] = "No neutral anchor"
    graded = lessons.grade_exam(exam, answers)
    marks = [{key: row[key] for key in ("id", "issueOk", "fixOk", "ok")} for row in graded["results"][:2]]
    assert marks[0] == {"id": "u1-x1", "issueOk": True, "fixOk": False, "ok": False}
    assert marks[1] == {"id": "u1-x2", "issueOk": False, "fixOk": True, "ok": False}
    first = exam["items"][0]
    assert {key: graded["results"][0][key] for key in ("issue", "fix", "why")} == {key: first[key] for key in ("issue", "fix", "why")}
    assert graded["correct"] == 3 and graded["passed"] is False
    assert lessons.grade_exam(exam, {})["correct"] == 0


def test_a_short_exam_passes_when_all_its_items_are_right():
    exam = clean(manifest(n_items=2))[0]["units"][0]["exam"]
    assert lessons.grade_exam(exam, exam_answers(2))["passed"] is True
    assert lessons.grade_exam({"items": []}, {})["passed"] is False


# -- progress ------------------------------------------------------------------


def two_unit_manifest():
    data = manifest()
    data["units"][0]["lessons"].append({"id": "u1-l2", "title": "Brights", "questions": [question(1, "u1-l2")]})
    data["units"].append({"id": "u2", "title": "Fit", "lessons": [
        {"id": "u2-l1", "title": "Proportion", "questions": [question(1, "u2-l1", rule="proportion")]}]})
    return clean(data)[0]


def test_progress_current_lesson_and_locked_exam():
    progress = lessons.school_progress(two_unit_manifest(), [])
    assert progress["current"] == "u1-l1" and progress["judge"] is False and progress["lessonsDone"] == 0
    assert progress["units"][0]["exam"] == {"id": "u1-exam", "ready": True, "unlocked": False, "passed": False}
    assert progress["units"][1]["exam"] is None
    some = lessons.school_progress(two_unit_manifest(), ["lesson:u1-l1"])
    assert some["current"] == "u1-l2" and some["lessonsDone"] == 1
    assert some["units"][0]["lessons"][0]["done"] and some["units"][0]["exam"]["unlocked"] is False


def test_progress_exam_unlocks_then_passes_and_judge_flips():
    refs = ["lesson:u1-l1", "lesson:u1-l2"]
    progress = lessons.school_progress(two_unit_manifest(), refs)
    assert progress["units"][0]["exam"]["unlocked"] is True
    assert progress["current"] == "u2-l1"  # a ready lesson comes before an exam
    all_lessons = lessons.school_progress(two_unit_manifest(), refs + ["lesson:u2-l1"])
    assert all_lessons["current"] == "u1-exam" and all_lessons["judge"] is False
    passed = lessons.school_progress(two_unit_manifest(), refs + ["lesson:u2-l1", "exam:u1"])
    assert passed["current"] is None and passed["judge"] is True
    assert passed["units"][0]["exam"]["passed"] is True and passed["lessonsDone"] == 3


def test_progress_ignores_unready_lessons_for_unlocking():
    data = two_unit_manifest()
    data["units"][0]["lessons"][1]["ready"] = False
    progress = lessons.school_progress(data, ["lesson:u1-l1"])
    assert progress["units"][0]["exam"]["unlocked"] is True
    assert lessons.school_progress({"units": []}, [])["current"] is None
    empty = copy.deepcopy(data)
    empty["units"][0]["lessons"] = []
    assert lessons.school_progress(empty, [])["units"][0]["exam"]["unlocked"] is False


# -- the CSV build -------------------------------------------------------------

HEADER = ("unit,unit_title,lesson,lesson_title,qid,type,prompt,image_1,image_2,options,answer,rule,why,"
          "fix_answer,card_title,card_body,card_swatches,issues")


def write_source(tmp_path, rows):
    src = tmp_path / "src"
    (src / "photos").mkdir(parents=True)
    Image.new("RGB", (400, 300), "red").save(src / "photos" / "look.png")
    (src / "questions.csv").write_text("\n".join([HEADER, *rows]) + "\n")
    return src


def test_build_writes_manifest_and_images(tmp_path):
    src = write_source(tmp_path, [
        "u1,Color,u1-l1,Neutrals,u1-l1-q1,pick,Which?,look.png,swatch:#111111|#eeeeee@60|40,A|B,B,color,Because.,,Anchor,Start neutral,#111111|#eeeeee,",
        "u1,Color,u1-l1,Neutrals,u1-l1-q2,term,What is it?,,,X|Y,X,color,Because.,,,,,",
        "u1,Color,,Color exam,u1-x1,exam,,look.png,,Fix 1|Fix 2|Fix 3,Too many brights,color,Two compete.,Fix 2,,,,Too many brights|No anchor",
    ])
    out = tmp_path / "out"
    assert lessons.main(["build", str(src), "--out", str(out)]) == 0
    data = json.loads((out / "manifest.json").read_text())
    unit = data["units"][0]
    first = unit["lessons"][0]
    assert first["ready"] and first["card"] == {"title": "Anchor", "body": "Start neutral", "swatches": ["#111111", "#eeeeee"]}
    assert first["questions"][0]["images"] == [{"file": "u1-l1-q1.webp"}, {"swatches": ["#111111", "#eeeeee"], "weights": [60, 40]}]
    assert unit["exam"]["issues"] == ["Too many brights", "No anchor"] and unit["exam"]["ready"]
    assert unit["exam"]["items"][0]["image"] == {"file": "u1-x1.webp"} and unit["exam"]["items"][0]["fix"] == "Fix 2"
    with Image.open(out / "images" / "u1-l1-q1.webp") as image:
        assert image.size == (900, 1200)
    assert (out / "images" / "u1-x1.webp").is_file()


def test_build_reports_errors_with_csv_row_numbers(tmp_path, capsys):
    src = write_source(tmp_path, [
        "u1,Color,u1-l1,Neutrals,u1-l1-q1,pick,Ok?,,,A|B,B,color,Fine.,,,,,",
        "u1,Color,u1-l1,Neutrals,u1-l1-q2,pick,Bad answer?,,,A|B,C,color,Fine.,,,,,",
        "u1,Color,u1-l1,Neutrals,u1-l1-q3,pick,Missing photo?,nope.png,,A|B,A,color,Fine.,,,,,",
        "u1,Color,u1-l1,Neutrals,u1-l1-q4,pick,Bad swatch?,swatch:#12@x,,A|B,A,color,Fine.,,,,,",
    ])
    out = tmp_path / "out"
    assert lessons.main(["build", str(src), "--out", str(out)]) == 1
    err = capsys.readouterr().err
    assert "row 3: u1-l1-q2: answer is not one of the options" in err
    assert "row 4: u1-l1-q3: photo nope.png is not in" in err
    assert "row 5: u1-l1-q4" in err and "row 2" not in err
    data = json.loads((out / "manifest.json").read_text())
    assert [q["id"] for q in data["units"][0]["lessons"][0]["questions"]] == ["u1-l1-q1"]


def test_build_with_missing_columns_or_file_fails_cleanly(tmp_path, capsys):
    (tmp_path / "bad").mkdir()
    (tmp_path / "bad" / "questions.csv").write_text("unit,qid\nu1,u1-l1-q1\n")
    assert lessons.main(["build", str(tmp_path / "bad"), "--out", str(tmp_path / "o1")]) == 1
    assert "missing columns" in capsys.readouterr().err
    assert lessons.main(["build", str(tmp_path / "none"), "--out", str(tmp_path / "o2")]) == 1


# -- routes --------------------------------------------------------------------


@pytest.fixture
def school(monkeypatch):
    data = clean(manifest())[0]
    data["units"][0]["lessons"].append({"id": "u1-l2", "title": "Later", "questions": [], "ready": False})
    monkeypatch.setattr(lessons, "load_manifest", lambda path=None: data)
    return data


def grant(supabase, paid=10, streak=2):
    return supabase.post(f"{REST}/rpc/aura_grant_lesson").mock(
        return_value=httpx.Response(200, json={"paid": paid, "streak": streak})
    )


def test_lessons_need_a_signed_in_player_and_return_the_public_manifest(client, supabase, school):
    assert client.get("/api/lessons").status_code == 401
    body = client.get("/api/lessons", headers=AUTH).json()
    assert body["units"][0]["lessons"][0]["questions"][0]["answer"] == "B"
    assert body["units"][0]["lessons"][1] == {"id": "u1-l2", "title": "Later", "ready": False}


def test_complete_unknown_or_unready_lesson_is_404(client, supabase, school):
    for lesson_id in ("u9-l1", "u1-l2"):
        assert client.post(f"/api/lessons/{lesson_id}/complete", headers=AUTH, json={"answers": {}}).status_code == 404


def test_complete_incomplete_lesson_is_400_and_pays_nothing(client, supabase, school):
    route = grant(supabase)
    response = client.post("/api/lessons/u1-l1/complete", headers=AUTH, json={"answers": {"u1-l1-q1": "B", "u1-l1-q2": "A"}})
    assert response.status_code == 400 and response.json()["detail"] == "Finish every question first."
    assert not route.called


def test_complete_pays_for_the_token_user_with_the_right_ref_and_amount(client, supabase, school):
    route = grant(supabase, paid=10, streak=3)
    response = client.post(
        "/api/lessons/u1-l1/complete", headers=AUTH,
        json={"answers": {"u1-l1-q1": "B", "u1-l1-q2": "B"}, "p_user_id": OTHER, "user_id": OTHER},
    )
    assert response.status_code == 200
    assert response.json() == {"paid": 10, "streak": 3, "correct": 2, "total": 2}
    request = route.calls.last.request
    assert request.headers["authorization"] == "Bearer service"
    assert json.loads(request.content) == {"p_user_id": USER_ID, "p_ref": "lesson:u1-l1", "p_amount": rules.LESSON_REWARD}


def test_complete_rejects_oversized_answers(client, supabase, school):
    answers = {f"q{n}": "A" for n in range(51)}
    assert client.post("/api/lessons/u1-l1/complete", headers=AUTH, json={"answers": answers}).status_code == 422
    assert client.post("/api/lessons/u1-l1/complete", headers=AUTH, json={"answers": {"u1-l1-q1": "x" * 300}}).status_code == 400


def read_rewards(supabase, refs):
    return supabase.get(f"{REST}/aura_rewards").mock(return_value=httpx.Response(200, json=[{"ref": r} for r in refs]))


def exam_body(right):
    return {"answers": exam_answers(right)}


def test_exam_unknown_unit_is_404(client, supabase, school):
    assert client.post("/api/exams/u9/submit", headers=AUTH, json=exam_body(5)).status_code == 404


def test_locked_exam_is_403(client, supabase, school):
    reads = read_rewards(supabase, [])
    route = grant(supabase)
    response = client.post("/api/exams/u1/submit", headers=AUTH, json=exam_body(5))
    assert response.status_code == 403 and response.json()["detail"] == "Finish the unit's lessons first."
    params = reads.calls.last.request.url.params
    assert params["user_id"] == f"eq.{USER_ID}" and params["kind"] == "eq.lesson"
    assert reads.calls.last.request.headers["authorization"] == "Bearer player-jwt"
    assert not route.called


def test_passing_the_exam_pays_exam_reward_for_the_token_user(client, supabase, school):
    read_rewards(supabase, ["lesson:u1-l1"])
    route = grant(supabase, paid=40, streak=4)
    response = client.post("/api/exams/u1/submit", headers=AUTH, json={**exam_body(4), "user_id": OTHER})
    body = response.json()
    assert response.status_code == 200
    assert (body["passed"], body["correct"], body["total"], body["paid"], body["streak"]) == (True, 4, 5, 40, 4)
    assert [r["ok"] for r in body["results"]] == [True, True, True, True, False]
    assert json.loads(route.calls.last.request.content) == {
        "p_user_id": USER_ID, "p_ref": "exam:u1", "p_amount": rules.EXAM_REWARD}


def test_failing_the_exam_pays_nothing(client, supabase, school):
    read_rewards(supabase, ["lesson:u1-l1"])
    route = grant(supabase)
    body = client.post("/api/exams/u1/submit", headers=AUTH, json=exam_body(3)).json()
    assert body["passed"] is False and body["correct"] == 3 and body["paid"] == 0 and body["streak"] is None
    assert not route.called


# -- rules ---------------------------------------------------------------------


def test_school_rules_constants():
    assert (rules.LESSON_REWARD, rules.EXAM_REWARD, rules.EXAM_PASS, rules.PHOTO_BONUS) == (10, 40, 4, 5)
    assert rules.RULE_TAGS == ("color", "proportion", "silhouette", "fit", "occasion")
    assert rules.CRITIQUE_TAGS == rules.RULE_TAGS + ("theme",)


def test_critiques_accept_the_new_tags(client, supabase):
    route = supabase.post(f"{REST}/rpc/aura_add_vote_critique").mock(return_value=httpx.Response(200, json={"id": "c"}))
    vote = "55555555-5555-4555-8555-555555555555"
    body = {"vote_id": vote, "tags": ["Proportion", "silhouette", "bogus"]}
    assert client.post("/api/critiques", headers=AUTH, json=body).status_code == 200
    assert json.loads(route.calls.last.request.content)["p_tags"] == ["proportion", "silhouette"]
