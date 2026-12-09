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
HOT_FROM_C = 28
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
    key = f"{seed}|{today}|{turn}"
    if not ranked:
        reason = "weather_missing" if (temp is not None or rain is not None) else "no_outfit"
        return {"itemIds": [], "reason": reason, "line": stylist.day_line(reason, key if reason == "weather_missing" else seed), **extra}
    look = list(ranked[turn % len(ranked)])
    old = forgotten(items, wears, today)
    reason = "today"
    seen = last_worn(wears)
    coats = sorted((i for i in items if _kind(i) == "outerwear"), key=lambda i: (seen.get(i["id"], date.min), i["id"]))
    has_shoes = any(_kind(i) == "shoes" for i in items)
    if temp is not None and temp < COLD_BELOW_C:
        if coats and len(look) < rules.RACK_MAX_PIECES:
            look.insert(1, coats[0])
            reason = "cold"
        elif not coats:
            reason = "cold_missing"
    elif temp is not None and temp >= HOT_FROM_C:
        reason = "hot"
    if rain is not None and rain >= RAIN_FROM:
        if coats and has_shoes:
            if coats[0] not in look and len(look) < rules.RACK_MAX_PIECES:
                look.insert(1, coats[0])
            reason = "rain"
        else:
            reason = "rain_missing"
    neglected = next((piece for piece in look if piece["id"] in old), None)
    if neglected and reason not in ("cold_missing", "rain_missing"):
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


# -- Wardrobe Weather Stylist (Open-Meteo live rules, mirrored in src/lib/wardrobeWeather.js) --

WEATHER_COLD_BELOW_C = 19.0
WEATHER_WIND_ABOVE_KMH = 25.0
WEATHER_RAIN_CODE_FROM = 51

WEATHER_AUDIO_PREFIX = "/audio/closet/weather/"

WEATHER_COPY: dict[str, tuple[str, str]] = {
    "rain_ok": (
        "weather_rain_ok.mp3",
        "It's pouring outside, darling, and we are NOT doing wet-dog chic. Grab this outerwear and closed shoes—consider it a fashion forecast.",
    ),
    "cold_ok": (
        "weather_cold_ok.mp3",
        "Winter is coming, honey, and the wind is disrespectful. Layer this jacket over your top before you freeze to death.",
    ),
    "hot_ok": (
        "weather_hot_ok.mp3",
        "Thirty-two degrees and blazing. Some like it hot, darling, I prefer breathable. Throw on this light fit and survive.",
    ),
    "missing_coat": (
        "weather_missing_coat.mp3",
        "It’s freezing out there and you have ZERO jackets in this archive? Honey, I am not letting you end up like Jack on that floating door. Upload a coat, now.",
    ),
    "missing_shoes": (
        "weather_missing_shoes.mp3",
        "Torrential rain, darling, and not a single pair of proper boots? Click your heels all you want, we are NOT in Kansas anymore. Upload real footwear.",
    ),
    "missing_general": (
        "weather_missing_general.mp3",
        "I checked the weather, I checked your racks, and… nothing fits? Ugh, as if! Groundbreaking. Feed my archive before you step outside looking tragic.",
    ),
}

MENU_AUDIO_PREFIX = "/audio/closet/menu/"

MENU_COPY: dict[str, tuple[str, str]] = {
    "music_switch": (
        "music_switch.mp3",
        "New tempo, darling. A proper runway demands a proper beat—walk like the front row is watching.",
    ),
    "music_off": (
        "music_off.mp3",
        "Silence in the atelier? Very minimalist. Very tortured genius. Bring me better tracks soon, darling.",
    ),
    "dark_mode_on": (
        "dark_mode_on.mp3",
        "Dimming the lights? Oh, dramatic. After-hours couture—now the silhouettes really whisper.",
    ),
    "dark_mode_off": (
        "dark_mode_off.mp3",
        "Back to full gallery lighting, darling. Nowhere to hide a bad seam now.",
    ),
    "voice_wake": (
        "voice_wake.mp3",
        "You rang? What's the fashion emergency?",
    ),
    "voice_color_missing": (
        "voice_color_missing.mp3",
        "Not a single piece in that shade in your archive, darling. Upload one and I'll work miracles.",
    ),
    "voice_unknown": (
        "voice_unknown.mp3",
        "Speak clearly, darling—ask me for weather, an outfit, music, or dark mode.",
    ),
}


