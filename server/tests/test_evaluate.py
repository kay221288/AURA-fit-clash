"""Evaluation harness tests: pure metrics, fixture loading, fake Gemini runs."""

import json

import pytest
from PIL import Image

from aura import evaluate
from aura.ai.gemini import FitVerdict, GeminiUnavailable, TidyVerdict


def test_binary_metrics():
    m = evaluate.binary_metrics([True, True, False, False, True], [True, False, False, True, True])
    assert (m["tp"], m["fp"], m["fn"], m["tn"]) == (2, 1, 1, 1)
    assert m["accuracy"] == pytest.approx(0.6)
    assert m["precision"] == pytest.approx(2 / 3)
    assert m["recall"] == pytest.approx(2 / 3)
    assert m["f1"] == pytest.approx(2 / 3)


def test_binary_metrics_empty_is_zero():
    m = evaluate.binary_metrics([False], [False])
    assert m["precision"] == 0.0 and m["recall"] == 0.0 and m["f1"] == 0.0 and m["accuracy"] == 1.0


def test_confusion():
    c = evaluate.confusion(["top", "top", "shoes"], ["top", "shoes", "shoes"])
    assert c == {"shoes": {"shoes": 1, "top": 0}, "top": {"shoes": 1, "top": 1}}
    assert evaluate.confusion(["pass"], ["fail"], evaluate.VERDICTS)["pass"]["fail"] == 1


def test_percentile():
    assert evaluate.percentile([], 50) == 0.0
    assert evaluate.percentile([5], 95) == 5
    assert evaluate.percentile([1, 2, 3, 4], 50) == 2.5
    assert evaluate.percentile([1, 2, 3, 4, 5], 95) == pytest.approx(4.8)


def write_image(path):
    Image.new("RGB", (20, 20), "white").save(path)


def test_load_fixtures(tmp_path):
    (tmp_path / "labels.csv").write_text("file,is_clothing,messy,category\na.jpg,true,false,top\nb.jpg,false,TRUE,\n")
    rows = evaluate.load_tidy_labels(tmp_path)
    assert rows[0] == {"file": "a.jpg", "is_clothing": True, "messy": False, "category": "top"}
    assert rows[1]["messy"] is True and rows[1]["category"] is None
    (tmp_path / "cases.json").write_text(json.dumps([{"worn": "w.jpg", "pieces": [], "expected": "pass"}]))
    assert evaluate.load_fit_cases(tmp_path)[0]["expected"] == "pass"
    (tmp_path / "cases.json").write_text(json.dumps([{"worn": "w.jpg", "pieces": [], "expected": "maybe"}]))
    with pytest.raises(ValueError):
        evaluate.load_fit_cases(tmp_path)


class FakeGemini:
    def __init__(self, fail_first=0, message="Gemini free-tier limit reached."):
        self.calls = 0
        self.fail_first = fail_first
        self.message = message

    async def tidy_check(self, photo):
        self.calls += 1
        if self.calls <= self.fail_first:
            raise GeminiUnavailable(self.message)
        return TidyVerdict(is_clothing=True, messy=True, category="top", description="x")

    async def verify_fit(self, pieces, worn):
        return FitVerdict(verdict="pass", reason="ok")


async def no_sleep(seconds):
    no_sleep.slept.append(seconds)

no_sleep.slept = []


async def test_run_tidy(tmp_path):
    for name in ("a.jpg", "b.jpg"):
        write_image(tmp_path / name)
    rows = [
        {"file": "a.jpg", "is_clothing": True, "messy": True, "category": "top"},
        {"file": "b.jpg", "is_clothing": True, "messy": False, "category": "shoes"},
    ]
    report = await evaluate.run_tidy(FakeGemini(), rows, tmp_path, no_sleep)
    assert report["evaluated"] == 2 and not report["errors"]
    assert report["messy"]["tp"] == 1 and report["messy"]["fp"] == 1
    assert report["category_confusion"]["shoes"]["top"] == 1
    assert report["is_clothing_accuracy"] == 1.0
    assert "messy" in evaluate.render(report)


async def test_retry_on_rate_limit(tmp_path):
    write_image(tmp_path / "a.jpg")
    no_sleep.slept.clear()
    fake = FakeGemini(fail_first=2)
    rows = [{"file": "a.jpg", "is_clothing": True, "messy": True, "category": "top"}]
    report = await evaluate.run_tidy(fake, rows, tmp_path, no_sleep)
    assert report["evaluated"] == 1 and fake.calls == 3
    assert no_sleep.slept == [2.0, 4.0]


async def test_non_rate_limit_error_is_not_retried(tmp_path):
    write_image(tmp_path / "a.jpg")
    fake = FakeGemini(fail_first=5, message="Gemini returned 500")
    rows = [{"file": "a.jpg", "is_clothing": True, "messy": True, "category": "top"}]
    report = await evaluate.run_tidy(fake, rows, tmp_path, no_sleep)
    assert fake.calls == 1 and len(report["errors"]) == 1 and report["evaluated"] == 0


async def test_gives_up_after_max_attempts(tmp_path):
    write_image(tmp_path / "a.jpg")
    fake = FakeGemini(fail_first=99)
    rows = [{"file": "a.jpg", "is_clothing": True, "messy": True, "category": "top"}]
    report = await evaluate.run_tidy(fake, rows, tmp_path, no_sleep)
    assert fake.calls == evaluate.MAX_ATTEMPTS and len(report["errors"]) == 1


async def test_run_fit(tmp_path):
    for name in ("w.jpg", "p.jpg"):
        write_image(tmp_path / name)
    pieces = [{"file": "p.jpg", "label": "Top"}]
    cases = [
        {"worn": "w.jpg", "pieces": pieces, "expected": "pass"},
        {"worn": "w.jpg", "pieces": pieces, "expected": "fail"},
    ]
    report = await evaluate.run_fit(FakeGemini(), cases, tmp_path, no_sleep)
    assert report["confusion"]["fail"]["pass"] == 1
    assert report["false_accept_rate"] == 1.0 and report["false_reject_rate"] == 0.0
    assert "false-accept" in evaluate.render(report)


def test_main_exits_2_without_key(monkeypatch, tmp_path, capsys):
    from aura.config import Settings

    monkeypatch.setattr(evaluate, "get_settings", lambda: Settings(supabase_url="", anon_key=""))
    assert evaluate.main(["tidy", "--fixtures", str(tmp_path)]) == 2
    assert "GEMINI_API_KEY" in capsys.readouterr().err
