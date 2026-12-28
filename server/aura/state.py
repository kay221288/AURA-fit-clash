"""Build the single "store" object the frontend renders from.

This replaces ``loadAuraState`` from the old ``src/lib/auraApi.js``. It returns
the same shape, so the views did not have to change. The main differences:

* Every image is signed in one batched Storage request instead of one request
  per picture.
* The shaping is pure Python (``shape_store``), which makes it easy to test
  without a database.
"""

from __future__ import annotations

import asyncio
import re
from collections import Counter
from collections.abc import Iterable, Mapping
from datetime import date, datetime, timedelta, timezone
from typing import Any

from . import closet, coins, guide, lessons, onboarding, rules
from .jobs import week_prefix
from .supabase import Supabase, SupabaseError, is_storage_path

DEFAULT_ELO = 1000
DEFAULT_MAX_ENTRIES = 24
LEADERBOARD_MIN_MATCHES = 5

CATEGORY_ICONS = {
    "top": "tee",
    "bottom": "skirt",
    "dress": "dress",
    "shoes": "shoe",
    "outerwear": "blazer",
    "accessory": "bag",
}

PROFILE_COLUMNS = (
    "id,username,gender,aura_points,daily_streak,last_activity_on,last_mirror_on,avatar_path,avatar_url,style_xp,stylist_rank,"
    "skill_level,motivation,aesthetic,daily_goal,calibrated_at,placement_taken_at,placement_passed,"
    "clash_grandfathered"
)
# Players may not read each other's worn photo path or verification result,
# so submissions are always selected with an explicit column list.
SUBMISSION_COLUMNS = (
    "id,clash_id,outfit_id,user_id,elo_rating,win_streak,outfit_name,entry_items,match_count,created_at,"
    "display_photo_path"
)
REWARD_COLUMNS = "kind,amount,ref,created_at"
MIRROR_GALLERY_SIZE = 60  # newest mirror photos on the profile
WEAR_HISTORY = 120  # days of wear records for Dress Me precomputation
CLASH_FETCH_LIMIT = 200  # cap global clash scan on /api/state
SUBMISSION_FETCH_LIMIT = 400  # cap global submission scan on /api/state
VOTE_COLUMNS = "id,pair_key,winner_submission_id,loser_submission_id,history_visible_until,created_at"


# -- small pure helpers (mirrors of the old JS helpers) ----------------------


def title_case(value: str | None) -> str:
    value = value or ""
    return value[:1].upper() + value[1:]


def icon_for(category: str | None) -> str:
    return CATEGORY_ICONS.get((category or "").lower(), "tee")


def week_start(today: date) -> date:
    """Monday of the ISO week containing ``today``."""
    return today - timedelta(days=today.weekday())


def parse_day(value: str | None) -> date | None:
    """A ``YYYY-MM-DD`` column as a date, or None."""
    try:
        return date.fromisoformat(value[:10]) if value else None
    except ValueError:
        return None


def parse_time(value: str | None) -> datetime | None:
    if not value:
        return None
    text = value.replace("Z", "+00:00")
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def epoch_ms(value: str | None) -> int:
    parsed = parse_time(value)
    return int(parsed.timestamp() * 1000) if parsed else 0


def duration_hours(value: str | None) -> int | None:
    """Whole hours in a Postgres interval as PostgREST sends it ("24:00:00", "3 days", "1 day 06:00:00")."""
    match = re.fullmatch(r"\s*(?:(\d+) days?)?\s*(?:(\d+):(\d{2}):(\d{2}))?\s*", value or "")
    if not value or not match or not any(match.groups()):
        return None
    days, hours = int(match.group(1) or 0), int(match.group(2) or 0)
    return days * 24 + hours


def clash_length(hours: int) -> str:
    """A waiting duel's length; its clock starts once it is full: "Runs 1h once full", "Runs 3 days once full"."""
    length = f"{hours}h" if hours <= 24 else f"{hours // 24} days"
    return f"Runs {length} once full"


