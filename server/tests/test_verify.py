"""Fit verification outcomes and reference loading."""

from __future__ import annotations

from aura.ai.gemini import FitVerdict, GeminiUnavailable
from aura.supabase import SupabaseError
from aura.verify import Verification, load_reference_images, piece_label, rejection_message, verify_entry


class FakeGemini:
    model = "fake"

    def __init__(self, verdict=None, error=None, enabled=True):
        self.enabled, self.verdict, self.error = enabled, verdict, error
        self.seen = None

    async def verify_fit(self, pieces, worn):
        self.seen = (pieces, worn)
        if self.error:
            raise self.error
        return self.verdict


REFS = [("white tee (top)", b"a"), ("blue jeans (bottom)", b"b")]


async def test_skipped_without_gemini(jpeg):
    assert (await verify_entry(None, REFS, jpeg)).status == "skipped"
    assert (await verify_entry(FakeGemini(enabled=False), REFS, jpeg)).status == "skipped"


async def test_skipped_without_references(jpeg):
    result = await verify_entry(FakeGemini(), [], jpeg)
    assert result.status == "skipped" and "no photos" in result.reason


async def test_skipped_when_gemini_fails(jpeg):
    result = await verify_entry(FakeGemini(error=GeminiUnavailable("x")), REFS, jpeg)
    assert result.status == "skipped" and not result.rejected


async def test_pass_maps_matched_numbers_to_labels(jpeg):
    fake = FakeGemini(FitVerdict("pass", "Looks right.", (2, 1, 7)))
    result = await verify_entry(fake, REFS, jpeg)
    assert result.status == "pass" and not result.rejected
    assert result.matched == ("blue jeans (bottom)", "white tee (top)")  # 7 is out of range
    assert result.model == "fake"
    assert fake.seen[0] == REFS
    assert result.to_json()["pieces"] == [{"label": "white tee (top)", "seen": True}, {"label": "blue jeans (bottom)", "seen": True}]


async def test_fail_is_rejected_and_unsure_is_not(jpeg):
    failed = await verify_entry(FakeGemini(FitVerdict("fail", "Extra jacket.", (), ("jacket",))), REFS, jpeg)
    assert failed.rejected and failed.unlisted == ("jacket",)
    assert not (await verify_entry(FakeGemini(FitVerdict("unsure", "Dark.")), REFS, jpeg)).rejected


def test_rejection_message_names_unlisted_items():
    result = Verification("fail", "Try again.", unlisted=("a", "b", "c", "d"))
    message = rejection_message(result)
    assert "shows a, b, c, which" in message  # only the first three are named
    assert message.endswith("Try again.")


def test_rejection_message_without_unlisted():
    assert rejection_message(Verification("fail", "No pieces visible.")) == "Entry not accepted. No pieces visible."


def test_piece_label():
    assert piece_label({"color": "white", "name": "Tee", "category": "top"}) == "white Tee (top)"
    assert piece_label({}) == "piece (item)"


async def test_pieces_follow_indices_when_labels_repeat(jpeg):
    refs = [("black tee (top)", b"a"), ("black tee (top)", b"b")]
    result = await verify_entry(FakeGemini(FitVerdict("fail", "Second tee not worn.", (1,))), refs, jpeg)
    assert [piece["seen"] for piece in result.pieces] == [True, False]


def test_to_json_lists():
    data = Verification("pass", "ok", ("a",), ("b",), "m").to_json()
    assert data["matched"] == ["a"] and data["unlisted"] == ["b"] and data["status"] == "pass"


async def test_load_reference_images_skips_failures(jpeg, tmp_path):
    class FakeDb:
        async def download(self, path, token):
            if path == "u/bad.jpg":
                raise SupabaseError("gone", 404)
            return jpeg

    def reader(url):
        return jpeg if url == "/catalog/ok.png" else None

    items = [
        {"name": "Good", "category": "top", "image_url": "u/good.jpg"},
        {"name": "Bad", "category": "top", "image_url": "u/bad.jpg"},
        {"name": "Cat", "category": "top", "image_url": "/catalog/ok.png"},
        {"name": "Missing cat", "category": "top", "image_url": "/catalog/missing.png"},
        {"name": "No photo", "category": "top", "image_url": None},
    ]
    refs = await load_reference_images(FakeDb(), "tok", items, reader)
    assert [label for label, _ in refs] == ["Good (top)", "Cat (top)"]
    assert all(data[:2] == b"\xff\xd8" for _, data in refs)  # re-encoded as JPEG for the model


async def test_load_reference_images_prefers_the_real_photo_over_an_ai_image(jpeg):
    fetched = []

    class FakeDb:
        async def download(self, path, token):
            fetched.append(path)
            return jpeg

    items = [{"name": "Tee", "category": "top", "image_url": "u/ai.jpg", "photo_url": "u/real.jpg"}]
    await load_reference_images(FakeDb(), "tok", items, lambda url: None)
    assert fetched == ["u/real.jpg"]


async def test_load_reference_images_caps_pieces(jpeg):
    class FakeDb:
        async def download(self, path, token):
            return jpeg

    items = [{"name": str(i), "category": "top", "image_url": f"u/{i}.jpg"} for i in range(12)]
    assert len(await load_reference_images(FakeDb(), "tok", items, lambda url: None)) == 10


async def test_skipped_when_gemini_never_answers(jpeg, monkeypatch):
    import asyncio

    import aura.verify as verify_module

    class Hung(FakeGemini):
        async def verify_fit(self, references, worn):
            await asyncio.Event().wait()

    monkeypatch.setattr(verify_module, "VERIFY_TIMEOUT_S", 0.05)
    assert (await verify_entry(Hung(), REFS, jpeg)).status == "skipped"
