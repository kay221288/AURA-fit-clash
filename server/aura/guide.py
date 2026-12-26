"""What a player should do next.

Two small, pure functions over the shaped store (no database, no I/O):

* ``starter_quests`` — the three first steps of the game and whether each is done.
* ``next_move`` — the single best action for this player right now, shown as one
  card with one button on Home. A new player is walked through the starter
  quests in order; after that it points at whatever still pays today.

The order is the game's loop: learn, judge a duel, enter a look (a mirror photo).
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from typing import Any

from . import rules

# key, title, what it means in one line
STARTER_STEPS = (
    ("vote", "Judge your first clash", "Two looks, one pick. Choose the one you'd wear."),
    ("piece", "Add your first piece", "Photograph something you own. It joins your wardrobe."),
    ("look", "Enter your first look", "Wear your pieces, add a mirror photo and join a challenge."),
)


def starter_quests(
    paid_refs: Iterable[str], *, has_voted: bool, has_piece: bool, has_look: bool
) -> list[dict[str, Any]]:
    """The three starter quests. A quest is done once its bonus is paid, or the
    player has already done the thing (players from before the bonus existed)."""
    paid = set(paid_refs)
    already = {"vote": has_voted, "piece": has_piece, "look": has_look}
    return [
        {
            "key": key,
            "label": label,
            "note": note,
            "reward": rules.STARTER_REWARDS[key],
            "done": f"starter:{key}" in paid or already[key],
        }
        for key, label, note in STARTER_STEPS
    ]


def _move(key: str, title: str, body: str, cta: str, reward: str = "", **target: str) -> dict[str, Any]:
    """One move. ``target`` is exactly one of view=, modal= or enter= (a challenge id)."""
    return {"key": key, "title": title, "body": body, "cta": cta, "reward": reward, **target}


def _unlocked(store: Mapping[str, Any], feature: str) -> bool:
    """Is a level-gated feature open (``store["unlocks"]``: closet, clash, duel, layered)?

    A store with no ``unlocks`` is treated as past the closet and clash gates but not the duel one.
    """
    unlocks = store.get("unlocks")
    if unlocks is None:
        return feature in ("closet", "clash")
    return bool(unlocks.get(feature))


def _current_lesson(school: Mapping[str, Any]) -> str | None:
    """``school.current`` when it is a lesson (it is an exam id once the lessons run out)."""
    current = school.get("current")
    lesson_ids = {lesson.get("id") for unit in school.get("units") or [] for lesson in unit.get("lessons") or []}
    return current if current in lesson_ids else None


def _lesson_move() -> dict[str, Any]:
    return _move("lesson", "Take today's lesson", "Two minutes. Keeps your streak.", "Start lesson", view="Learn")


def next_move(store: Mapping[str, Any]) -> dict[str, Any]:
    """The one thing this player should do now. Needs ``matchups`` and ``lobby``
    on the store, so it runs after ``matchmaking.add_rankings``."""
    todo = {quest["key"]: quest for quest in store.get("starter", []) if not quest["done"]}
    duels = len(store.get("matchups") or []) + len(store.get("practice") or [])
    school = store.get("school") or {}
    can_create = _unlocked(store, "duel")
    lobby = store.get("lobby") or {}
    enterable = next(
        (row for row in store.get("challenges") or [] if (lobby.get(row.get("id")) or {}).get("canEnter")), None
    )
    today = store.get("today") or {}
    paid_votes_left = max(0, (today.get("voteCap") or 0) - (today.get("votes") or 0))
    entries_left = max(0, (today.get("entryCap") or 0) - (today.get("entries") or 0))
    # no new lesson to suggest once today's are taken (rules.LESSONS_PER_DAY)
    lesson = _current_lesson(school) if school.get("newLeft", 1) else None

    if lesson and not school.get("lessonsDone"):
        return _lesson_move()
    can_enter = _unlocked(store, "clash") and _unlocked(store, "closet")
    if not can_enter:
        enterable = None
    can_create = can_create and can_enter
    if not _unlocked(store, "closet"):
        # Below level 1 the Wardrobe is locked: lessons first, then judging, which is open to everyone.
        if lesson:
            return _lesson_move()
        if duels and paid_votes_left:
            many = "clash is" if duels == 1 else "clashes are"
            body = f"{duels} {many} waiting for a judge. {paid_votes_left} of your votes still pay today."
            return _move("judge", "Judge clashes", body, "Judge now", f"+{rules.VOTE_REWARD} AURA each", view="Battle")
        streak = store.get("streak") or 0
        return _move("return", "That's today done", f"Come back tomorrow: day {streak + 1} of your streak pays +{rules.streak_reward(streak + 1)} AURA.",
                     "See your lessons", view="Learn")
    if "vote" in todo and duels:
        quest = todo["vote"]
        return _move("first-vote", quest["label"], quest["note"], "Judge a clash", f"+{quest['reward']} AURA", view="Battle")
    if "look" in todo and enterable:
        quest = todo["look"]
        body = f"{quest['note']} Open now: {enterable.get('title') or enterable.get('theme')}."
        return _move("first-look", quest["label"], body, "Enter a look", f"+{quest['reward']} AURA", enter=enterable["id"])
    if "piece" in todo:
        quest = todo["piece"]
        return _move("first-piece", quest["label"], quest["note"], "Add a piece", f"+{quest['reward']} AURA", modal="add-item")
    if duels and paid_votes_left:
        many = "clash is" if duels == 1 else "clashes are"
        body = f"{duels} {many} waiting for a judge. {paid_votes_left} of your votes still pay today."
        return _move("judge", "Judge clashes", body, "Judge now", f"+{rules.VOTE_REWARD} AURA each", view="Battle")
    if enterable and entries_left:
        title = enterable.get("title") or enterable.get("theme") or "an open challenge"
        prize = enterable.get("prize") or ""
        body = f"Entries are open. The most-picked look wins{f' {prize}' if prize else ''}."
        return _move("enter", f"Enter {title}", body, "Enter a look", f"+{rules.ENTRY_REWARD} AURA", enter=enterable["id"])
    if duels:
        body = "You've collected today's vote AURA. Your picks still decide who wins."
        return _move("judge-free", "Keep judging", body, "Judge now", view="Battle")
    if can_create:
        body = "No clash is open. Start one, enter your look, and the community votes."
        return _move("create", "Start a clash", body, "Create a clash", modal="new-challenge")
    if lesson:
        return _lesson_move()
    streak = store.get("streak") or 0
    if not store.get("mirrorToday"):
        body = f"A lesson or a mirror photo keeps your streak: day {streak + 1} pays +{rules.streak_reward(streak + 1)} AURA."
        return _move("mirror", "Post today's fit", body, "Post today's fit", modal="daily-fit")
    tomorrow = rules.streak_reward(streak + 1)
    return _move("return", "That's today done", f"Come back tomorrow: day {streak + 1} of your streak pays +{tomorrow} AURA.",
                 "See your wardrobe", view="Wardrobe")


def crowd_split(raw: Any) -> dict[str, Any] | None:
    """Shape ``aura_pair_split``'s ``{picked, total}`` for the reveal after a pick.

    ``verdict`` drives the combo counter: ``with`` (your pick leads) extends it,
    ``against`` ends it, and ``first`` (nobody else has voted yet) or ``split``
    (an exact tie) leave it alone. Anything malformed is ``None``.
    """
    if not isinstance(raw, Mapping):
        return None
    try:
        picked, total = int(raw.get("picked") or 0), int(raw.get("total") or 0)
    except (TypeError, ValueError):
        return None
    if not 1 <= picked <= total:
        return None
    if total == 1:
        verdict = "first"
    elif picked * 2 > total:
        verdict = "with"
    elif picked * 2 == total:
        verdict = "split"
    else:
        verdict = "against"
    return {"picked": picked, "total": total, "percent": round(100 * picked / total), "verdict": verdict}


TUTORIAL_STEPS = ("calibrate", "lesson", "piece", "vote", "enter")


def tutorial_milestones(store: Mapping[str, Any]) -> dict[str, bool]:
    """Cause-and-effect milestones for the 4-Act C.L.O.S.E.T. tutorial flow.

    Computed purely from player state so contextual micro-tutorials trigger right
    after a player earns them and never drag veteran players through empty views.
    """
    uid = store.get("userId")
    school = store.get("school") or {}
    units = school.get("units") or []
    entries = store.get("entries") or []
    challenges_by_id = {row.get("id"): row for row in store.get("challenges") or [] if row.get("id")}
    settled_results = store.get("settledResults") or []

    lesson_done = (school.get("lessonsDone") or 0) >= 1
    exam_ready = any(
        bool((u.get("exam") or {}).get("unlocked"))
        and bool((u.get("exam") or {}).get("ready"))
        and not bool((u.get("exam") or {}).get("passed"))
        for u in units
    )
    wardrobe_ready = _unlocked(store, "closet") and bool(store.get("wardrobe"))
    my_entries = [row for row in entries if (uid and row.get("user_id") == uid) or row.get("isOwn")]
    clash_settled = any(row.get("challenge_status") == "settled" for row in my_entries) or any(
        bool(row.get("mine")) for row in settled_results
    )
    clash_pending = any(
        row.get("challenge_status") != "settled"
        and not (challenges_by_id.get(row.get("challenge_id")) or {}).get("live")
        for row in my_entries
    )
    return {
        "lessonDone": lesson_done,
        "examReady": exam_ready,
        "wardrobeReady": wardrobe_ready,
        "clashSettled": clash_settled,
        "clashPending": clash_pending,
        "hasOwnWin": any(bool(row.get("mine")) for row in settled_results),
    }


def tutorial(store: Mapping[str, Any]) -> dict[str, Any]:
    """The first-run tutorial: calibrate, a lesson, a wardrobe piece, a vote and a clash entry, in
    that order.

    A step is listed only once it can be done, so the coach never points at something locked:
    ``piece`` needs the Wardrobe (level 1) and ``enter`` also needs Chapter I. Voting is always open.

    Each step is done from what the player has, never from a flag, so a player who
    did a step before the tutorial existed (or in another tab) finds it ticked.
    ``enter`` names the clash to join: one already holding a look first, so the
    player's entry starts a duel. ``create`` is set when nothing is open but the
    player has reached the duel level. Whether the tutorial is on lives in the browser.
    """
    starter = {quest["key"]: quest["done"] for quest in store.get("starter", [])}
    lobby = store.get("lobby") or {}
    open_now = [row for row in store.get("challenges") or [] if (lobby.get(row.get("id")) or {}).get("canEnter")]
    open_now.sort(key=lambda row: -((lobby.get(row.get("id")) or {}).get("looks") or 0))
    uid = store.get("userId")
    own_entry = any(
        (entry.get("user_id") == uid if uid else entry.get("user_id") is None) or entry.get("isOwn")
        for entry in store.get("entries") or []
    )
    done = {
        "calibrate": bool((store.get("calibration") or {}).get("done", True)),
        "lesson": ((store.get("school") or {}).get("lessonsDone") or 0) >= 1,
        "piece": starter.get("piece", False) or bool(store.get("wardrobe")),
        "vote": starter.get("vote", False) or bool(store.get("votes")) or bool(store.get("practiceVotes")),
        "enter": starter.get("look", False)
        or any((row or {}).get("entered") for row in lobby.values())
        or own_entry,
    }
    closet_open = _unlocked(store, "closet")
    shown = {"piece": closet_open, "enter": closet_open and _unlocked(store, "clash")}
    steps = [{"key": key, "done": done[key]} for key in TUTORIAL_STEPS if shown.get(key, True)]
    by_key = {step["key"]: step for step in steps}
    by_key["vote"]["ready"] = True  # the tutorial brings its own sample clash
    if "enter" in by_key:
        by_key["enter"]["enter"] = open_now[0]["id"] if open_now else None
        by_key["enter"]["create"] = not open_now and _unlocked(store, "duel")
    current = next((step["key"] for step in steps if not step["done"]), None)
    return {"steps": steps, "current": current, "milestones": tutorial_milestones(store)}


DUEL_TUTORIAL_STEPS = ("create", "own")


def duel_tutorial(store: Mapping[str, Any]) -> dict[str, Any]:
    """The second tutorial, once the player reaches the duel level: create one, then enter it.

    ``own`` names the player's open duel to enter. Like the first tutorial, each step is
    read from what the player has; whether it is showing lives in the browser.
    """
    lobby = store.get("lobby") or {}
    made = [row for row in store.get("challenges") or [] if row.get("mine")]
    entered = any((lobby.get(row.get("id")) or {}).get("entered") for row in made)
    to_enter = next((row["id"] for row in made if (lobby.get(row.get("id")) or {}).get("canEnter")), None)
    steps = [{"key": "create", "done": bool(made)}, {"key": "own", "done": entered, "enter": to_enter}]
    current = next((step["key"] for step in steps if not step["done"]), None)
    unlocked = _unlocked(store, "duel") and _unlocked(store, "createClash")  # creating needs Level 2 + Chapter II
    return {"unlocked": unlocked, "steps": steps, "current": current}


def attach(store: dict[str, Any]) -> dict[str, Any]:
    """Add ``nextMove`` and both tutorials to a store that already has matchups and lobby."""
    store["nextMove"] = next_move(store)
    store["tutorial"] = tutorial(store)
    store["duelTutorial"] = duel_tutorial(store)
    return store
