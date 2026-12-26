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
TASTE_UNLOCK_VOTES = 20
TASTE_MIN_PAIR_VOTES = 3
HISTORY_DAYS = 7
MIN_ENTRIES_TO_WIN = 2
# Voting starts as soon as a challenge has this many looks; it keeps taking entries until it closes.
VOTING_MIN_ENTRIES = 2
VOTABLE_STATUSES = ("open", "voting")
# Player gender and live clash division rules (mirrored in 20261217120000_practice_bucket_and_gender_divisions.sql).
# Voting is always open to every player; entering or creating a gender-specific clash requires matching gender.
PLAYER_GENDERS = ("male", "female", "unspecified")
CLASH_GENDER_SCOPES = ("all", "male", "female")


def can_enter_gender_scope(player_gender: str | None, clash_scope: str | None) -> bool:
    """Whether a player with ``player_gender`` may enter a clash with ``clash_scope``."""
    scope = (clash_scope or "all").strip().lower()
    if scope == "all":
        return True
    return (player_gender or "unspecified").strip().lower() == scope
# Level gates (owner, 2026-11-24). The server enforces the closet and layered gates with a 403;
# aura_create_duel enforces DUEL_MIN_LEVEL in SQL. Voting is open to everyone; entering and creating
# a clash also need ``clash_open`` (owner, 2026-12-06).
CLOSET_MIN_LEVEL = 1
DUEL_MIN_LEVEL = 2
LAYERED_MIN_LEVEL = 3
# A saved look (aura_save_outfit) and a clash entry need this many different wardrobe pieces
# (owner, 2026-11-23; entries again from 2026-12-03, the C.L.O.S.E.T. rack). A dress counts as
# top + bottom, so a dress alone is enough (owner, 2026-11-24).
MIN_OUTFIT_PIECES = 2
# The Inspection Rack holds at most this many pieces: verify.MAX_REFERENCE_PIECES photos are compared.
RACK_MAX_PIECES = 10
DUEL_MIN_PLAYERS = 2
DUEL_MAX_PLAYERS = 10
# How long a duel runs, chosen by its creator. The clock starts when the last challenger enters.
DUEL_HOURS = (1, 6, 24, 72, 168)
DUEL_DEFAULT_HOURS = 24
# A duel that never fills closes its entries after this long; with 2+ looks its clock starts then.
DUEL_LOBBY_DAYS = 7
# A challenge needs this many votes in it before anyone can win it, so two
# friends cannot trade free wins in an empty duel.
MIN_VOTES_TO_WIN = 2  # raise to 3 once each duel has more possible voters

# -- AURA progression ---------------------------------------------------------
# AURA is lifetime XP. Every grant is a row in ``aura_rewards`` with a unique
# ``ref``, so a reward can never be paid twice, and ``profiles.aura_points`` is
# always the sum of the ledger. Daily caps count grants per UTC day.
# Practice duels (``aura_cast_practice_vote``) share VOTE_REWARD and VOTE_DAILY_CAP with real votes.
VOTE_REWARD = 2
VOTE_DAILY_CAP = 15  # rewarded votes per day; voting past it still counts
PRACTICE_VOTE_DAILY_CAP = 3  # fake/practice votes per UTC day (owner, 2026-12-10)
CHAPTERS_PER_DAY = 1  # max chapters finished per UTC day (owner, 2026-12-10)
CRITIQUE_REWARD = 1
CRITIQUE_DAILY_CAP = 10
ENTRY_REWARD = 10
ENTRY_DAILY_CAP = 3
STREAK_STEP = 5  # the day's first lesson or mirror photo pays STREAK_STEP x streak day ...
STREAK_MAX_DAYS = 7  # ... growing until a week, then holding at 35
TASTE_UNLOCK_REWARD = 25
# Style School (ledger kinds ``lesson`` and ``exam``, refs ``lesson:<id>`` and ``exam:<unit id>``):
# each is paid once per player. Either one, and a mirror photo, also counts as a streak day.
LESSON_REWARD = 10
# Paid once with a player's first lesson (ledger kind ``starter``, ref ``starter:lesson``), so level 1
# opens on day one. Not one of the starter quests below.
FIRST_LESSON_BONUS = 90
EXAM_REWARD = 10  # the Synthesis Exam pays like a lesson (owner, 2026-11-24)
LESSONS_PER_DAY = 2  # new paid lessons (and exams) a day; aura_grant_lesson enforces it
CHAPTER_ONE_REF = r"^(lesson:c1-l[0-9]+|exam:c1)$"  # never counted against the day
EXAM_PASS = 4  # items right (issue and fix both) out of a unit's 5 to pass the exam
PHOTO_BONUS = 5  # a mirror photo pays this once a day, on top of the streak bonus (kind ``photo``)
# The five style rules a question teaches and a critique can tag; ``theme`` stays valid for old rows.
RULE_TAGS = ("color", "proportion", "silhouette", "fit", "occasion")
CRITIQUE_TAGS = RULE_TAGS + ("theme",)
# Paid once each, for a player's first vote, first wardrobe piece and first look
# entered (ledger kind ``starter``, refs ``starter:vote|piece|look``). The first
# tutorial (a piece, a vote, an entry with its mirror shot) reaches level 2.
STARTER_REWARDS = {"vote": 10, "piece": 15, "look": 25}
WIN_BASE = 30
WIN_PER_ENTRY = 5  # bigger fields pay more: a 1v1 is 40, ten or more looks is 80
WIN_ENTRY_CAP = 10

