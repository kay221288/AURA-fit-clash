"""Weekly themed-challenge scheduling."""

from __future__ import annotations

import json
from dataclasses import replace
from datetime import datetime, timezone

import httpx
import pytest
import respx

from aura import jobs
from aura.config import Settings
from aura.ai.gemini import GeminiUnavailable, ThemeIdea
from aura.jobs import FALLBACK_THEMES, fallback_themes, run_tick, week_monday, week_slots
from aura.supabase import Supabase

URL = "https://example.supabase.co"


def utc(*args) -> datetime:
    return datetime(*args, tzinfo=timezone.utc)


# -- week maths ---------------------------------------------------------------


def test_week_monday():
    assert week_monday(utc(2026, 11, 14, 15)) == utc(2026, 11, 9)
    assert week_monday(utc(2026, 11, 9, 0, 0)) == utc(2026, 11, 9)


def test_normal_week_slots():
    """Early in the week: entries close Saturday 00:00, voting ends next Monday 00:00."""
    slots = week_slots(utc(2026, 11, 9, 8), 2)
    assert [s.key for s in slots] == ["2026-W46-1", "2026-W46-2"]
    assert slots[0].entries_close_at == utc(2026, 11, 14)
    assert slots[0].ends_at == utc(2026, 11, 16)


def test_default_is_one_slot_per_week():
    assert Settings(supabase_url="", anon_key="").themes_per_week == 1


def test_late_week_stretches_to_minimum_hours():
    """Saturday noon: entries stay open 24h, and voting gets at least 48h."""
    (slot,) = week_slots(utc(2026, 11, 14, 12), 1)
    assert slot.entries_close_at == utc(2026, 11, 15, 12)
    assert slot.ends_at == utc(2026, 11, 17, 12)


def test_late_close_but_voting_still_ends_monday_when_it_fits():
    """Thursday noon: Saturday 00:00 is over 24h away, so it stands and Monday 00:00 still ends voting."""
    (slot,) = week_slots(utc(2026, 11, 12, 12), 1)
    assert slot.entries_close_at == utc(2026, 11, 14)
    assert slot.ends_at == utc(2026, 11, 16)


@pytest.mark.parametrize("now", [utc(2026, 12, 31, 10), utc(2027, 1, 1, 10)])
def test_iso_year_boundary_uses_iso_year(now):
    """2026 has 53 ISO weeks, so both days belong to 2026-W53, not 2027-W01."""
    (slot,) = week_slots(now, 1)
    assert slot.key == "2026-W53-1"


def test_first_days_of_next_iso_year():
    assert week_slots(utc(2027, 1, 4, 1), 1)[0].key == "2027-W01-1"


def test_slot_count():
    assert week_slots(utc(2026, 11, 9), 0) == []
    assert len(week_slots(utc(2026, 11, 9), 5)) == 5


# -- fallback themes ----------------------------------------------------------


def test_fallback_rotates_by_week():
    assert fallback_themes(utc(2026, 11, 9), 2) != fallback_themes(utc(2026, 11, 16), 2)
    assert fallback_themes(utc(2026, 11, 9), 2) == fallback_themes(utc(2026, 11, 13), 2)


def test_fallback_avoids_recent_themes_case_insensitively():
    base = fallback_themes(utc(2026, 11, 9), 2)
    avoided = fallback_themes(utc(2026, 11, 9), 2, [base[0].theme.upper()])
    assert base[0] not in avoided and len(avoided) == 2


def test_fallback_ignores_avoid_list_when_too_few_remain():
    avoid = [idea.theme for idea in FALLBACK_THEMES]
    assert len(fallback_themes(utc(2026, 11, 9), 2, avoid)) == 2


# -- run_tick -----------------------------------------------------------------


class FakeGemini:
    model = "fake"

    def __init__(self, ideas=None, error=None, enabled=True):
        self.ideas, self.error, self.enabled = ideas or [], error, enabled

    async def theme_ideas(self, count, avoid):
        if self.error:
            raise self.error
        return self.ideas


@pytest.fixture
def mock():
    with respx.mock(assert_all_called=False, assert_all_mocked=True) as router:
        yield router


def mock_clashes(mock, existing_slots=(), recent=()):
    def respond(request):
        if "auto_slot" in request.url.params["select"]:
            return httpx.Response(200, json=[{"auto_slot": s} for s in existing_slots])
        return httpx.Response(200, json=[{"theme": t} for t in recent])

    return mock.get(f"{URL}/rest/v1/clashes").mock(side_effect=respond)


async def tick(settings, gemini=None, now=utc(2026, 11, 9, 8)):
    async with httpx.AsyncClient() as http:
        return await run_tick(Supabase(settings, http), settings, gemini, now)


def rpc_args(route):
    return [json.loads(call.request.content) for call in route.calls]


