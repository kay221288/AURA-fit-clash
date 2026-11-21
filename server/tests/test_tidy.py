"""Tidy Check decisions, with a stub in place of Gemini."""

from __future__ import annotations

from types import SimpleNamespace

import pytest

from aura import tidy
from aura.ai.gemini import GeminiUnavailable, TidyVerdict
from aura.tidy import CLEAN, FLAGGED, REJECTED, SKIPPED, SUGGESTED, TidyResult, run_tidy_check


class FakeGemini:
    model = "fake"

    def __init__(self, verdict=None, error=None, enabled=True):
        self.enabled = enabled
        self.verdict, self.error = verdict, error
        self.calls = 0

    async def tidy_check(self, photo: bytes):
        self.calls += 1
        if self.error:
            raise self.error
        return self.verdict


def verdict(**kw):
    base = dict(is_clothing=True, messy=False, category="top", description="white tee", reasons=())
    return TidyVerdict(**{**base, **kw})


async def check(gemini, jpeg, category="top"):
    return await run_tidy_check(jpeg, category, gemini, None, 0.8)


async def test_skipped_without_gemini(jpeg):
    assert (await check(None, jpeg)).status == SKIPPED


async def test_skipped_when_disabled(jpeg):
    fake = FakeGemini(enabled=False)
    assert (await check(fake, jpeg)).status == SKIPPED and fake.calls == 0


async def test_skipped_when_gemini_unavailable(jpeg):
    result = await check(FakeGemini(error=GeminiUnavailable("quota")), jpeg)
    assert result.status == SKIPPED and result.keeps_upload


async def test_rejected_when_not_clothing(jpeg):
    result = await check(FakeGemini(verdict(is_clothing=False, reasons=("a cat",))), jpeg)
    assert result.status == REJECTED and not result.keeps_upload
    assert result.reasons == ("a cat",)


async def test_clean_with_category_note(jpeg):
    result = await check(FakeGemini(verdict(category="bottom")), jpeg, category="top")
    assert result.status == CLEAN
    assert "looks more like a bottom than a top" in result.message


async def test_clean_without_note_when_category_matches(jpeg):
    result = await check(FakeGemini(verdict()), jpeg)
    assert result.message == "Photo check passed."


async def test_suggested_when_catalog_has_a_match(jpeg, monkeypatch):
    match = SimpleNamespace(url="/catalog/tee.png", name="Clean Tee", score=0.91234)

    async def fake_match(photo, category, catalog_dir, threshold):
        return match

    monkeypatch.setattr(tidy, "find_catalog_match", fake_match)
    result = await check(FakeGemini(verdict(messy=True, reasons=("crumpled",))), jpeg)
    assert result.status == SUGGESTED and result.keeps_upload
    assert result.catalog_url == "/catalog/tee.png" and result.catalog_name == "Clean Tee"
    assert result.score == 0.912 and "Clean Tee" in result.message


async def test_flagged_when_messy_without_match(jpeg, monkeypatch):
    async def no_match(*args):
        return None

    monkeypatch.setattr(tidy, "find_catalog_match", no_match)
    result = await check(FakeGemini(verdict(messy=True, reasons=("crumpled pile",))), jpeg)
    assert result.status == FLAGGED and result.keeps_upload
    assert "crumpled pile" in result.message


async def test_flagged_without_reasons_has_default_reason(jpeg, monkeypatch):
    async def no_match(*args):
        return None

    monkeypatch.setattr(tidy, "find_catalog_match", no_match)
    result = await check(FakeGemini(verdict(messy=True)), jpeg)
    assert "hard to read" in result.message


@pytest.mark.parametrize(
    ("status", "keeps"),
    [(CLEAN, True), (FLAGGED, True), (SKIPPED, True), (SUGGESTED, True), (REJECTED, False)],
)
def test_keeps_upload(status, keeps):
    assert TidyResult(status, "m").keeps_upload is keeps


def test_to_json_lists_reasons():
    data = TidyResult(FLAGGED, "m", reasons=("a",)).to_json()
    assert data["reasons"] == ["a"] and data["status"] == FLAGGED


async def test_skipped_when_gemini_never_answers(jpeg, monkeypatch):
    import asyncio

    class Hung(FakeGemini):
        async def tidy_check(self, photo: bytes):
            await asyncio.Event().wait()

    monkeypatch.setattr(tidy, "TIDY_TIMEOUT_S", 0.05)
    result = await check(Hung(), jpeg)
    assert result.status == SKIPPED and result.keeps_upload