# Lifetime AURA -> level, mirrored by aura_level_for / aura_rank_for in SQL (the newest migration)
# and DEMO_LEVELS in src/lib/demoStore.js; test_parity.py keeps all three equal.
# Each pair is (floor AURA, rank); a level is its index.
LEVELS = ((0, "Observer"), (100, "Stylist"), (500, "Curator"), (1300, "Contender"), (2500, "Editorialist"), (4500, "Style Icon"))

# Ledger kinds (aura_rewards_kind_check in SQL).
REWARD_KINDS = (
    "vote", "critique", "entry", "streak", "taste", "win", "legacy", "starter", "lesson", "exam", "photo",
    "placement", "boss",
)

# Calibration (profiles.skill_level and friends): the four first-run questions.
CALIBRATION = {
    "skill": (1, 2, 3, 4),
    "motivation": ("duels", "eye", "wardrobe", "voter"),
    "aesthetic": ("minimalist", "retro90s", "cyberstreet", "editorial"),
    "goal": ("casual", "regular", "runway"),
}
# Skill 3 and 4 may take the one-attempt placement check; 3 of 3 skips Chapter I and pays this once
# (ledger kind ``placement``, ref ``placement``).
PLACEMENT_MIN_SKILL = 3
PLACEMENT_REWARD = 100
PLACEMENT_ITEMS = 3

# -- Clean Fit Coins (AI tidy garment photos) ---------------------------------
# Mirrored in 20261225120000_tidy_coins.sql and DEMO_COIN_PACKS in src/lib/demoStore.js.
# Daily free coin does not stack across days; purchased coins never expire.
DAILY_FREE_TIDY_COINS = 1
TIDY_COIN_COST = 1
COIN_LEDGER_KINDS = ("daily_spend", "paid_spend", "daily_refund", "paid_refund", "purchase", "admin_grant")
COIN_PACKS: tuple[dict[str, Any], ...] = (
    {"id": "coin-5", "name": "Capsule Pack", "coins": 5, "price_cents": 199, "currency": "usd", "badge": "Starter"},
    {"id": "coin-15", "name": "Closet Refresh", "coins": 15, "price_cents": 499, "currency": "usd", "badge": "Most Popular"},
    {"id": "coin-40", "name": "Full Atelier", "coins": 40, "price_cents": 999, "currency": "usd", "badge": "Best Value"},
    {"id": "coin-100", "name": "Runway Vault", "coins": 100, "price_cents": 1999, "currency": "usd", "badge": ""},
)


def coin_pack(pack_id: str | None) -> dict[str, Any] | None:
    """Look up a coin pack by id, or ``None`` if unknown."""
    key = (pack_id or "").strip().lower()
    for pack in COIN_PACKS:
        if pack["id"] == key:
            return dict(pack)
    return None


def coin_balance(wallet: Mapping[str, Any] | None, today: date) -> dict[str, int]:
    """Pure Python mirror of ``aura_coin_balance`` (non-stacking daily free + permanent paid)."""
    wallet = wallet or {}
    paid = max(0, int(wallet.get("paid_coins") or 0))
    last_used = str(wallet.get("last_free_used_on") or "")[:10]
    free_today = DAILY_FREE_TIDY_COINS if last_used != today.isoformat() else 0
    return {"free_today": free_today, "paid": paid, "total": free_today + paid}


def win_reward(entry_count: int) -> int:
    """AURA for winning a challenge with ``entry_count`` looks in it."""
    return WIN_BASE + WIN_PER_ENTRY * min(max(entry_count, 0), WIN_ENTRY_CAP)


def streak_reward(streak: int) -> int:
    """AURA for the first activity of a day, on day ``streak`` of a streak."""
    return STREAK_STEP * min(max(streak, 1), STREAK_MAX_DAYS)


def chapter_of(ref: str) -> str:
    """Extract chapter id from a lesson/exam ref: ``lesson:c1-l2`` -> ``c1``, ``exam:c2`` -> ``c2``."""
    body = ref.split(":", 1)[1] if ":" in ref else ref
    return body.split("-", 1)[0]


def vote_open(profile: Mapping[str, Any] | None, paid_refs: Iterable[str]) -> bool:
    """May this player vote in live clashes? Chapter I's exam passed, the placement check
    passed (counts as Chapter I), or a grandfathered player (owner, 2026-12-10)."""
    profile = profile or {}
    return bool(profile.get("clash_grandfathered") or profile.get("placement_passed") or "exam:c1" in set(paid_refs))


def clash_open(profile: Mapping[str, Any] | None, paid_refs: Iterable[str]) -> bool:
    """May this player enter a clash? Chapter I's exam passed, the placement check
    passed (counts as Chapter I), or a grandfathered player (owner, 2026-12-19)."""
    return vote_open(profile, paid_refs)


