"""What C.L.O.S.E.T. knows about a player's own clothes: today's outfit, what they have
neglected or overworn, the piece type that would unlock the most, and his mood.

Pure functions over rows (``items``: id, name, category, created_at; ``wears``: worn_on,
item_ids). Rules, not a model: free, instant, and he never invents history.
"""

from __future__ import annotations

import hashlib
from collections import Counter
from collections.abc import Mapping, Sequence
from datetime import date, timedelta
from itertools import product
from typing import Any

from . import rules, stylist

FORGOTTEN_DAYS = 21
MEMORY_DAYS = 7
MEMORY_TIMES = 3
COLD_BELOW_C = 18
RAIN_FROM = 50  # percent chance
AWAY_DAYS = 3
SMUG_STREAK = 3
PER_SLOT = 8  # the longest-unworn pieces of each kind that are combined
NEVER = 999  # days, for a piece with no recorded wear
GAP_NAMES = {"top": "top", "bottom": "pair of trousers or skirt", "dress": "dress", "shoes": "pair of shoes"}

Row = Mapping[str, Any]


def _day(value: Any) -> date | None:
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError:
        return None


def _kind(item: Row) -> str:
    return str(item.get("category") or "").lower()


def _tie(*parts: Any) -> bytes:
    return hashlib.sha256("|".join(map(str, parts)).encode("utf-8")).digest()


def last_worn(wears: Sequence[Row]) -> dict[str, date]:
    seen: dict[str, date] = {}
    for wear in wears:
        day = _day(wear.get("worn_on"))
        if day:
            for item_id in wear.get("item_ids") or []:
                seen[item_id] = max(day, seen.get(item_id, day))
    return seen


def forgotten(items: Sequence[Row], wears: Sequence[Row], today: date) -> set[str]:
    """Pieces owned and unworn for three weeks. Empty until the record itself is that old."""
    limit = today - timedelta(days=FORGOTTEN_DAYS)
    days = [day for day in (_day(wear.get("worn_on")) for wear in wears) if day]
    if not days or min(days) > limit:
        return set()
    seen = last_worn(wears)
    return {
        item["id"]
        for item in items
        if (_day(item.get("created_at")) or today) <= limit and seen.get(item["id"], limit) <= limit
    }


def outfits(items: Sequence[Row], wears: Sequence[Row], today: date, seed: str = "") -> list[list[Row]]:
    """Wearable outfits (a dress, or a top and bottom, with shoes when owned), best first."""
    seen = last_worn(wears)
    old = forgotten(items, wears, today)

    def rest(item: Row) -> int:
        return (today - seen[item["id"]]).days if item["id"] in seen else NEVER

    slots: dict[str, list[Row]] = {}
    for item in sorted(items, key=lambda row: (row["id"] not in old, -rest(row), _tie(seed, today, row["id"]))):
        slots.setdefault(_kind(item), []).append(item)
    top = {kind: rows[:PER_SLOT] for kind, rows in slots.items()}
    bases = [[dress] for dress in top.get("dress", [])]
    bases += [list(pair) for pair in product(top.get("top", []), top.get("bottom", []))]
    looks = [base + ([shoe] if shoe else []) for base in bases for shoe in (top.get("shoes") or [None])]
    looks.sort(
        key=lambda look: (
            -any(piece["id"] in old for piece in look),
            -sum(rest(piece) for piece in look) / len(look),
            _tie(seed, today, *(piece["id"] for piece in look)),
        )
    )
    return looks


def memory(items: Sequence[Row], wears: Sequence[Row], today: date) -> str | None:
    """A remark about a piece worn three times in the last week, or None."""
    since = today - timedelta(days=MEMORY_DAYS)
    counts: Counter[str] = Counter()
    for wear in wears:
        day = _day(wear.get("worn_on"))
        if day and day > since:
            counts.update(wear.get("item_ids") or [])
    names = {item["id"]: item.get("name") or "That piece" for item in items}
    for item_id, times in counts.most_common():
        if times >= MEMORY_TIMES and item_id in names:
            return stylist.day_line("memory", item_id, piece=names[item_id])
    return None


def gap(items: Sequence[Row]) -> dict[str, Any] | None:
    """The kind of piece whose next addition would make the most new complete outfits."""
    have = Counter(_kind(item) for item in items)

    def complete(counts: Counter[str]) -> int:
        return (counts["top"] * counts["bottom"] + counts["dress"]) * counts["shoes"]

    now = complete(have)
    gains = {kind: complete(have + Counter([kind])) - now for kind in ("shoes", "bottom", "top", "dress")}
    kind = max(gains, key=gains.__getitem__)
    if gains[kind] < 1:
        return None
    line = stylist.day_line("gap", kind, piece=GAP_NAMES[kind], count=gains[kind])
    if gains[kind] == 1:
        line = line.replace("1 outfits", "1 outfit")
    return {"category": kind, "count": gains[kind], "line": line}


def today_look(
    items: Sequence[Row],
    wears: Sequence[Row],
    today: date,
    turn: int = 0,
    temp: float | None = None,
    rain: int | None = None,
    seed: str = "",
) -> dict[str, Any]:
    """Today's suggestion: piece ids, his line, and any memory and gap remarks."""
    extra = {"memory": memory(items, wears, today), "gap": gap(items)}
    ranked = outfits(items, wears, today, seed)
    if not ranked:
        return {"itemIds": [], "reason": "no_outfit", "line": stylist.day_line("no_outfit", seed), **extra}
    look = list(ranked[turn % len(ranked)])
    old = forgotten(items, wears, today)
    key = f"{seed}|{today}|{turn}"
    reason = "today"
    if temp is not None and temp < COLD_BELOW_C:
        seen = last_worn(wears)
        coats = sorted((i for i in items if _kind(i) == "outerwear"), key=lambda i: (seen.get(i["id"], date.min), i["id"]))
        if coats and len(look) < rules.RACK_MAX_PIECES:
            look.insert(1, coats[0])
            reason = "cold"
    if rain is not None and rain >= RAIN_FROM:
        reason = "rain"
    neglected = next((piece for piece in look if piece["id"] in old), None)
    if neglected:
        reason = "forgotten"
        line = stylist.day_line(reason, key, piece=neglected.get("name") or "That piece")
    else:
        line = stylist.day_line(reason, key)
    return {"itemIds": [piece["id"] for piece in look], "reason": reason, "line": line, **extra}


def mood(streak: int, last_day: date | None, today: date) -> dict[str, str] | None:
    """Dramatic after days away, smug on a streak, otherwise nothing special."""
    if last_day and (today - last_day).days >= AWAY_DAYS:
        name = "dramatic"
    elif streak >= SMUG_STREAK:
        name = "smug"
    else:
        return None
    return {"mood": name, "line": stylist.day_line(name, str(today))}
