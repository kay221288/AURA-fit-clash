"""Style Academy: the lessons, finishing a lesson and taking a chapter exam."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import lessons, rules
from ..deps import Player, current_player, get_db, service_db
from ..supabase import Supabase

router = APIRouter(prefix="/api", tags=["school"])

DAILY_CAP = "Two new lessons a day. More tomorrow."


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
    """A replay is always allowed (it pays nothing); a new lesson needs a free slot today.

    ``aura_grant_lesson`` enforces the same cap under a lock; this answers early with a 429.
    """
    if ref not in paid and not lessons.new_left(today_refs):
        raise HTTPException(429, DAILY_CAP)


async def _grant(service: tuple[Supabase, str], player: Player, ref: str, amount: int) -> dict[str, Any]:
    service_client, service_key = service
    return await service_client.rpc(
        "aura_grant_lesson", service_key, {"p_user_id": player.id, "p_ref": ref, "p_amount": amount}
    )


@router.get("/lessons")
async def get_lessons(player: Player = Depends(current_player)) -> dict:
    """The chapters and lessons with their answers: the client gives instant feedback."""
    return lessons.public_manifest(lessons.load_manifest())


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
    progress = lessons.school_progress(manifest, paid)
    state = next(u["exam"] for u in progress["units"] if u["id"] == unit_id)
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
