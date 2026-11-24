"""Style School: the lessons, finishing a lesson and taking a unit exam."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import lessons, rules
from ..deps import Player, current_player, get_db, service_db
from ..supabase import Supabase

router = APIRouter(prefix="/api", tags=["school"])


class LessonDone(BaseModel):
    answers: dict[str, str] = Field(default_factory=dict, max_length=50)


class ExamAnswer(BaseModel):
    issue: str = Field("", max_length=200)
    fix: str = Field("", max_length=200)


class ExamIn(BaseModel):
    answers: dict[str, ExamAnswer] = Field(default_factory=dict, max_length=50)


@router.get("/lessons")
async def get_lessons(player: Player = Depends(current_player)) -> dict:
    """The lessons and exams with their answers: the client gives instant feedback."""
    return lessons.public_manifest(lessons.load_manifest())


@router.post("/lessons/{lesson_id}/complete")
async def complete_lesson(
    lesson_id: str,
    body: LessonDone,
    player: Player = Depends(current_player),
    service: tuple[Supabase, str] = Depends(service_db),
) -> dict:
    """Pay a finished lesson once and count the day for the streak. The answers are checked again here."""
    lesson = next(
        (
            lesson
            for unit in lessons.load_manifest()["units"]
            for lesson in unit["lessons"]
            if lesson["id"] == lesson_id and lesson["ready"]
        ),
        None,
    )
    if lesson is None:
        raise HTTPException(404, "That lesson does not exist.")
    graded = lessons.grade_lesson(lesson, body.answers)
    if not graded["complete"]:
        raise HTTPException(400, "Finish every question first.")
    service_client, service_key = service
    result = await service_client.rpc(
        "aura_grant_lesson",
        service_key,
        {"p_user_id": player.id, "p_ref": f"lesson:{lesson_id}", "p_amount": rules.LESSON_REWARD},
    )
    return {"paid": result["paid"], "streak": result["streak"], "correct": graded["correct"], "total": graded["total"]}


@router.post("/exams/{unit_id}/submit")
async def submit_exam(
    unit_id: str,
    body: ExamIn,
    player: Player = Depends(current_player),
    db: Supabase = Depends(get_db),
    service: tuple[Supabase, str] = Depends(service_db),
) -> dict:
    """Grade a unit exam. Passing pays once and counts the day for the streak; nothing else is stored."""
    manifest = lessons.load_manifest()
    unit = next((unit for unit in manifest["units"] if unit["id"] == unit_id), None)
    exam = unit.get("exam") if unit else None
    if not exam or not exam["ready"]:
        raise HTTPException(404, "That exam does not exist.")
    rows = await db.select("aura_rewards", player.token, "ref", {"user_id": player.id, "kind": "lesson"})
    progress = lessons.school_progress(manifest, (row.get("ref") for row in rows))
    state = next(u["exam"] for u in progress["units"] if u["id"] == unit_id)
    if not state["unlocked"]:
        raise HTTPException(403, "Finish the unit's lessons first.")
    graded = lessons.grade_exam(exam, {key: value.model_dump() for key, value in body.answers.items()})
    paid, streak = 0, None
    if graded["passed"]:
        service_client, service_key = service
        result = await service_client.rpc(
            "aura_grant_lesson",
            service_key,
            {"p_user_id": player.id, "p_ref": f"exam:{unit_id}", "p_amount": rules.EXAM_REWARD},
        )
        paid, streak = result["paid"], result["streak"]
    return {
        "passed": graded["passed"],
        "correct": graded["correct"],
        "total": graded["total"],
        "results": graded["results"],
        "paid": paid,
        "streak": streak,
    }
