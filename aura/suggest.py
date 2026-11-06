"""Outfit suggestions built only from clothes the player owns."""

import re

OCCASIONS = ("Casual", "Work", "Dinner Party", "Weekend", "Travel")

_OCCASION_WORDS = {
    "dinner": "Dinner Party",
    "party": "Dinner Party",
    "date": "Dinner Party",
    "work": "Work",
    "office": "Work",
    "interview": "Work",
    "meeting": "Work",
    "weekend": "Weekend",
    "travel": "Travel",
    "trip": "Travel",
    "flight": "Travel",
    "casual": "Casual",
    "errand": "Casual",
}


def item_key(items: list[dict]) -> str:
    return ",".join(str(item["id"]) for item in sorted(items, key=lambda row: row["id"]))


def suggest(
    items: list[dict],
    occasion: str,
    *,
    cold: bool = False,
    anchor_id: int | None = None,
    rejected: set[str] | None = None,
) -> list[dict]:
    """Pick one look. A dress stands in for a separate top and bottom."""
    rejected = rejected or set()
    groups: dict[str, list[dict]] = {}
    for item in items:
        groups.setdefault(item["category"], []).append(item)
    for group in groups.values():
        group.sort(key=lambda row: (row.get("times_worn") or 0, row["id"]))

    slots = ["Top", "Bottom", "Shoes"]
    if occasion == "Dinner Party":
        slots = ["Dress", "Top", "Bottom", "Shoes", "Accessory"]
    elif occasion == "Work":
        slots = ["Top", "Bottom", "Outerwear", "Shoes"]
    elif occasion == "Travel":
        slots = ["Top", "Bottom", "Shoes", "Outerwear"]
    if cold and "Outerwear" not in slots:
        slots.append("Outerwear")

    by_id = {item["id"]: item for item in items}
    anchor = by_id.get(anchor_id) if anchor_id else None

    for offset in range(6):
        chosen = _assemble(groups, slots, offset, anchor)
        if len(chosen) < 2 and not any(item["category"] == "Dress" for item in chosen):
            continue
        if item_key(chosen) not in rejected:
            return chosen
    return _assemble(groups, slots, 0, anchor)


def ask(items: list[dict], query: str, *, cold: bool = False, rejected: set[str] | None = None) -> dict:
    """Turn a short request into an occasion and a look from the closet."""
    words = re.findall(r"[a-z0-9]+", query.lower())
    occasion = "Casual"
    for word in words:
        if word in _OCCASION_WORDS:
            occasion = _OCCASION_WORDS[word]
            break
    useful = [word for word in words if word not in _OCCASION_WORDS and len(word) > 2]
    matched = items
    if useful:
        matched = [
            item
            for item in items
            if any(word in _blob(item) for word in useful)
        ]
    note = ""
    if useful and not matched:
        matched = items
        note = "Nothing in the closet matched those words, so this uses the whole closet."
    elif useful:
        note = "Built from closet pieces that match your request."
    return {
        "occasion": occasion,
        "items": suggest(matched, occasion, cold=cold, rejected=rejected),
        "note": note,
    }


def _blob(item: dict) -> str:
    return " ".join(
        [
            item.get("name") or "",
            item.get("category") or "",
            item.get("color") or "",
            item.get("brand") or "",
        ]
    ).lower()


def _pick(groups: dict[str, list[dict]], category: str, offset: int, used: set[int]) -> dict | None:
    choices = [item for item in groups.get(category, []) if item["id"] not in used]
    if not choices:
        return None
    return choices[offset % len(choices)]


def _assemble(
    groups: dict[str, list[dict]],
    slots: list[str],
    offset: int,
    anchor: dict | None,
) -> list[dict]:
    chosen: list[dict] = []
    used: set[int] = set()
    has_dress = False
    if anchor is not None:
        chosen.append(anchor)
        used.add(anchor["id"])
        has_dress = anchor["category"] == "Dress"
    for slot in slots:
        if slot in {"Top", "Bottom"} and has_dress:
            continue
        if any(item["category"] == slot for item in chosen):
            continue
        pick = _pick(groups, slot, offset, used)
        if pick is None and slot == "Top":
            pick = _pick(groups, "Dress", offset, used)
        if pick is None:
            continue
        chosen.append(pick)
        used.add(pick["id"])
        if pick["category"] == "Dress":
            has_dress = True
    return chosen
