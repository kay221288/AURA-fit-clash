"""A pure Python reference model of the game rules that live in SQL.

The real rules run inside Postgres (``aura_cast_vote``, ``aura_settle_due_challenges``,
``aura_taste_match`` and the daily activity function). This module writes the
same rules down once in plain Python, with no database and no I/O, so that:

* ``aura.simulate`` can play whole seasons of votes against them, and
* ``aura.audit`` can replay the real vote log and check the stored numbers.

Rounding decision
-----------------
SQL computes ``round(32.0 * (1.0 - expected))`` where ``expected`` is a
``double precision``, so Postgres uses its *double precision* ``round``. That
function calls C ``rint()``, which rounds exact halves **to the nearest even
integer** (banker's rounding), not away from zero. (Only the ``numeric`` type
rounds halves away from zero.) Python's built-in ``round()`` on a float also
rounds half to even, so we use it directly. In practice an exact ``.5`` only
appears for contrived inputs, because the equal-rating case is exactly 16.0.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from datetime import date, timedelta
from typing import Any

K_FACTOR = 32
BASE_ELO = 1000
WIN_REWARD = 25
AURA_CAP = 100
TASTE_UNLOCK_VOTES = 20
TASTE_MIN_PAIR_VOTES = 3
HISTORY_DAYS = 7
MIN_ENTRIES_TO_WIN = 2


def expected_score(winner_elo: float, loser_elo: float) -> float:
    """Chance that the winner would win, from the two ratings (Elo formula)."""
    return 1.0 / (1.0 + 10.0 ** ((loser_elo - winner_elo) / 400.0))


def elo_delta(winner_elo: float, loser_elo: float, k: int = K_FACTOR) -> int:
    """Points moved from loser to winner: ``greatest(1, round(k*(1-expected)))``.

    Uses Python's half-to-even ``round``, matching Postgres ``round(double precision)``.
    """
    return max(1, round(k * (1.0 - expected_score(winner_elo, loser_elo))))


def apply_vote(
    ratings: Mapping[str, int],
    matches: Mapping[str, int],
    winner: str,
    loser: str,
    k: int = K_FACTOR,
) -> tuple[dict[str, int], dict[str, int]]:
    """Return new ``(ratings, matches)`` dicts after one vote. Inputs are untouched.

    Unknown entries start at ``BASE_ELO`` and 0 matches. The change is zero-sum:
    the winner gains exactly what the loser loses.
    """
    new_ratings = dict(ratings)
    new_matches = dict(matches)
    win_elo = new_ratings.get(winner, BASE_ELO)
    lose_elo = new_ratings.get(loser, BASE_ELO)
    delta = elo_delta(win_elo, lose_elo, k)
    new_ratings[winner] = win_elo + delta
    new_ratings[loser] = lose_elo - delta
    new_matches[winner] = new_matches.get(winner, 0) + 1
    new_matches[loser] = new_matches.get(loser, 0) + 1
    return new_ratings, new_matches


def settle_winner(entries: Sequence[Mapping[str, Any]], votes: Iterable[Mapping[str, Any]]) -> str | None:
    """Pick the winning entry id of a challenge, or ``None``.

    ``entries`` have ``id``, ``elo`` and ``created_at``; ``votes`` have
    ``winner_submission_id``. Order: most vote wins, then higher Elo, then the
    earliest ``created_at``. Fewer than ``MIN_ENTRIES_TO_WIN`` entries has no winner.
    """
    if len(entries) < MIN_ENTRIES_TO_WIN:
        return None
    wins = Counter(vote.get("winner_submission_id") for vote in votes)
    best = min(
        entries,
        key=lambda e: (-wins[e["id"]], -(e.get("elo") if e.get("elo") is not None else BASE_ELO), str(e.get("created_at"))),
    )
    return best["id"]


def aura_after_win(points: int | None) -> int:
    """AURA meter after a win: ``least(100, points + 25)``."""
    return min(AURA_CAP, (points or 0) + WIN_REWARD)


def taste_match(votes: Sequence[Mapping[str, Any]], voter: str) -> dict[str, Any]:
    """Mirror of ``aura_taste_match`` over every vote in the database.

    Each vote has ``voter_id``, ``pair_key`` and ``winner_submission_id``. The
    meter unlocks after ``TASTE_UNLOCK_VOTES`` votes. Only pairs that at least
    ``TASTE_MIN_PAIR_VOTES`` people voted on count. The crowd winner of a pair
    is its most-picked entry; ties go to the smallest winner id. Returns
    ``unlocked``, ``votes``, and (when unlocked) ``eligible_votes`` and
    ``match_percent`` (``None`` with no eligible votes).
    """
    mine = [v for v in votes if v["voter_id"] == voter]
    if len(mine) < TASTE_UNLOCK_VOTES:
        return {"unlocked": False, "votes": len(mine)}
    picks: dict[str, Counter] = {}
    for vote in votes:
        picks.setdefault(vote["pair_key"], Counter())[vote["winner_submission_id"]] += 1
    crowd: dict[str, str] = {}
    for key, counter in picks.items():
        if sum(counter.values()) >= TASTE_MIN_PAIR_VOTES:
            # most picks first, then smallest id (as "order by count desc, id asc")
            crowd[key] = min(counter, key=lambda winner: (-counter[winner], str(winner)))
    eligible = [v for v in mine if v["pair_key"] in crowd]
    matched = sum(1 for v in eligible if v["winner_submission_id"] == crowd[v["pair_key"]])
    percent = round(100.0 * matched / len(eligible)) if eligible else None
    return {"unlocked": True, "votes": len(mine), "eligible_votes": len(eligible), "match_percent": percent}


def streak_after(prev_day: date | None, current_streak: int | None, today: date) -> int:
    """Daily streak after activity on ``today``.

    Yesterday continues the streak (+1), today again keeps it, anything else
    (including no previous day) restarts at 1.
    """
    if prev_day is not None and prev_day == today - timedelta(days=1):
        return (current_streak or 0) + 1
    if prev_day is not None and prev_day == today:
        return current_streak if current_streak is not None else 1
    return 1
