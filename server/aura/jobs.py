"""Scheduled jobs: auto-generated themed challenges.

Settlement and opening voting run inside Postgres with pg_cron (see the
``20261114120000_python_backend`` migration), so they keep working while the
web server sleeps. This module creates the weekly themed challenges.

Every themed challenge has a *slot* such as ``2026-W46-1``: the ISO week plus
its number in that week. The database refuses a second challenge with the same
slot, so running the job twice, or on several servers at once, is harmless.

It runs three ways, all calling ``run_tick``:

* inside the web server, at startup and every ``AURA_THEME_SECONDS``;
* ``POST /internal/jobs/tick`` with the ``X-Aura-Job-Secret`` header, for an
  external scheduler such as GitHub Actions;
* ``python -m aura.jobs tick`` (or ``aura-jobs tick``) from a terminal.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
from collections.abc import Sequence
from dataclasses import asdict, dataclass
from datetime import datetime, time, timedelta, timezone

import httpx

from .ai.gemini import Gemini, GeminiUnavailable, ThemeIdea
from .ai.groq import Groq
from .config import Settings, get_settings
from .supabase import Supabase, SupabaseError

log = logging.getLogger("aura.jobs")

# Used when Gemini is off or busy. Rotated by week so themes still vary.
FALLBACK_THEMES: tuple[ThemeIdea, ...] = (
    ThemeIdea("Monochrome Moment", "monochrome"),
    ThemeIdea("Weekend Errands, Elevated", "everyday"),
    ThemeIdea("Denim on Denim", "denim"),
    ThemeIdea("Color Story: Burgundy", "color story"),
    ThemeIdea("Night Out, Your Way", "night out"),
    ThemeIdea("Soft Tailoring", "tailoring"),
    ThemeIdea("Street Style Snapshot", "street style"),
    ThemeIdea("Layer It Up", "layering"),
    ThemeIdea("Pattern Clash", "pattern"),
    ThemeIdea("Sunday Brunch", "brunch"),
    ThemeIdea("One Statement Piece", "statement"),
    ThemeIdea("Office, But Make It Fun", "workwear"),
)

ENTRY_DAYS = 5  # entries close on Saturday 00:00 UTC
MIN_ENTRY_HOURS = 24  # a challenge created late in the week still gets a day of entries
MIN_VOTING_HOURS = 48


@dataclass(frozen=True)
class Slot:
    key: str
    entries_close_at: datetime
    ends_at: datetime


@dataclass
class TickReport:
    created: list[str]
    existing: list[str]
    skipped: str = ""
    themes_from: str = ""

    def to_json(self) -> dict:
        return asdict(self)


def week_monday(now: datetime) -> datetime:
    """Monday 00:00 UTC of the ISO week containing ``now``."""
    now = now.astimezone(timezone.utc)
    monday = now.date() - timedelta(days=now.weekday())
    return datetime.combine(monday, time.min, tzinfo=timezone.utc)


def week_prefix(now: datetime) -> str:
    """The ``{year}-W{week}`` prefix of this week's ``auto_slot`` keys."""
    year, week, _ = week_monday(now).isocalendar()
    return f"{year}-W{week:02d}"


def week_slots(now: datetime, count: int) -> list[Slot]:
    """The themed-challenge slots for the week containing ``now``.

    Normally entries close Saturday 00:00 UTC and voting ends the following
    Monday 00:00 UTC. A slot created late in the week is stretched so players
    still get at least a day to enter and two days to vote.
    """
    monday = week_monday(now)
    close = max(monday + timedelta(days=ENTRY_DAYS), now + timedelta(hours=MIN_ENTRY_HOURS))
    end = max(monday + timedelta(days=7), close + timedelta(hours=MIN_VOTING_HOURS))
    return [Slot(f"{week_prefix(now)}-{index}", close, end) for index in range(1, count + 1)]


def fallback_themes(now: datetime, count: int, avoid: Sequence[str] = ()) -> list[ThemeIdea]:
    """Pick ``count`` fallback themes for this week, skipping recent ones."""
    blocked = {theme.lower() for theme in avoid}
    _, week, _ = week_monday(now).isocalendar()
    rotated = FALLBACK_THEMES[week % len(FALLBACK_THEMES) :] + FALLBACK_THEMES[: week % len(FALLBACK_THEMES)]
    fresh = [idea for idea in rotated if idea.theme not in blocked]
    pool = fresh if len(fresh) >= count else list(rotated)
    return pool[:count]


async def recent_themes(db: Supabase, key: str, limit: int = 12) -> list[str]:
    rows = await db.select(
        "clashes",
        key,
        "theme,created_by",
        {"challenge_type": "theme"},
        order="ends_at.desc.nullslast",
        extra={"limit": str(limit)},
    )
    return [row["theme"] for row in rows if row.get("theme")]