def menu_reaction(kind: str) -> dict[str, str]:
    """Return C.L.O.S.E.T.'s line and audio clip path for a dropdown menu toggle."""
    clip, line = MENU_COPY[kind]
    return {"kind": kind, "line": line, "audio": f"{MENU_AUDIO_PREFIX}{clip}"}


# -- Natural-language voice command parser (mirrored in src/lib/closetVoiceCmd.js) --

VOICE_COLORS = (
    "pink", "black", "white", "ivory", "cream", "navy", "blue", "red", "burgundy",
    "crimson", "green", "olive", "beige", "camel", "brown", "grey", "gray",
    "charcoal", "yellow", "gold", "purple", "lavender", "orange", "rust", "denim",
)

VOICE_CATEGORIES = {
    "dress": "dress", "gown": "dress", "slip": "dress",
    "coat": "outerwear", "jacket": "outerwear", "blazer": "outerwear", "outerwear": "outerwear",
    "shoes": "shoes", "boots": "shoes", "heels": "shoes", "loafers": "shoes", "sneakers": "shoes",
    "top": "top", "shirt": "top", "tee": "top", "sweater": "top", "knit": "top", "blouse": "top",
    "pants": "bottom", "trousers": "bottom", "jeans": "bottom", "skirt": "bottom", "shorts": "bottom",
}


def parse_voice_command(transcript: str) -> dict[str, Any]:
    """Parse natural speech after 'Hey CLOSET' into an intent plus optional color/category slots."""
    text = " ".join(str(transcript or "").lower().split())
    if not text:
        return {"intent": "wake"}

    # Strip wake word prefix if still present (including common speech-recognition mis-transcriptions)
    wake_names = ("closet", "closest", "close it", "clauset", "clozet", "claus it", "claws it", "cosette", "c.l.o.s.e.t", "c l o s e t")
    prefixes = tuple(f"{lead} {name}".strip() for lead in ("hey", "hi", "hello", "ok", "okay", "a", "") for name in wake_names)
    for prefix in prefixes:
        if text == prefix:
            return {"intent": "wake"}
        if text.startswith(prefix + " ") or text.startswith(prefix + ","):
            text = text[len(prefix):].lstrip(" ,.:!?")
            break
    if not text:
        return {"intent": "wake"}

    if any(word in text for word in ("bye", "go away", "dismiss", "leave", "shoo", "close closet", "shut up")):
        return {"intent": "dismiss"}
    if any(phrase in text for phrase in ("dark mode", "lights off", "dim the lights", "night mode")):
        return {"intent": "dark", "value": True}
    if any(phrase in text for phrase in ("light mode", "lights on", "day mode", "bright mode")):
        return {"intent": "dark", "value": False}
    if any(word in text for word in ("music", "song", "track", "playlist", "soundtrack", "beat")):
        if any(f" {w} " in f" {text} " for w in ("stop", "pause", "off", "mute", "quiet", "silence", "kill", "end")):
            return {"intent": "music", "action": "stop"}
        return {"intent": "music"}
    if any(word in text for word in ("weather", "forecast", "rain", "raining", "temperature", "cold outside", "hot outside", "umbrella")):
        return {"intent": "weather"}
    if any(phrase in text for phrase in ("go to ", "open ", "show me ", "switch to ")):
        if any(w in text for w in ("wardrobe", "archive")):
            return {"intent": "navigate", "view": "Wardrobe"}
        if any(w in text for w in ("learn", "lesson", "school", "academy")):
            return {"intent": "navigate", "view": "Learn"}
        if any(w in text for w in ("clash", "battle", "duel", "vote")):
            return {"intent": "navigate", "view": "Battle"}
        if any(w in text for w in ("profile", "me", "streak")):
            return {"intent": "navigate", "view": "Profile"}

    color = next((c for c in VOICE_COLORS if f" {c} " in f" {text} "), None)
    cat_text = text.replace("dress me", "style me")
    category = next((cat for kw, cat in VOICE_CATEGORIES.items() if f" {kw} " in f" {cat_text} "), None)
    dress_triggers = ("dress", "outfit", "clothes", "wear", "style me", "fit", "give me", "pick", "pull", "look", "something")
    if color or category or any(t in text for t in dress_triggers):
        return {"intent": "dress", "color": color, "category": category}

    return {"intent": "unknown", "raw": text}


