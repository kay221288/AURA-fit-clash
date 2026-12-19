"""Shared fixtures: settings, image factories, the app and mocked Supabase."""

from __future__ import annotations

import io

import httpx
import numpy as np
import pytest
import respx
from fastapi.testclient import TestClient
from PIL import Image

from aura.config import Settings
from aura.main import create_app

SUPABASE = "https://example.supabase.co"
USER_ID = "11111111-1111-4111-8111-111111111111"
TOKEN = "player-jwt"
AUTH = {"Authorization": f"Bearer {TOKEN}"}


@pytest.fixture
def settings(tmp_path) -> Settings:
    return Settings(
        supabase_url=SUPABASE,
        anon_key="anon",
        service_role_key="service",
        gemini_api_key="g",
        catalog_dir=tmp_path / "catalog",
        static_dir=tmp_path / "dist",
        run_jobs=False,
        themes_per_week=2,
        landing=True,
    )


# -- image factories ---------------------------------------------------------


def _encode(image: Image.Image, fmt: str, **kwargs) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, format=fmt, **kwargs)
    return buffer.getvalue()


@pytest.fixture
def make_jpeg():
    def make(size=(64, 48), color=(200, 30, 30)) -> bytes:
        return _encode(Image.new("RGB", size, color), "JPEG")

    return make


@pytest.fixture
def make_png_alpha():
    def make(size=(40, 40)) -> bytes:
        return _encode(Image.new("RGBA", size, (10, 200, 10, 0)), "PNG")

    return make


@pytest.fixture
def make_exif_jpeg():
    """A 60x30 JPEG tagged "rotate 90 degrees" so it should become 30x60."""

    def make(orientation: int = 6) -> bytes:
        image = Image.new("RGB", (60, 30), (0, 0, 255))
        exif = Image.Exif()
        exif[0x0112] = orientation
        exif[0x010F] = "SecretCamera"
        return _encode(image, "JPEG", exif=exif.tobytes())

    return make


@pytest.fixture
def garbage() -> bytes:
    return b"this is definitely not an image" * 10


@pytest.fixture
def jpeg() -> bytes:
    """A small but textured photo: a flat colour would fail the selfie blur check."""
    noise = np.random.default_rng(7).integers(0, 256, (48, 64, 3), dtype=np.uint8)
    return _encode(Image.fromarray(noise, "RGB"), "JPEG", quality=95)


# -- app and mocked Supabase -------------------------------------------------


@pytest.fixture
def supabase():
    """A respx router that answers GET /auth/v1/user and fails on anything unmocked."""
    with respx.mock(assert_all_called=False, assert_all_mocked=True) as router:
        router.get(f"{SUPABASE}/auth/v1/user").mock(
            return_value=httpx.Response(200, json={"id": USER_ID, "email": "ana@example.com"})
        )
        yield router


@pytest.fixture
def app(settings, supabase):
    return create_app(settings, start_jobs=False)


@pytest.fixture
def client(app):
    """A TestClient inside its context manager, so the lifespan has run."""
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture(autouse=True)
def _no_gemini_retry_wait(monkeypatch):
    """Gemini retries overloads with a short pause; tests skip the wait."""
    import aura.ai.gemini as gemini_module

    async def instant(_seconds):
        return None

    monkeypatch.setattr(gemini_module.asyncio, "sleep", instant)


def pytest_configure(config):
    config.addinivalue_line("markers", "real_level: do not stub the level gate; the test reads the profile itself")


@pytest.fixture(autouse=True)
def _player_is_level_five(request, monkeypatch):
    """Route tests are about their own route: the gates read the player as a top-level one past Chapter I."""
    if request.node.get_closest_marker("real_level"):
        return

    async def top(_db, _player):
        return 5

    async def past_chapter_one(_db, _player, _what):
        return None

    async def past_vote_gate(_db, _player):
        return None

    import aura.routes.arena as arena_module
    import aura.routes.common as common_module

    monkeypatch.setattr(common_module, "player_level", top)
    monkeypatch.setattr(arena_module, "require_clash", past_chapter_one)
    monkeypatch.setattr(arena_module, "require_create_clash", past_vote_gate)
    monkeypatch.setattr(arena_module, "require_vote", past_vote_gate)