async def existing_slots(db: Supabase, key: str, slots: Sequence[Slot]) -> set[str]:
    rows = await db.select("clashes", key, "auto_slot", {"auto_slot": [slot.key for slot in slots]})
    return {row["auto_slot"] for row in rows if row.get("auto_slot")}


async def pick_themes(gemini: Gemini | None, now: datetime, count: int, avoid: Sequence[str]) -> tuple[list[ThemeIdea], str]:
    if gemini is not None and gemini.enabled:
        try:
            ideas = await gemini.theme_ideas(count, avoid)
            if len(ideas) >= count:
                return ideas[:count], "gemini"
        except GeminiUnavailable as exc:
            log.warning("Gemini themes unavailable, using the built-in list: %s", exc)
    return fallback_themes(now, count, avoid), "built-in"


async def run_tick(db: Supabase, settings: Settings, gemini: Gemini | None, now: datetime | None = None) -> TickReport:
    """Make sure this week's themed challenges exist. Safe to run any number of times."""
    now = now or datetime.now(timezone.utc)
    if not settings.has_service_role:
        return TickReport([], [], skipped="SUPABASE_SERVICE_ROLE_KEY is not set.")
    if settings.themes_per_week == 0:
        return TickReport([], [], skipped="AURA_THEMES_PER_WEEK is 0.")
    key = settings.service_role_key
    slots = week_slots(now, settings.themes_per_week)
    have = await existing_slots(db, key, slots)
    missing = [slot for slot in slots if slot.key not in have]
    if not missing:
        return TickReport([], sorted(have))

    ideas, source = await pick_themes(gemini, now, len(missing), await recent_themes(db, key))
    created: list[str] = []
    for slot, idea in zip(missing, ideas):
        try:
            await db.rpc(
                "aura_create_themed_challenge",
                key,
                {
                    "p_slot": slot.key,
                    "p_title": idea.title,
                    "p_theme": idea.theme,
                    "p_entries_close_at": slot.entries_close_at.isoformat(),
                    "p_ends_at": slot.ends_at.isoformat(),
                },
            )
            created.append(slot.key)
        except SupabaseError as exc:
            # Another server may have created this slot a moment ago.
            log.warning("Could not create themed challenge %s: %s", slot.key, exc.message)
    if created:
        log.info("Created themed challenges %s (themes from %s)", ", ".join(created), source)
    return TickReport(created, sorted(have), themes_from=source)


STARTUP_DELAY_S = 30.0  # let the waking user request finish before running startup jobs


async def job_loop(app_state, *, startup_delay: float = STARTUP_DELAY_S) -> None:
    """Background loop used by the web server. Never raises."""
    settings: Settings = app_state.settings
    if startup_delay > 0:
        await asyncio.sleep(startup_delay)
    while True:
        try:
            report = await run_tick(app_state.db, settings, getattr(app_state, "gemini", None))
            if report.skipped:
                log.info("Themed challenges skipped: %s", report.skipped)
        except Exception:
            log.exception("Themed challenge job failed")
        await asyncio.sleep(settings.theme_every_seconds)


# -- command line ------------------------------------------------------------


async def _cli_tick(settings: Settings) -> TickReport:
    async with httpx.AsyncClient(timeout=20) as http:
        db = Supabase(settings, http)
        backup = Groq(settings.groq_api_key, settings.groq_model, http) if settings.groq_api_key else None
        gemini = (
            Gemini(settings.gemini_api_key, settings.gemini_model, http, backup=backup) if settings.has_gemini else None
        )
        return await run_tick(db, settings, gemini)


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="aura-jobs", description="Run AURA's scheduled jobs once.")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("tick", help="create this week's themed challenges if they are missing")
    plan = sub.add_parser("plan", help="show this week's slots without touching the database")
    plan.add_argument("--count", type=int, default=None)
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    settings = get_settings()

    if args.command == "plan":
        now = datetime.now(timezone.utc)
        count = args.count if args.count is not None else settings.themes_per_week
        for slot, idea in zip(week_slots(now, count), fallback_themes(now, count)):
            print(f"{slot.key}: entries close {slot.entries_close_at:%a %d %b %H:%M} UTC, "
                  f"voting ends {slot.ends_at:%a %d %b %H:%M} UTC (fallback theme: {idea.title})")
        return 0

    if not settings.configured:
        print("Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (or SUPABASE_URL / SUPABASE_ANON_KEY).")
        return 2
    report = asyncio.run(_cli_tick(settings))
    print(json.dumps(report.to_json(), indent=2))
    return 1 if report.skipped else 0


if __name__ == "__main__":
    raise SystemExit(main())