def time_left(ends_at: str | None, now: datetime) -> str:
    end = parse_time(ends_at)
    if end is None:
        return "Ongoing"
    seconds = max(0, int((end - now).total_seconds()))
    if not seconds:
        return "Ended"
    # Days past 48 hours, then hours, then minutes: "Ends in 4 days", "Ends in 6 h".
    if seconds >= 172800:
        days = seconds // 86400
        return f"Ends in {days} days"
    if seconds >= 3600:
        return f"Ends in {seconds // 3600} h"
    if seconds > 60:
        minutes = seconds // 60
        return f"Ends in {minutes} min"
    return "Ending soon"


def challenge_title(challenge: Mapping[str, Any]) -> str:
    """What a challenge is called. A duel has no name of its own, only its theme."""
    theme = challenge.get("theme") or ""
    if challenge.get("challenge_type") == "duel" and theme:
        return theme[:1].upper() + theme[1:]
    return challenge.get("title") or theme


def entry_number(entry_id: str) -> str:
    return f"#{str(entry_id)[:3].upper()}"


def earn_table() -> list[dict[str, str]]:
    """Every way to earn AURA, for the profile page. Numbers come from ``rules``."""
    return [
        {"label": "Finish a lesson", "amount": f"+{rules.LESSON_REWARD}", "note": f"once per lesson, {rules.CHAPTERS_PER_DAY} chapter a day"},
        {"label": "Pass a chapter exam", "amount": f"+{rules.EXAM_REWARD}", "note": "once per chapter; makes you a Judge"},
        {"label": "Keep your streak", "amount": f"+{rules.streak_reward(1)}–{rules.streak_reward(rules.STREAK_MAX_DAYS)}",
         "note": "a lesson or a mirror photo a day; grows each streak day for a week"},
        {"label": "Post today's fit", "amount": f"+{rules.PHOTO_BONUS}", "note": "a mirror photo, once a day"},
        {"label": "Vote in a clash", "amount": f"+{rules.VOTE_REWARD}", "note": f"first {rules.VOTE_DAILY_CAP} a day"},
        {"label": "Leave a critique", "amount": f"+{rules.CRITIQUE_REWARD}", "note": f"first {rules.CRITIQUE_DAILY_CAP} a day"},
        {"label": "Enter a clash", "amount": f"+{rules.ENTRY_REWARD}", "note": f"first {rules.ENTRY_DAILY_CAP} a day"},
        {"label": "Unlock Taste Match", "amount": f"+{rules.TASTE_UNLOCK_REWARD}", "note": f"after {rules.TASTE_UNLOCK_VOTES} votes, once"},
        {"label": "Finish the starter quests", "amount": f"+{sum(rules.STARTER_REWARDS.values())}",
         "note": "first vote, first piece and first look, once each"},
        {"label": "Win a clash", "amount": f"+{rules.win_reward(rules.MIN_ENTRIES_TO_WIN)}–{rules.win_reward(rules.WIN_ENTRY_CAP)}",
         "note": f"more looks, bigger prize; needs {rules.MIN_VOTES_TO_WIN}+ votes"},
    ]


def today_progress(rewards: Iterable[Mapping[str, Any]]) -> dict[str, Any]:
    """How much of each daily AURA cap the player has used today."""
    rewards = list(rewards)  # read twice below, so a one-shot iterable must be listed first
    counts = Counter(row.get("kind") for row in rewards)
    practice_today = sum(1 for row in rewards if row.get("kind") == "vote" and str(row.get("ref") or "").startswith("practice:"))
    return {
        "earned": sum(row.get("amount") or 0 for row in rewards),
        "votes": counts["vote"], "voteCap": rules.VOTE_DAILY_CAP, "voteReward": rules.VOTE_REWARD,
        "practiceVotes": practice_today, "practiceVoteCap": rules.PRACTICE_VOTE_DAILY_CAP,
        "critiques": counts["critique"], "critiqueCap": rules.CRITIQUE_DAILY_CAP,
        "critiqueReward": rules.CRITIQUE_REWARD,
        "entries": counts["entry"], "entryCap": rules.ENTRY_DAILY_CAP, "entryReward": rules.ENTRY_REWARD,
        "streakPaid": counts["streak"] > 0,
        "streakReward": sum(row.get("amount") or 0 for row in rewards if row.get("kind") == "streak"),
    }