async def test_skips_without_service_key(settings, mock):
    report = await tick(replace(settings, service_role_key=""))
    assert "SERVICE_ROLE" in report.skipped and report.created == []
    assert mock.calls.call_count == 0


async def test_skips_when_themes_per_week_is_zero(settings, mock):
    assert "0" in (await tick(replace(settings, themes_per_week=0))).skipped


async def test_creates_only_missing_slots_with_service_key(settings, mock):
    mock_clashes(mock, existing_slots=["2026-W46-1"])
    rpc = mock.post(f"{URL}/rest/v1/rpc/aura_create_themed_challenge").mock(return_value=httpx.Response(200, json={}))
    report = await tick(settings)
    assert report.created == ["2026-W46-2"] and report.existing == ["2026-W46-1"]
    (args,) = rpc_args(rpc)
    assert args["p_slot"] == "2026-W46-2"
    assert args["p_entries_close_at"].startswith("2026-11-14T00:00")
    assert rpc.calls.last.request.headers["authorization"] == "Bearer service"


async def test_nothing_to_do_when_all_slots_exist(settings, mock):
    mock_clashes(mock, existing_slots=["2026-W46-1", "2026-W46-2"])
    rpc = mock.post(f"{URL}/rest/v1/rpc/aura_create_themed_challenge")
    report = await tick(settings)
    assert report.created == [] and len(report.existing) == 2 and rpc.call_count == 0


async def test_uses_gemini_ideas_when_available(settings, mock):
    mock_clashes(mock)
    rpc = mock.post(f"{URL}/rest/v1/rpc/aura_create_themed_challenge").mock(return_value=httpx.Response(200, json={}))
    gemini = FakeGemini([ThemeIdea("Cozy Layers", "cozy"), ThemeIdea("Red Alert", "red")])
    report = await tick(settings, gemini)
    assert report.themes_from == "gemini"
    assert [a["p_theme"] for a in rpc_args(rpc)] == ["cozy", "red"]


@pytest.mark.parametrize(
    "gemini",
    [None, FakeGemini(enabled=False), FakeGemini(error=GeminiUnavailable("quota")), FakeGemini([ThemeIdea("Only one", "one")])],
)
async def test_falls_back_to_built_in_themes(settings, mock, gemini):
    mock_clashes(mock)
    rpc = mock.post(f"{URL}/rest/v1/rpc/aura_create_themed_challenge").mock(return_value=httpx.Response(200, json={}))
    report = await tick(settings, gemini)
    assert report.themes_from == "built-in" and len(report.created) == 2
    built_in = {idea.theme for idea in FALLBACK_THEMES}
    assert {a["p_theme"] for a in rpc_args(rpc)} <= built_in


async def test_recent_themes_are_avoided_in_fallback(settings, mock):
    first = fallback_themes(utc(2026, 11, 9), 2)[0].theme
    mock_clashes(mock, recent=[first])
    rpc = mock.post(f"{URL}/rest/v1/rpc/aura_create_themed_challenge").mock(return_value=httpx.Response(200, json={}))
    await tick(settings)
    assert first not in [a["p_theme"] for a in rpc_args(rpc)]


async def test_rpc_error_on_one_slot_does_not_stop_the_others(settings, mock):
    mock_clashes(mock)
    rpc = mock.post(f"{URL}/rest/v1/rpc/aura_create_themed_challenge").mock(
        side_effect=[httpx.Response(409, json={"message": "slot taken"}), httpx.Response(200, json={})]
    )
    report = await tick(settings)
    assert report.created == ["2026-W46-2"] and rpc.call_count == 2


# -- CLI ----------------------------------------------------------------------


def test_cli_plan_output(settings, monkeypatch, capsys):
    monkeypatch.setattr(jobs, "get_settings", lambda: settings)
    assert jobs.main(["plan", "--count", "2"]) == 0
    lines = capsys.readouterr().out.strip().splitlines()
    assert len(lines) == 2
    assert lines[0].startswith("20") and "-1: entries close" in lines[0]
    assert "voting ends" in lines[0] and "fallback theme:" in lines[0]
    assert "-2: " in lines[1]


def test_cli_plan_defaults_to_settings_count(settings, monkeypatch, capsys):
    monkeypatch.setattr(jobs, "get_settings", lambda: replace(settings, themes_per_week=3))
    jobs.main(["plan"])
    assert len(capsys.readouterr().out.strip().splitlines()) == 3


def test_cli_tick_needs_supabase_settings(settings, monkeypatch, capsys):
    monkeypatch.setattr(jobs, "get_settings", lambda: replace(settings, supabase_url="", anon_key=""))
    assert jobs.main(["tick"]) == 2
    assert "VITE_SUPABASE_URL" in capsys.readouterr().out
