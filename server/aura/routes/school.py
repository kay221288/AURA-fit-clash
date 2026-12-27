"""Style Academy: the lessons, finishing a lesson and taking a chapter exam."""

from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field

from .. import lessons, rules
from ..deps import Player, current_player, get_db, service_db
from ..static_compress import accepts_gzip
from ..supabase import Supabase

router = APIRouter(prefix="/api", tags=["school"])

DAILY_CAP = "One chapter a day. More tomorrow."
EXAM_FIRST = "Pass the last chapter's exam first."


class LessonDone(BaseModel):
    answers: dict[str, str] = Field(default_factory=dict, max_length=50)


class ExamAnswer(BaseModel):
    issue: str = Field("", max_length=200)
    fix: str = Field("", max_length=200)


class ExamIn(BaseModel):
    answers: dict[str, ExamAnswer] = Field(default_factory=dict, max_length=50)


async def _ledger(db: Supabase, player: Player) -> tuple[set[str], list[str]]:
    """The player's paid lesson and exam refs, and the ones paid today (UTC, like the SQL)."""
    rows = await db.select(
        "aura_rewards", player.token, "ref,reward_day", {"user_id": player.id, "kind": ["lesson", "exam"]}
    )
    today = datetime.now(timezone.utc).date().isoformat()
    paid = {row.get("ref") for row in rows if row.get("ref")}
    return paid, [row.get("ref") for row in rows if row.get("reward_day") == today]


def _check_cap(ref: str, paid: set[str], today_refs: list[str]) -> None:
    """A replay is always allowed (it pays nothing). Any new lesson/exam in a different
    chapter than one already worked on or finished today is refused with 429.

    ``aura_grant_lesson`` enforces the same cap under a lock; this answers early with a 429.
    """
    if ref in paid:
        return
    target = rules.chapter_of(ref)
    today_chapters = {
        rules.chapter_of(r)
        for r in today_refs
        if isinstance(r, str) and r.split(":", 1)[0] in ("lesson", "exam")
    }
    if today_chapters and target not in today_chapters:
        raise HTTPException(429, DAILY_CAP)


async def _check_open(db: Supabase, player: Player, lesson_id: str, paid: set[str]) -> None:
    """A new lesson needs every earlier chapter finished, its exam passed (a replay does not).

    The placement flag is read only when the chapter looks closed without it.
    """
    def is_open(placement_passed: bool) -> bool:
        units = lessons.school_progress(lessons.load_manifest(), paid, placement_passed=placement_passed)["units"]
        return next(u["open"] for u in units if any(row["id"] == lesson_id for row in u["lessons"]))

    if is_open(False):
        return
    if not (await _placement_passed(db, player) and is_open(True)):
        raise HTTPException(403, EXAM_FIRST)


async def _placement_passed(db: Supabase, player: Player) -> bool:
    rows = await db.select("profiles", player.token, "placement_passed", {"id": player.id})
    return bool(rows and rows[0].get("placement_passed"))


async def _grant(service: tuple[Supabase, str], player: Player, ref: str, amount: int) -> dict[str, Any]:
    service_client, service_key = service
    return await service_client.rpc(
        "aura_grant_lesson", service_key, {"p_user_id": player.id, "p_ref": ref, "p_amount": amount}
    )


LESSONS_CACHE = "private, max-age=3600"


def _etag_matches(header: str | None, etag: str) -> bool:
    if not header:
        return False
    for raw in header.split(","):
        tag = raw.strip()
        if tag == "*" or tag == etag or tag == f"W/{etag}":
            return True
    return False


@router.get("/lessons")
async def get_lessons(request: Request, player: Player = Depends(current_player)) -> Response:
    """The chapters and lessons with their answers: the client gives instant feedback."""
    raw, gz, etag = lessons.public_manifest_payload(lessons.load_manifest())
    base_headers = {"ETag": etag, "Cache-Control": LESSONS_CACHE, "Vary": "Accept-Encoding"}
    if _etag_matches(request.headers.get("if-none-match"), etag):
        return Response(status_code=304, headers=base_headers)
    if len(raw) >= 1000 and accepts_gzip(request.headers.get("accept-encoding")):
        return Response(
            content=gz,
            media_type="application/json",
            headers={**base_headers, "Content-Encoding": "gzip"},
        )
    return Response(content=raw, media_type="application/json", headers=base_headers)


@router.post("/lessons/{lesson_id}/complete")
async def complete_lesson(
    lesson_id: str,
    body: LessonDone,
    player: Player = Depends(current_player),
    db: Supabase = Depends(get_db),
    service: tuple[Supabase, str] = Depends(service_db),
) -> dict:
    """Pay a finished lesson once and count the day for the streak. The answers are checked again here.

    A replay is graded the same way and pays nothing.
    """
    lesson = lessons.find_lesson(lessons.load_manifest(), lesson_id)
    if lesson is None:
        raise HTTPException(404, "That lesson does not exist.")
    graded = lessons.grade_lesson(lesson, body.answers)
    if not graded["complete"]:
        raise HTTPException(400, "Finish every question first.")
    ref = f"lesson:{lesson_id}"
    paid, today_refs = await _ledger(db, player)
    if ref not in paid:
        await _check_open(db, player, lesson_id, paid)
    _check_cap(ref, paid, today_refs)
    result = await _grant(service, player, ref, rules.LESSON_REWARD)
    return {"paid": result["paid"], "bonus": result.get("bonus", 0), "streak": result["streak"], "left": result.get("left"),
            "correct": graded["correct"], "total": graded["total"]}


@router.post("/exams/{unit_id}/submit")
async def submit_exam(
    unit_id: str,
    body: ExamIn,
    player: Player = Depends(current_player),
    db: Supabase = Depends(get_db),
    service: tuple[Supabase, str] = Depends(service_db),
) -> dict:
    """Grade a chapter exam. Passing pays once and counts the day for the streak; nothing else is stored.

    A first pass takes one of the day's new-lesson slots, so it is refused (429) when none is left.
    """
    manifest = lessons.load_manifest()
    unit = next((unit for unit in manifest["units"] if unit["id"] == unit_id), None)
    exam = unit.get("exam") if unit else None
    if not exam or not exam["ready"]:
        raise HTTPException(404, "That exam does not exist.")
    paid, today_refs = await _ledger(db, player)
    def exam_state(placement_passed: bool) -> dict[str, Any]:
        progress = lessons.school_progress(manifest, paid, placement_passed=placement_passed)
        return next(u["exam"] for u in progress["units"] if u["id"] == unit_id)

    state = exam_state(False)
    if not state["unlocked"] and unit_id != lessons.SKIPPABLE_UNIT and await _placement_passed(db, player):
        state = exam_state(True)
    if not state["unlocked"]:
        raise HTTPException(403, "Finish the chapter's lessons first.")
    ref = f"exam:{unit_id}"
    _check_cap(ref, paid, today_refs)
    graded = lessons.grade_exam(exam, {key: value.model_dump() for key, value in body.answers.items()})
    earned, streak = 0, None
    if graded["passed"]:
        result = await _grant(service, player, ref, rules.EXAM_REWARD)
        earned, streak = result["paid"], result["streak"]
    return {
        "passed": graded["passed"],
        "correct": graded["correct"],
        "total": graded["total"],
        "results": graded["results"],
        "paid": earned,
        "streak": streak,
    }