# -- the shaping step ------------------------------------------------------


def collect_image_paths(raw: Mapping[str, Any]) -> set[str]:
    """Every private storage path the store will show, for one signing call."""
    paths: set[str] = set()
    profile = raw.get("profile") or {}
    for key in ("avatar_path", "avatar_url"):
        if is_storage_path(profile.get(key)):
            paths.add(profile[key])
    for item in raw.get("items", []):
        if is_storage_path(item.get("image_url")):
            paths.add(item["image_url"])
    for outfit in raw.get("outfits", []):
        if is_storage_path(outfit.get("image_url")):
            paths.add(outfit["image_url"])
    for entry in raw.get("submissions", []):
        if is_storage_path(entry.get("display_photo_path")):
            paths.add(entry["display_photo_path"])
        for piece in entry.get("entry_items") or []:
            if isinstance(piece, dict) and is_storage_path(piece.get("image_path")):
                paths.add(piece["image_path"])
    for photo in raw.get("mirrors", []):
        if is_storage_path(photo.get("image_path")):
            paths.add(photo["image_path"])
    return paths


def _image(path: str | None, signed: Mapping[str, str]) -> str:
    """Signed URL for a bucket path, the path itself for public URLs."""
    if not path:
        return ""
    if is_storage_path(path):
        return signed.get(path, "")
    # Site paths such as /catalog/x.png are served by this app. Anything else
    # (odd relative paths, other websites) is not shown.
    return path if path.startswith("/") and not path.startswith("//") else ""


def featured_id(
    challenges: Iterable[Mapping[str, Any]], now: datetime, entry_counts: Mapping[str, int] | None = None
) -> str | None:
    """The one challenge to feature: this week's job-made theme, else the newest open theme.

    With ``entry_counts``, a challenge that can no longer become a duel (entries shut, or voting,
    with under two looks) is skipped, so Home falls back to the between-issues cover instead.
    """
    prefix = week_prefix(now) + "-"
    now_ms = int(now.timestamp() * 1000)

    def stalled(c: Mapping[str, Any]) -> bool:
        if entry_counts is None or entry_counts.get(c["id"], 0) >= rules.VOTING_MIN_ENTRIES:
            return False
        closes = c.get("entries_close_at")
        return c.get("status") == "voting" or bool(closes) and epoch_ms(closes) <= now_ms

    challenges = [c for c in challenges if not stalled(c)]
    slotted = sorted(
        (
            (int(str(c["auto_slot"])[len(prefix):] or 0), c)
            for c in challenges
            if str(c.get("auto_slot") or "").startswith(prefix)
            and str(c["auto_slot"])[len(prefix):].isdigit()
            and c.get("status") in ("open", "voting")
        ),
        key=lambda pair: pair[0],
    )
    if slotted:
        return slotted[0][1]["id"]
    themes = [c for c in challenges if c.get("challenge_type") == "theme" and c.get("status") == "open"]
    return max(themes, key=lambda c: c.get("created_at") or "")["id"] if themes else None


