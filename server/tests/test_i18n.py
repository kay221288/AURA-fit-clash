"""Tests for Traditional Mandarin (zh-Hant) localization catalog coverage and secrecy invariants."""

from __future__ import annotations

import json
from pathlib import Path

from aura import i18n, lessons

ROOT = Path(__file__).resolve().parents[2]


def test_zh_hant_catalogs_have_full_coverage_and_valid_placeholders():
    errors = i18n.validate_catalogs(ROOT)
    assert errors == [], "\n".join(errors)


def test_client_lessons_zh_never_leaks_exam_answer_keys():
    les_zh = json.loads((ROOT / "lessons" / "zh-Hant.json").read_text(encoding="utf-8"))
    for item_id, entry in (les_zh.get("examItems") or {}).items():
        leaked = {"issue", "fix", "why"} & set(entry.keys())
        assert not leaked, f"Exam item {item_id} leaked answer keys: {leaked}"


def test_grade_exam_attaches_why_zh_only_after_grading():
    manifest = lessons.load_manifest()
    exam = manifest["units"][0]["exam"]
    public = lessons.public_manifest(manifest)
    pub_item = public["units"][0]["exam"]["items"][0]
    assert "whyZh" not in pub_item
    assert "why" not in pub_item

    answers = {item["id"]: {"issue": item["issue"], "fix": item["fix"]} for item in exam["items"]}
    graded = lessons.grade_exam(exam, answers)
    assert graded["passed"] is True
    for row in graded["results"]:
        assert isinstance(row.get("whyZh"), str) and len(row["whyZh"]) > 0


def test_brand_title_remains_english():
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    assert "<title>AURA — Fit &amp; Clash</title>" in html
    ui = json.loads((ROOT / "src" / "i18n" / "ui.zh-Hant.json").read_text(encoding="utf-8"))
    exact = ui["exact"]
    assert "AURA" not in exact
    assert "AURA — Fit & Clash" not in exact
    assert "AURA Fit & Clash" not in exact