def classify_weather(temp: float, wind: float = 0.0, precipitation: float = 0.0, code: int = 0) -> str:
    """Classify Open-Meteo current readings into rain, cold, or hot."""
    if precipitation > 0 or code >= WEATHER_RAIN_CODE_FROM:
        return "rain"
    if temp < WEATHER_COLD_BELOW_C or wind > WEATHER_WIND_ABOVE_KMH:
        return "cold"
    return "hot"


def weather_stylist(
    items: Sequence[Row],
    temp: float,
    wind: float = 0.0,
    precipitation: float = 0.0,
    code: int = 0,
) -> dict[str, Any]:
    """Match a player's wardrobe against the active weather state and pick C.L.O.S.E.T.'s reaction."""
    state = classify_weather(temp, wind=wind, precipitation=precipitation, code=code)
    by_kind: dict[str, list[Row]] = {}
    for item in items:
        by_kind.setdefault(_kind(item), []).append(item)

    pick = lambda kind: by_kind.get(kind, [None])[0]
    outerwear = pick("outerwear")
    shoes = pick("shoes")
    top = pick("top")
    bottom = pick("bottom")
    dress = pick("dress")

    missing: list[str] = []
    chosen: list[Row] = []

    if state == "rain":
        if not outerwear:
            missing.append("outerwear")
        if not shoes:
            missing.append("shoes")
        if not missing:
            chosen.append(outerwear)
            if dress:
                chosen.append(dress)
            elif top and bottom:
                chosen.extend([top, bottom])
            elif top:
                chosen.append(top)
            chosen.append(shoes)
    elif state == "cold":
        for req in ("outerwear", "top", "bottom"):
            if not pick(req):
                missing.append(req)
        if not missing:
            chosen = [outerwear, top, bottom]
            if shoes:
                chosen.append(shoes)
    else:  # hot
        if dress:
            chosen = [dress]
        elif top and bottom:
            chosen = [top, bottom]
        else:
            missing.append("top or dress" if not top else "bottom")
        if not missing and shoes:
            chosen.append(shoes)

    if not missing:
        clip, line = WEATHER_COPY[f"{state}_ok"]
        return {
            "state": state,
            "ok": True,
            "mood": "verified",
            "itemIds": [piece["id"] for piece in chosen],
            "missing": [],
            "line": line,
            "audio": f"{WEATHER_AUDIO_PREFIX}{clip}",
        }

    if "outerwear" in missing:
        clip, line = WEATHER_COPY["missing_coat"]
    elif "shoes" in missing:
        clip, line = WEATHER_COPY["missing_shoes"]
    else:
        clip, line = WEATHER_COPY["missing_general"]

    return {
        "state": state,
        "ok": False,
        "mood": "judging",
        "itemIds": [],
        "missing": missing,
        "line": line,
        "audio": f"{WEATHER_AUDIO_PREFIX}{clip}",
    }