def shape_store(
    raw: Mapping[str, Any],
    user: Mapping[str, Any],
    signed: Mapping[str, str],
    now: datetime,
    *,
    checkout_enabled: bool = False,
    ai_enabled: bool = False,
) -> dict[str, Any]:
    """Turn raw rows into the store object the views read.

    ``raw`` holds the rows fetched from Supabase: ``profile``, ``items``,
    ``outfits``, ``clashes``, ``submissions``, ``vote_totals``, ``votes``,
    ``critiques``, ``taste``, ``activity`` and ``usernames`` ({user_id: name}).
    """
    items = list(raw.get("items", []))
    outfits = list(raw.get("outfits", []))
    clashes = list(raw.get("clashes", []))
    submissions = list(raw.get("submissions", []))
    own_votes = list(raw.get("votes", []))
    usernames: Mapping[str, str] = raw.get("usernames", {})
    now_ms = int(now.timestamp() * 1000)

    # Erased looks leave the saved list and the "worn in" counts, but entries still name them.
    saved_outfits = [outfit for outfit in outfits if not outfit.get("removed_at")]
    used_counts: Counter[str] = Counter()
    for outfit in saved_outfits:
        for item_id in outfit.get("item_ids") or []:
            used_counts[item_id] += 1

    wardrobe = [
        {
            "id": item["id"],
            "name": item.get("name"),
            "category": title_case(item.get("category")),
            "color": item.get("color") or "",
            "image_url": _image(item.get("image_url"), signed),
            # The shown photo is an AI tidy version; the real one (photo_url) stays private for checks.
            "ai_tidy": bool(item.get("photo_url")),
            "icon": icon_for(item.get("category")),
            "count": used_counts.get(item["id"], 0),
        }
        for item in items
    ]

    mapped_outfits = [
        {
            "id": outfit["id"],
            "name": outfit.get("name"),
            "pieces": outfit.get("item_ids") or [],
            "savedAt": epoch_ms(outfit.get("created_at")),
            "image": _image(outfit.get("image_url"), signed),
        }
        for outfit in saved_outfits
    ]

    outfit_by_id = {outfit["id"]: outfit for outfit in outfits}
    challenge_by_id = {challenge["id"]: challenge for challenge in clashes}
    vote_totals = {
        row.get("submission_id"): int(row.get("vote_count") or 0) for row in raw.get("vote_totals", [])
    }

    entries = []
    for entry in submissions:
        outfit = outfit_by_id.get(entry.get("outfit_id"))
        challenge = challenge_by_id.get(entry.get("clash_id")) or {}
        pieces = [
            {**piece, "image_url": _image(piece.get("image_path"), signed)}
            for piece in (entry.get("entry_items") or [])
            if isinstance(piece, dict)
        ]
        entries.append(
            {
                "id": entry["id"],
                "user_id": entry.get("user_id"),
                "challenge_id": entry.get("clash_id"),
                "challenge_status": challenge.get("status"),
                "challenge_ends_at": challenge.get("ends_at"),
                "gender_scope": challenge.get("gender_scope") or "all",
                "number": entry_number(entry["id"]),
                "name": usernames.get(entry.get("user_id")) or "AURA member",
                "gender": (raw.get("genders") or {}).get(entry.get("user_id")) or "unspecified",
                "outfit": entry.get("outfit_name") or (outfit or {}).get("name") or "Community look",
                "theme": challenge.get("theme") or "Community",
                "entered": epoch_ms(entry.get("created_at")),
                "image": _image(entry.get("display_photo_path"), signed),  # the mirror photo voters judge
                "pieces": pieces,
                "elo": entry.get("elo_rating") or DEFAULT_ELO,
                "matches": entry.get("match_count") or 0,
                "votes": vote_totals.get(entry["id"], 0),
            }
        )

    entry_by_id = {entry["id"]: entry for entry in entries}
    critique_by_vote = {critique.get("vote_id"): critique for critique in raw.get("critiques", [])}

    visible = [vote for vote in own_votes if epoch_ms(vote.get("history_visible_until")) > now_ms]
    visible.sort(key=lambda vote: epoch_ms(vote.get("created_at")), reverse=True)
    history = []
    for vote in visible:
        winner = entry_by_id.get(vote.get("winner_submission_id")) or {}
        loser = entry_by_id.get(vote.get("loser_submission_id")) or {}
        critique = critique_by_vote.get(vote["id"]) or {}
        tags = critique.get("tags") or []
        history.append(
            {
                "id": vote["id"],
                "winnerId": vote.get("winner_submission_id"),
                "winner": winner.get("name") or "AURA member",
                "winnerImage": winner.get("image") or "",
                "winnerPieces": winner.get("pieces") or [],
                "loser": loser.get("name") or "AURA member",
                "loserImage": loser.get("image") or "",
                "loserPieces": loser.get("pieces") or [],
                # Which clash and looks: the same two players can meet again in another one.
                "theme": winner.get("theme") or loser.get("theme") or "",
                "winnerOutfit": winner.get("outfit") or "",
                "loserOutfit": loser.get("outfit") or "",
                "date": epoch_ms(vote.get("created_at")),
                "visibleUntil": epoch_ms(vote.get("history_visible_until")),
                "feedback": tags[0] if tags else None,
            }
        )

    entry_counts = Counter(entry.get("clash_id") for entry in submissions)
    featured = featured_id(clashes, now, entry_counts)
    challenges = []
    for challenge in clashes:
        count = entry_counts.get(challenge["id"], 0)
        capacity = challenge.get("max_entries") or DEFAULT_MAX_ENTRIES
        is_duel = challenge.get("challenge_type") == "duel"
        challenges.append(
            {
                "id": challenge["id"],
                "title": challenge_title(challenge),
                "theme": challenge.get("theme"),
                # A win pays more the more looks a challenge has, so the prize grows.
                "prize": challenge.get("prize") or f"+{rules.win_reward(max(rules.MIN_ENTRIES_TO_WIN, count))} AURA",
                "entries": f"{count} of {capacity} {'look' if capacity == 1 else 'looks'}",
                "entry_count": count,
                "max_entries": capacity,
                # A duel waiting for challengers has no end yet: show its length; the clock starts when it fills.
                "time": time_left(challenge.get("ends_at"), now)
                if challenge.get("ends_at")
                else clash_length(hours)
                if (hours := duration_hours(challenge.get("duration")))
                else "Ongoing",
                "duration_hours": duration_hours(challenge.get("duration")),
                # Voting is live from the second look on, even while entries are still open.
                "live": challenge.get("status") == "voting"
                or (challenge.get("status") == "open" and count >= rules.VOTING_MIN_ENTRIES),
                "status": challenge.get("status"),
                "type": challenge.get("challenge_type"),
                "gender_scope": challenge.get("gender_scope") or "all",
                "mine": bool(challenge.get("created_by")) and challenge.get("created_by") == user["id"],
                "ends_at": challenge.get("ends_at"),
                "entries_close_at": challenge.get("entries_close_at"),
                "featured": challenge["id"] == featured,
            }
        )

    settled_results = []
    for challenge in clashes:
        if challenge.get("status") != "settled" or not challenge.get("winner_submission_id"):
            continue
        winner = entry_by_id.get(challenge["winner_submission_id"]) or {}
        settled_results.append(
            {
                "id": challenge["id"],
                "challenge": challenge_title(challenge),
                "winner": winner.get("name") or "AURA member",
                # The winning outfit is revealed once the battle is over.
                "winnerImage": winner.get("image") or "",
                "winnerOutfit": winner.get("outfit") or "",
                "winnerPieces": winner.get("pieces") or [],
                # The player's own win gets a celebration in the browser, once.
                "mine": winner.get("user_id") == user["id"],
                "reward": rules.win_reward(entry_counts[challenge["id"]]),
            }
        )

    profile = raw.get("profile") or {}
    metadata = user.get("user_metadata") or {}
    email = user.get("email") or ""
    aura_points = profile.get("aura_points") or 0
    level = rules.level_for(aura_points)
    today_rewards = raw.get("rewards", [])
    taste = raw.get("taste") or {"unlocked": False, "votes": 0, "match_percent": None}
    today = now.date()
    last_mirror = parse_day(profile.get("last_mirror_on"))
    mirrors = [
        {"id": row.get("id"), "date": row.get("taken_on"), "image": _image(row.get("image_path"), signed)}
        for row in raw.get("mirrors", [])
        if _image(row.get("image_path"), signed)
    ]
    school_refs = [row.get("ref") for row in raw.get("school", [])]
    placement = onboarding.placement_state(profile, school_refs)
    school = lessons.school_progress(
        lessons.load_manifest(), school_refs, (row.get("ref") for row in today_rewards),
        placement_passed=placement["passed"],
    )
    unlocks = {
        "closet": level["level"] >= rules.CLOSET_MIN_LEVEL,
        "vote": rules.vote_open(profile, school_refs),                # live clash voting opens after Chapter I
        "clash": rules.clash_open(profile, school_refs),              # entering a clash opens after Chapter I
        "createClash": rules.create_clash_open(profile, school_refs), # creating a clash opens after Chapter II
        "duel": level["level"] >= rules.DUEL_MIN_LEVEL,
        "layered": level["level"] >= rules.LAYERED_MIN_LEVEL,
    }
    monday = week_start(today).isoformat()
    week: dict[str, dict[str, Any]] = {}
    for photo in mirrors:  # newest first, so the first of each day is its latest
        if photo["date"] and monday <= photo["date"] <= today.isoformat():
            week.setdefault(photo["date"], photo)

    practice_votes = [row["pair_key"] for row in raw.get("practice_votes", []) if row.get("pair_key")]
    has_voted = bool(own_votes)
    has_look = any(entry.get("user_id") == user["id"] for entry in entries)
    starter = guide.starter_quests(
        (row.get("ref") for row in raw.get("starter", [])),
        has_voted=has_voted,
        has_piece=bool(wardrobe),
        has_look=has_look,
    )

    return {
        "name": profile.get("username") or metadata.get("display_name") or email.split("@")[0],
        "gender": profile.get("gender") or metadata.get("gender") or "unspecified",
        "userId": user["id"],
        # ``aura`` is the ring fill (percent of the current level); the totals sit beside it.
        "aura": 100 if level["cost"] is None else round(100 * level["into"] / level["cost"]),
        "auraPoints": aura_points,
        "level": level,
        "today": today_progress(today_rewards),
        "earn": earn_table(),
        "starter": starter,
        "ranks": [{"level": index, "name": name, "floor": floor} for index, (floor, name) in enumerate(rules.LEVELS)],
        "rankedMatches": LEADERBOARD_MIN_MATCHES,
        "duelMinLevel": rules.DUEL_MIN_LEVEL,
        "unlocks": unlocks,
        "clashUnlocked": unlocks["clash"],  # kept for older clients
        "calibration": onboarding.calibration(profile),
        "placement": placement,
        "minPieces": rules.MIN_OUTFIT_PIECES,
        "recentRewards": [
            {"kind": row.get("kind"), "amount": row.get("amount") or 0, "ref": row.get("ref")}
            for row in sorted(today_rewards, key=lambda row: row.get("created_at") or "", reverse=True)[:8]
        ],
        # A lesson or a mirror photo a day keeps the streak, and a missed day shows it lost (rules.streak_now).
        "streak": rules.streak_now(last_mirror, profile.get("daily_streak"), today),
        # last_mirror_on moves with lessons too, so "posted today" comes from the photos themselves.
        "mirrorToday": any(row.get("taken_on") == today.isoformat() for row in raw.get("mirrors", [])),
        "school": school,
        "judge": school["judge"],
        "canCreate": unlocks["duel"] and unlocks["createClash"],  # level 2 (aura_create_duel), after Chapter II
        "avatarPath": _image(profile.get("avatar_path") or profile.get("avatar_url"), signed),
        "practiceVotes": practice_votes,
        "wardrobe": wardrobe,
        "outfits": mapped_outfits,
        "entries": entries,
        "challenges": challenges,
        "votes": [vote.get("pair_key") for vote in own_votes],
        "voteHistory": history,
        "settledResults": settled_results,
        "tasteMatch": taste,
        # This week's strip: one mirror photo a day, the latest of each day.
        "weekActivity": list(week.values()),
        "mirrors": mirrors,
        "coins": coins.wallet_snapshot(
            raw.get("coin_wallet"),
            now,
            checkout_enabled=checkout_enabled,
            ai_enabled=ai_enabled,
        ),
        # C.L.O.S.E.T.'s greeting: dramatic after days away, smug on a streak.
        "closet": closet.mood(
            rules.streak_now(last_mirror, profile.get("daily_streak"), today),
            max(filter(None, (last_mirror, parse_day(profile.get("last_activity_on")))), default=None),
            today,
        ),
        # Precomputed Dress Me look so the board opens instantly without a blocking /closet/today round-trip.
        "closetToday": closet.today_look(raw.get("items", []), raw.get("wears", []), today, turn=0, seed=user["id"]),
    }


