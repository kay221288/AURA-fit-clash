"""Matchmaking, ranking and lobby rules, computed on the server.

The browser used to work these out itself. Moving them here keeps the rules in
one tested place:

* **Matchmaking** pairs two looks from the same challenge once it has two
  looks (it may still be taking entries). It never shows a player their own look or a pair they have already
  voted on. Pairs whose looks have had the fewest matches come first, then
  pairs with the closest Elo ratings, so new looks get seen and close duels
  are favoured.
* **Leaderboard** order is by Elo, but a look only shows its rating after
  ``LEADERBOARD_MIN_MATCHES`` matches.
* **Lobby** works out, for each open challenge, whether this player can still
  enter and what the button should say.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from datetime import datetime
from itertools import combinations
from typing import Any

from . import rules
from .state import DEFAULT_ELO, LEADERBOARD_MIN_MATCHES, epoch_ms

MAX_MATCHUPS = 200
TOP_PICKS = 3


def pair_key(left_id: str, right_id: str) -> str:
    """The key the database uses for a pair: both ids, sorted, joined by ``:``."""
    return ":".join(sorted((str(left_id), str(right_id))))


def _votable(entry: Mapping[str, Any], user_id: str, now_ms: int) -> bool:
    if entry.get("user_id") == user_id or entry.get("challenge_status") not in rules.VOTABLE_STATUSES:
        return False
    ends = entry.get("challenge_ends_at")
    return not ends or epoch_ms(ends) > now_ms


def _pair_order(left: Mapping[str, Any], right: Mapping[str, Any]) -> tuple[int, int]:
    exposure = (left.get("matches") or 0) + (right.get("matches") or 0)
    gap = abs((left.get("elo") or DEFAULT_ELO) - (right.get("elo") or DEFAULT_ELO))
    return exposure, gap


def build_matchups(
    entries: Sequence[Mapping[str, Any]],
    user_id: str,
    voted: Iterable[str],
    now: datetime,
    limit: int = MAX_MATCHUPS,
) -> list[dict[str, str]]:
    """Every pair this player can vote on, best first.

    Returns ``[{"left": id, "right": id, "pairKey": key}, ...]``. The browser
    takes the first pair the player has not skipped in this session.
    """
    now_ms = int(now.timestamp() * 1000)
    already = set(voted)
    by_challenge: dict[str, list[Mapping[str, Any]]] = {}
    for entry in entries:
        if _votable(entry, user_id, now_ms):
            by_challenge.setdefault(entry.get("challenge_id"), []).append(entry)

    ranked: list[tuple[tuple[int, int], str, dict[str, str]]] = []
    for group in by_challenge.values():
        for left, right in combinations(group, 2):
            key = pair_key(left["id"], right["id"])
            if key in already:
                continue
            ranked.append((_pair_order(left, right), key, {"left": left["id"], "right": right["id"], "pairKey": key}))
    # The key is a stable tiebreak, so the same data always gives the same order.
    ranked.sort(key=lambda row: (row[0], row[1]))
    return [row[2] for row in ranked[:limit]]


def leaderboard_order(entries: Sequence[Mapping[str, Any]]) -> list[str]:
    """Entry ids: ranked looks first, then by Elo (highest first). Ties go to the look with more matches."""
    ordered = sorted(
        entries,
        key=lambda entry: ((entry.get("matches") or 0) < LEADERBOARD_MIN_MATCHES, -(entry.get("elo") or DEFAULT_ELO), -(entry.get("matches") or 0), str(entry.get("id"))),
    )
    return [entry["id"] for entry in ordered]


def leaderboard_themes(entries: Sequence[Mapping[str, Any]]) -> list[str]:
    """Themes in first-seen order, for the leaderboard filter pills."""
    seen: list[str] = []
    for entry in entries:
        theme = entry.get("theme")
        if theme and theme not in seen:
            seen.append(theme)
    return seen


def lobby_state(
    challenges: Sequence[Mapping[str, Any]],
    entries: Sequence[Mapping[str, Any]],
    user_id: str,
    now: datetime,
    matchups: Sequence[Mapping[str, str]] = (),
    player_gender: str = "unspecified",
) -> dict[str, dict[str, Any]]:
    """For each challenge: can this player enter, can they judge it, and what the button says."""
    now_ms = int(now.timestamp() * 1000)
    mine = {entry.get("challenge_id") for entry in entries if entry.get("user_id") == user_id}
    challenge_of = {entry.get("id"): entry.get("challenge_id") for entry in entries}
    to_judge = {challenge_of.get(pair["left"]) for pair in matchups}
    result: dict[str, dict[str, Any]] = {}
    for challenge in challenges:
        entered = challenge["id"] in mine
        full = (challenge.get("entry_count") or 0) >= (challenge.get("max_entries") or 0)
        closes = challenge.get("entries_close_at")
        closed = bool(closes) and epoch_ms(closes) <= now_ms
        status = challenge.get("status")
        count = challenge.get("entry_count") or 0
        judge = challenge["id"] in to_judge
        gender_scope = challenge.get("gender_scope") or "all"
        gender_ok = rules.can_enter_gender_scope(player_gender, gender_scope)
        # Under two looks with entries shut: nothing to enter or judge (in voting, the looks went
        # with their players' deleted accounts). Explore hides these.
        stalled = count < rules.VOTING_MIN_ENTRIES and (status == "voting" or (closed and status == "open"))
        if entered:
            label = "Your look is in"
        elif stalled and status == "voting":
            label = "No looks left"
        elif status == "voting" or (full and status != "settled"):
            label = "Vote in this battle" if judge else "You judged every duel"
        elif closed:
            label = "Entries closed"
        elif not gender_ok:
            label = f"{gender_scope.title()} looks only"
        else:
            label = "Enter a look"
        result[challenge["id"]] = {
            "entered": entered,
            "full": full,
            "canEnter": not entered and not full and not closed and status == "open" and gender_ok,
            "genderScope": gender_scope,
            "genderLocked": not gender_ok,
            "watch": judge,
            "stalled": stalled,
            "label": label,
            "looks": count,
            "needed": max(0, rules.VOTING_MIN_ENTRIES - count),
        }
    return result


def challenge_order(challenges: Sequence[Mapping[str, Any]], lobby: Mapping[str, Mapping[str, Any]]) -> list:
    """Most useful first: the featured challenge, a look waiting for a rival, duels to judge, other open ones, the rest."""

    def rank(challenge: Mapping[str, Any]) -> tuple[int, int]:
        row = lobby.get(challenge.get("id")) or {}
        looks = row.get("looks") or 0
        if challenge.get("featured") and (row.get("canEnter") or row.get("watch")):
            return (-1, 0)
        if row.get("canEnter") and looks >= 1 and (row.get("needed") or 0) >= 1:
            return (0, 0)
        if row.get("watch"):
            return (1, 0)
        if row.get("canEnter"):
            return (2, -looks)
        return (3, 0)

    return sorted(challenges, key=rank)  # sorted is stable


def add_practice(store: dict[str, Any], looks: Sequence[Mapping[str, str]] | None = None) -> None:
    """Offer practice pairs while under two real duels exist, or for a brand-new player's first practice clash."""
    from . import practice  # practice imports this module, so import it late

    first_timer = not store.get("votes") and not store.get("practiceVotes")
    if len(store["matchups"]) >= 2 and not first_timer:
        store["practice"], store["practiceLooks"] = [], {}
        return
    looks = practice.load_manifest() if looks is None else looks
    pairs = practice.practice_pairs(looks, store.get("practiceVotes", []), user_id=str(store.get("userId") or ""))
    used = {side for pair in pairs for side in (pair["left"], pair["right"])}
    store["practice"] = pairs
    store["practiceLooks"] = {
        look["id"]: {"image": practice.image_url(look["file"]), "title": look["title"], "event": look["event"]}
        for look in looks
        if look["id"] in used
    }


def add_rankings(store: dict[str, Any], now: datetime, practice_looks: Sequence[Mapping[str, str]] | None = None) -> dict[str, Any]:
    """Attach matchups, leaderboard, lobby info and practice pairs to a shaped store."""
    entries = store.get("entries", [])
    store["matchups"] = build_matchups(entries, store["userId"], store.get("votes", []), now)
    add_practice(store, practice_looks)
    order = leaderboard_order(entries)
    store["leaderboard"] = order
    store["leaderboardThemes"] = leaderboard_themes(entries)
    store["topPicks"] = order[:TOP_PICKS]
    store["lobby"] = lobby_state(
        store.get("challenges", []),
        entries,
        store["userId"],
        now,
        store["matchups"],
        player_gender=str(store.get("gender") or "unspecified"),
    )
    store["challenges"] = challenge_order(store.get("challenges", []), store["lobby"])
    return store