def create_clash_open(profile: Mapping[str, Any] | None, paid_refs: Iterable[str]) -> bool:
    """May this player create a clash? Chapter II's exam passed, or a grandfathered
    player (owner, 2026-12-19)."""
    profile = profile or {}
    return bool(profile.get("clash_grandfathered") or "exam:c2" in set(paid_refs))


def level_for(total: int | None) -> dict[str, Any]:
    """Level, rank and progress from lifetime AURA.

    ``floor`` is the level's first AURA, ``next`` the next level's floor and ``cost`` the gap between
    them; at the top level ``next`` and ``cost`` are ``None``. ``into`` is AURA past the floor.
    """
    total = max(0, total or 0)
    level = max(index for index, (floor, _name) in enumerate(LEVELS) if total >= floor)
    floor = LEVELS[level][0]
    nxt = LEVELS[level + 1][0] if level + 1 < len(LEVELS) else None
    return {
        "level": level,
        "rank": LEVELS[level][1],
        "floor": floor,
        "next": nxt,
        "into": total - floor,
        "cost": None if nxt is None else nxt - floor,
    }


def rank_for(level: int) -> str:
    return LEVELS[min(max(level, 0), len(LEVELS) - 1)][1]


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


def settle_winner(
    entries: Sequence[Mapping[str, Any]], votes: Iterable[Mapping[str, Any]], min_votes: int = MIN_VOTES_TO_WIN
) -> str | None:
    """Pick the winning entry id of a challenge, or ``None``.

    ``entries`` have ``id``, ``elo`` and ``created_at``; ``votes`` have
    ``winner_submission_id``. Order: most vote wins, then higher Elo, then the
    earliest ``created_at``. Fewer than ``MIN_ENTRIES_TO_WIN`` entries, or fewer
    than ``min_votes`` votes on them, has no winner.
    """
    if len(entries) < MIN_ENTRIES_TO_WIN:
        return None
    ids = {entry["id"] for entry in entries}
    wins = Counter(vote.get("winner_submission_id") for vote in votes if vote.get("winner_submission_id") in ids)
    if sum(wins.values()) < min_votes:
        return None
    best = min(
        entries,
        key=lambda e: (-wins[e["id"]], -(e.get("elo") if e.get("elo") is not None else BASE_ELO), str(e.get("created_at"))),
    )
    return best["id"]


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
    """Daily streak after a streak day on ``today`` (``aura_bump_streak``).

    A finished lesson, a passed exam or a mirror photo ("Today's fit" or a clash entry's
    shot) moves the streak.

    Yesterday continues the streak (+1), today again keeps it, anything else
    (including no previous day) restarts at 1.
    """
    if prev_day is not None and prev_day == today - timedelta(days=1):
        return (current_streak or 0) + 1
    if prev_day is not None and prev_day == today:
        return current_streak if current_streak is not None else 1
    return 1


def streak_now(last_mirror_day: date | None, streak: int | None, today: date) -> int:
    """The streak to show: it is lost once a whole day passes without a lesson or a mirror photo."""
    if last_mirror_day is None or last_mirror_day < today - timedelta(days=1):
        return 0
    return max(streak or 0, 0)


# -- The C.L.O.S.E.T. Inspection Rack (owner, 2026-12-03) ----------------------
# Issue codes in the order C.L.O.S.E.T. calls them out. BLOCKING ones keep the
# mirror selfie locked (the server refuses them too); the rest are commentary.
RACK_ISSUES = ("empty", "need_two", "rack_full", "no_base", "dress_and_bottom", "two_bottoms", "no_shoes")
RACK_BLOCKING = frozenset({"empty", "need_two", "rack_full", "no_base"})


def rack_issues(categories: Sequence[str | None]) -> list[str]:
    """What C.L.O.S.E.T. objects to on a rack of pieces, given their categories, in call-out order.

    A dress counts as top + bottom, so a dress alone is a whole outfit. An empty list
    means the rack is ready. ``src/lib/closet.js`` mirrors this for live commentary.
    """
    cats = Counter((category or "").lower() for category in categories)
    count = sum(cats.values())
    if count == 0:
        return ["empty"]
    found: set[str] = set()
    if count + (1 if cats["dress"] else 0) < MIN_OUTFIT_PIECES:
        found.add("need_two")
    if count > RACK_MAX_PIECES:
        found.add("rack_full")
    if not cats["dress"] and not (cats["top"] and cats["bottom"]):
        found.add("no_base")
    if cats["dress"] and cats["bottom"]:
        found.add("dress_and_bottom")
    if cats["bottom"] > 1:
        found.add("two_bottoms")
    if not cats["shoes"]:
        found.add("no_shoes")
    return [code for code in RACK_ISSUES if code in found]


def rack_blocked(categories: Sequence[str | None]) -> str | None:
    """The first blocking issue on the rack, or None when the selfie may be taken."""
    return next((code for code in rack_issues(categories) if code in RACK_BLOCKING), None)
