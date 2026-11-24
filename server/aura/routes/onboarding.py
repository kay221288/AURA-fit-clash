"""First-run onboarding: the calibration quiz and the one-attempt placement check."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import guide, lessons, onboarding, rules
from ..deps import Player, current_player, get_db, service_db
from ..matchmaking import add_rankings
from ..state import load_store
from ..supabase import Supabase

router = APIRouter(prefix="/api", tags=["onboarding"])


class CalibrationIn(BaseModel):
    skill: int
    motivation: str = Field(max_length=20)
    aesthetic: str = Field(max_length=20)
    goal: str = Field(max_length=20)


class PlacementIn(BaseModel):
    answers: dict[str, str] = Field(default_factory=dict, max_length=10)


async def _store(db: Supabase, player: Player) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    return guide.attach(add_rankings(await load_store(db, player.token, player.user, now), now))


async def _eligible(db: Supabase, player: Player) -> None:
    """403 unless the player may take the check: skill 3-4, not taken, no Chapter I work paid."""
    profile = await db.select(
        "profiles", player.token, "skill_level,placement_taken_at,placement_passed", {"id": player.id}
    )
    refs = await db.select("aura_rewards", player.token, "ref", {"user_id": player.id, "kind": ["lesson", "exam"]})
    state = onboarding.placement_state(profile[0] if profile else None, (row.get("ref") for row in refs))
    if not state["eligible"]:
        raise HTTPException(403, "The placement check is not open to you.")


@router.post("/calibration")
async def set_calibration(
    body: CalibrationIn, player: Player = Depends(current_player), db: Supabase = Depends(get_db)
) -> dict:
    """Save the four calibration answers as the player (the database checks them again)."""
    options = rules.CALIBRATION
    if (
        body.skill not in options["skill"]
        or body.motivation not in options["motivation"]
        or body.aesthetic not in options["aesthetic"]
        or body.goal not in options["goal"]
    ):
        raise HTTPException(422, "Choose one of the answers.")
    await db.rpc(
        "aura_set_calibration",
        player.token,
        {"p_skill": body.skill, "p_motivation": body.motivation, "p_aesthetic": body.aesthetic, "p_goal": body.goal},
    )
    return {"store": await _store(db, player)}


@router.get("/placement")
async def get_placement(player: Player = Depends(current_player), db: Supabase = Depends(get_db)) -> dict:
    """The three placement items, without keys, in this player's own picture order."""
    await _eligible(db, player)
    placement = lessons.load_placement()
    if not placement["items"]:
        raise HTTPException(404, "The placement check is not available.")
    return onboarding.public_items(placement, player.id)


@router.post("/placement")
async def submit_placement(
    body: PlacementIn,
    player: Player = Depends(current_player),
    db: Supabase = Depends(get_db),
    service: tuple[Supabase, str] = Depends(service_db),
) -> dict:
    """Grade the check here, then record it (once) with the server-only database function.

    The user id comes from the validated token. A pass pays ``rules.PLACEMENT_REWARD`` once and
    counts Chapter I as done; anything less just records the attempt.
    """
    await _eligible(db, player)
    placement = lessons.load_placement()
    if not placement["items"]:
        raise HTTPException(404, "The placement check is not available.")
    graded = onboarding.grade(placement, player.id, body.answers)
    service_client, service_key = service
    paid = await service_client.rpc(
        "aura_record_placement", service_key, {"p_user_id": player.id, "p_passed": graded["passed"]}
    )
    return {
        "score": graded["score"],
        "total": graded["total"],
        "passed": graded["passed"],
        "paid": paid if isinstance(paid, int) else 0,
        "store": await _store(db, player),
    }
