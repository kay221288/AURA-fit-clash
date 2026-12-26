"""First-run onboarding: the calibration answers and the placement check (pure, no I/O).

The placement check is three pick-one items for skill 3 and 4 players, one attempt. Each item shows
two pictures; the key (which one is right) never leaves the server. So the right answer is not
always the first picture, the order of each item's two pictures is shuffled per player, by a hash of
the player id and the item id. The client sends back option ids ``"1"`` and ``"2"`` (the position it
was shown); ``grade`` undoes the same order.
"""

from __future__ import annotations

import hashlib
from collections.abc import Iterable, Mapping
from typing import Any

from . import rules

C1_PREFIXES = ("lesson:c1-", "exam:c1-")


def skill_of(profile: Mapping[str, Any] | None) -> int:
    value = (profile or {}).get("skill_level")
    return value if isinstance(value, int) and not isinstance(value, bool) else 0


def started_chapter_one(paid_refs: Iterable[str]) -> bool:
    """Has the player been paid for any Chapter I lesson or exam? Then placement is closed."""
    return any(isinstance(ref, str) and (ref == "exam:c1" or ref.startswith(C1_PREFIXES)) for ref in paid_refs)


def calibration(profile: Mapping[str, Any] | None) -> dict[str, Any]:
    profile = profile or {}
    return {
        "done": bool(profile.get("calibrated_at")),
        "skill": profile.get("skill_level"),
        "motivation": profile.get("motivation"),
        "aesthetic": profile.get("aesthetic"),
        "goal": profile.get("daily_goal"),
    }


def placement_state(profile: Mapping[str, Any] | None, paid_refs: Iterable[str]) -> dict[str, bool]:
    """``eligible``: skill 3-4, not taken, no Chapter I work paid. ``taken`` and ``passed`` are the result."""
    profile = profile or {}
    taken = bool(profile.get("placement_taken_at"))
    eligible = (
        skill_of(profile) >= rules.PLACEMENT_MIN_SKILL and not taken and not started_chapter_one(paid_refs)
    )
    return {"eligible": eligible, "taken": taken, "passed": bool(profile.get("placement_passed"))}


def swapped(user_id: str, item_id: str) -> bool:
    """Does this player see item ``item_id`` with its two pictures in reverse order?"""
    digest = hashlib.sha256(f"{user_id}:{item_id}".encode()).digest()
    return bool(digest[0] & 1)


def public_items(placement: Mapping[str, Any], user_id: str) -> dict[str, Any]:
    """The items as this player sees them: no keys, pictures in the player's order, options ``"1"``/``"2"``."""
    items = []
    for item in placement.get("items", []):
        images = list(item["images"])
        if swapped(user_id, item["id"]):
            images.reverse()
        items.append({
            "id": item["id"],
            "options": [{"id": str(position), "image": image} for position, image in enumerate(images, start=1)],
        })
    return {"prompt": placement.get("prompt") or "", "items": items}


def grade(placement: Mapping[str, Any], user_id: str, answers: Mapping[str, str]) -> dict[str, Any]:
    """Count the right picks. ``passed`` needs every item right (the check has three)."""
    total = len(placement.get("items", []))
    score = 0
    for item in placement.get("items", []):
        right = "1" if (item["key"] == "A") != swapped(user_id, item["id"]) else "2"
        score += answers.get(item["id"]) == right
    return {"score": score, "total": total, "passed": total > 0 and score == total}