# -- fetching ------------------------------------------------------------------


async def optional_select(db: Supabase, *args: Any, **kwargs: Any) -> list[dict[str, Any]]:
    """``db.select`` that gives ``[]`` when the table is missing, e.g. a migration not applied yet."""
    try:
        return await db.select(*args, **kwargs)
    except SupabaseError:
        return []


async def fetch_raw(db: Supabase, token: str, user_id: str, today: date) -> dict[str, Any]:
    """Fetch every row the store needs, in parallel, as the signed-in player."""
    (
        profiles,
        items,
        outfits,
        clashes,
        submissions,
        vote_totals,
        votes,
        critiques,
        taste,
        mirrors,
        rewards,
        starter,
        school,
        practice_votes,
        coin_wallets,
        wears,
    ) = await asyncio.gather(
        db.select("profiles", token, PROFILE_COLUMNS, {"id": user_id}),
        db.select("items", token, filters={"user_id": user_id}, order="created_at.desc"),
        db.select("outfits", token, filters={"user_id": user_id}, order="created_at.desc"),
        db.select("clashes", token, order="ends_at.asc.nullslast", extra={"limit": str(CLASH_FETCH_LIMIT)}),
        db.select("submissions", token, SUBMISSION_COLUMNS, order="created_at.desc", extra={"limit": str(SUBMISSION_FETCH_LIMIT)}),
        db.rpc("aura_public_vote_totals", token),
        db.select("aura_duel_votes", token, VOTE_COLUMNS, {"voter_id": user_id}),
        db.select("aura_vote_critiques", token, "vote_id,tags,body", {"user_id": user_id}),
        db.rpc("aura_taste_match", token),
        optional_select(
            db,
            "aura_mirror_photos",
            token,
            "id,image_path,taken_on",
            {"user_id": user_id},
            order="created_at.desc",
            extra={"limit": str(MIRROR_GALLERY_SIZE)},
        ),
        db.select("aura_rewards", token, REWARD_COLUMNS, {"user_id": user_id, "reward_day": today.isoformat()}),
        db.select("aura_rewards", token, "ref", {"user_id": user_id, "kind": "starter"}),
        db.select("aura_rewards", token, "ref", {"user_id": user_id, "kind": ["lesson", "exam"]}),
        optional_select(db, "aura_practice_votes", token, "pair_key", {"voter_id": user_id}),
        optional_select(
            db,
            "aura_coin_wallets",
            token,
            "user_id,paid_coins,last_free_used_on",
            {"user_id": user_id},
        ),
        optional_select(
            db,
            "aura_wears",
            token,
            "worn_on,item_ids",
            {"user_id": user_id},
            order="worn_on.desc",
            extra={"limit": str(WEAR_HISTORY)},
        ),
    )
    author_ids = sorted({row.get("user_id") for row in submissions if row.get("user_id")})
    authors = await db.select("profiles", token, "id,username,gender", {"id": author_ids}) if author_ids else []
    return {
        "profile": profiles[0] if profiles else None,
        "items": items,
        "outfits": outfits,
        "clashes": clashes,
        "submissions": submissions,
        "vote_totals": vote_totals or [],
        "votes": votes,
        "critiques": critiques,
        "taste": taste,
        "mirrors": mirrors,
        "rewards": rewards,
        "starter": starter,
        "school": school,
        "practice_votes": practice_votes,
        "coin_wallet": coin_wallets[0] if coin_wallets else None,
        "wears": wears,
        "usernames": {row["id"]: row.get("username") for row in authors},
        "genders": {row["id"]: row.get("gender") or "unspecified" for row in authors},
    }


async def load_store(db: Supabase, token: str, user: Mapping[str, Any], now: datetime | None = None) -> dict[str, Any]:
    now = now or datetime.now(timezone.utc)
    raw = await fetch_raw(db, token, user["id"], now.date())
    signed = await db.sign_many(collect_image_paths(raw), token, cache_scope=user["id"])
    return shape_store(
        raw,
        user,
        signed,
        now,
        checkout_enabled=db.settings.has_coin_checkout,
        ai_enabled=db.settings.has_tidy_ai,
    )
