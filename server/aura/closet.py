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

from . import colors, rules, stylist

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
    "dark_already_on": (
        "dark_already_on.mp3",
        "Already in dark mode, darling.",
    ),
    "dark_already_off": (
        "dark_already_off.mp3",
        "Already in full gallery light, darling.",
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
    "nav_wardrobe": (
        "nav_wardrobe.mp3",
        "Your wardrobe, darling. What are we styling?",
    ),
    "nav_learn": (
        "nav_learn.mp3",
        "Back to Style School, darling.",
    ),
    "nav_battle": (
        "nav_battle.mp3",
        "Right to the Clash runway, darling.",
    ),
    "nav_leaderboard": (
        "nav_leaderboard.mp3",
        "Let’s see who’s leading the Hall of Mirrors.",
    ),
    "nav_profile": (
        "nav_profile.mp3",
        "Your atelier profile, darling.",
    ),
    "critic_prompt": (
        "critic_prompt.mp3",
        "Tap 2–3 pieces in your wardrobe for a CIELAB color verdict, darling.",
    ),
    "critic_one_more": (
        "critic_one_more.mp3",
        "1 selected—tap one more piece for the verdict.",
    ),
    "mirror_love": (
        "mirror_love.mp3",
        "Of course you do.",
    ),
    "mirror_fairest": (
        "mirror_fairest.mp3",
        "…Me. Obviously. Next question.",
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

VOICE_MOODS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("all-black", ("all black", "all-black", "noir", "monochrome black")),
    ("monochrome", ("monochrome", "tonal", "one color", "single color")),
    ("quiet-luxury", ("quiet luxury", "old money", "minimalist", "minimal", "clean", "capsule")),
    ("date-night", ("date night", "date", "dinner", "evening", "romantic", "night out", "party", "cocktail")),
    ("office", ("office", "work", "meeting", "business", "corporate", "interview", "smart")),
    ("rainy-day", ("rainy day", "rainy", "wet", "storm")),
    ("casual", ("casual", "weekend", "errands", "chill", "relaxed", "coffee", "everyday")),
)


def parse_voice_command(transcript: str) -> dict[str, Any]:
    """Parse natural speech after 'Hey CLOSET' into an intent plus optional mood/color/category slots."""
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
    if any(word in text for word in ("music", "song", "track", "playlist", "soundtrack", "beat", "audio")):
        padded_m = f" {text} "
        if any(f" {w} " in padded_m for w in ("stop", "close", "shut", "pause", "off", "mute", "quiet", "silence", "kill", "end")):
            return {"intent": "music", "action": "stop"}
        if any(f" {w} " in padded_m for w in ("previous", "prev", "back", "last")):
            return {"intent": "music", "action": "prev"}
        if any(f" {w} " in padded_m for w in ("next", "skip", "another", "change")):
            return {"intent": "music", "action": "next"}
        return {"intent": "music"}
    bare_text = text.removeprefix("please ").removesuffix(" please").strip()
    if bare_text in ("stop", "stop it", "stop playing", "pause", "mute", "silence", "turn it off", "shut it off"):
        return {"intent": "music", "action": "stop"}
    if any(phrase in text for phrase in ("audit my closet", "audit closet", "audit wardrobe", "capsule audit", "what am i missing", "closet gap", "audit")):
        return {"intent": "audit"}
    if any(phrase in text for phrase in ("repeat offender", "overworn", "overwearing", "wear too much")):
        return {"intent": "history", "mode": "repeat"}
    if any(phrase in text for phrase in ("comeback", "forgotten", "unworn", "back of my closet", "neglected")):
        return {"intent": "history", "mode": "comeback"}
    if any(phrase in text for phrase in ("critique", "color harmony", "does this match", "judge my look", "ask closet")):
        return {"intent": "critic"}

    def _match_page(t: str) -> str | None:
        if any(w in t for w in ("leaderboard", "ranks", "ranking", "top picks", "hall of mirrors")):
            return "Leaderboard"
        if any(w in t for w in ("wardrobe", "archive", "my clothes", "closet page")):
            return "Wardrobe"
        if any(w in t for w in ("learn", "lesson", "school", "academy", "chapter", "exam", "study", "course")):
            return "Learn"
        if any(w in t for w in ("clash", "battle", "duel", "vote", "voting", "runway")):
            return "Battle"
        if any(w in t for w in ("profile", "my page", "diary", "streak", "trophy", "cabinet", "account")):
            return "Profile"
        return None

    if any(phrase in text for phrase in ("go to ", "open ", "show me ", "switch to ", "take me to ", "bring me to ", "head to ")):
        view = _match_page(text) or ("Profile" if " me " in f" {text} " else None)
        if view:
            return {"intent": "navigate", "view": view}

    mood = next((name for name, kws in VOICE_MOODS if any(kw in text for kw in kws)), None)
    if mood != "rainy-day" and any(word in text for word in ("weather", "forecast", "rain", "raining", "temperature", "cold outside", "hot outside", "umbrella")):
        return {"intent": "weather"}

    page_view = _match_page(text)
    if page_view:
        return {"intent": "navigate", "view": page_view}

    color = next((c for c in VOICE_COLORS if f" {c} " in f" {text} "), None)
    cat_text = text.replace("dress me", "style me")
    category = next((cat for kw, cat in VOICE_CATEGORIES.items() if f" {kw} " in f" {cat_text} "), None)
    dress_triggers = ("dress", "outfit", "clothes", "wear", "style me", "fit", "give me", "pick", "pull", "look", "something")
    if mood or color or category or any(t in text for t in dress_triggers):
        res: dict[str, Any] = {"intent": "dress", "color": color, "category": category}
        if mood:
            res["mood"] = mood
        return res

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


# -- Occasion & Mood Styling, Capsule Gap Audit, Repeat/Comeback Callouts --

_MOOD_LABELS = {
    "all-black": "all-black noir",
    "monochrome": "tonal monochrome",
    "quiet-luxury": "quiet luxury",
    "date-night": "date night",
    "office": "office tailoring",
    "rainy-day": "rainy day",
    "casual": "off-duty casual",
}


def _matches_mood(item: Row, mood: str | None) -> bool:
    info = colors.item_color_info(dict(item))
    base = info.base if info else str(item.get("color") or "").lower()
    if mood == "all-black":
        return base in ("black", "charcoal")
    if mood == "quiet-luxury":
        return bool(info and info.neutral)
    return True


def _pick_best_harmony_look(
    items: Sequence[Row],
    hero: Row,
    require_outerwear: bool = False,
) -> tuple[list[Row], dict[str, Any] | None]:
    """Build a top+bottom+shoes (or dress+shoes) look around hero maximizing CIELAB harmony."""
    by_kind: dict[str, list[Row]] = {}
    for item in items:
        if item["id"] != hero["id"]:
            by_kind.setdefault(_kind(item), []).append(item)

    def best_partner(kind: str, anchors: Sequence[Row]) -> Row | None:
        cands = by_kind.get(kind, [])
        if not cands:
            return None
        def score_cand(c: Row) -> int:
            c_info = colors.item_color_info(dict(c))
            if not c_info:
                return 75
            scores = []
            for a in anchors:
                a_info = colors.item_color_info(dict(a))
                if a_info:
                    scores.append(int(colors.color_harmony(c_info.hex, a_info.hex)["score"]))
            return min(scores) if scores else 75
        return max(cands, key=score_cand)

    cat = _kind(hero)
    chosen: list[Row] = [hero]
    if cat == "top":
        b = best_partner("bottom", chosen)
        if b:
            chosen.append(b)
    elif cat == "bottom":
        t = best_partner("top", chosen)
        if t:
            chosen.insert(0, t)
    elif cat != "dress":
        d = best_partner("dress", chosen)
        if d:
            chosen.append(d)
        else:
            t = best_partner("top", chosen)
            if t:
                chosen.append(t)
            b = best_partner("bottom", chosen)
            if b:
                chosen.append(b)

    if require_outerwear and cat != "outerwear":
        o = best_partner("outerwear", chosen)
        if o and len(chosen) < rules.RACK_MAX_PIECES:
            chosen.append(o)

    if cat != "shoes":
        s = best_partner("shoes", chosen)
        if s and len(chosen) < rules.RACK_MAX_PIECES:
            chosen.append(s)

    harmony = colors.evaluate_outfit_harmony([dict(p) for p in chosen]) if len(chosen) >= 2 else None
    return chosen, harmony


def style_for_mood(
    items: Sequence[Row],
    mood: str | None = None,
    color: str | None = None,
    category: str | None = None,
) -> dict[str, Any]:
    """Pick a full outfit for an occasion, mood, or color using CIELAB harmony."""
    if not items:
        return {
            "ok": False,
            "itemIds": [],
            "face": "judging",
            "missing": ["pieces"],
            "line": "Your archive is empty, darling. Upload a few pieces before demanding couture.",
        }

    def match_color(item: Row) -> bool:
        if not color:
            return True
        hay = f"{item.get('color') or ''} {item.get('name') or ''}".lower()
        return color in hay

    def match_cat(item: Row) -> bool:
        return not category or _kind(item) == category

    candidates = [
        item for item in items
        if match_color(item) and match_cat(item) and _matches_mood(item, mood)
    ]

    # Rainy day requires outerwear + shoes
    if mood == "rainy-day":
        has_coat = any(_kind(i) == "outerwear" for i in items)
        has_shoes = any(_kind(i) == "shoes" for i in items)
        if not has_coat or not has_shoes:
            missing = [m for m, ok in (("outerwear", has_coat), ("shoes", has_shoes)) if not ok]
            return {
                "ok": False,
                "itemIds": [],
                "face": "judging",
                "missing": missing,
                "line": f"Rainy day with zero {' or '.join(missing)}? Couture does not survive soggy, darling.",
            }

    # Monochrome: pick the color family with >= 2 pieces if no explicit color given
    if mood == "monochrome" and not color and candidates:
        color_groups: dict[str, list[Row]] = {}
        for item in candidates:
            info = colors.item_color_info(dict(item))
            key = info.base if info else "neutral"
            color_groups.setdefault(key, []).append(item)
        best_group = max(color_groups.values(), key=len)
        if len(best_group) >= 2:
            candidates = best_group

    if not candidates:
        label = _MOOD_LABELS.get(mood or "", color or category or "that brief")
        return {
            "ok": False,
            "itemIds": [],
            "face": "judging",
            "missing": [label],
            "line": f"Not a single piece for {label} in your archive, darling. Upload one and I'll work miracles.",
        }

    # Prefer dress/top/bottom as hero so we build a full look
    priority = {"dress": 0, "top": 1, "bottom": 2, "outerwear": 3, "shoes": 4}
    hero = min(candidates, key=lambda i: priority.get(_kind(i), 5))
    pool = candidates if mood in ("all-black", "quiet-luxury", "monochrome") and len(candidates) >= 2 else items
    chosen, harmony = _pick_best_harmony_look(pool, hero, require_outerwear=(mood in ("rainy-day", "office")))

    cats = {_kind(p) for p in chosen}
    missing: list[str] = []
    if "dress" not in cats:
        if "top" not in cats:
            missing.append("top")
        if "bottom" not in cats:
            missing.append("bottom")
    if "shoes" not in cats:
        missing.append("shoes")

    mood_label = _MOOD_LABELS.get(mood or "", " ".join(x for x in (color, category) if x) or "today")
    names = " + ".join(str(p.get("name") or "piece") for p in chosen[:3])
    if missing:
        line = f"Pulled {names} for {mood_label}, though you're missing {missing[0]}—we can't leave the atelier half-dressed."
        face = "retake"
    elif harmony and harmony.get("ok"):
        line = f"{mood_label.capitalize()}: {names}. {harmony['label']} ({harmony['score']}/100)—wear it like you own the block."
        face = "verified"
    else:
        line = f"Pulled {names} for your {mood_label} mood, darling. You're welcome."
        face = "verified"

    return {
        "ok": True,
        "itemIds": [p["id"] for p in chosen],
        "face": face,
        "missing": missing,
        "harmony": harmony,
        "line": line,
    }


def capsule_audit(items: Sequence[Row]) -> dict[str, Any]:
    """Scan wardrobe category balance and neutral-vs-accent ratio for capsule gaps."""
    total = len(items)
    cats = Counter(_kind(item) for item in items)
    neutrals = 0
    accents = 0
    for item in items:
        info = colors.item_color_info(dict(item))
        if info and info.neutral:
            neutrals += 1
        elif info:
            accents += 1
        else:
            neutrals += 1

    if total == 0:
        return {
            "status": "empty",
            "total": 0,
            "categories": dict(cats),
            "neutrals": 0,
            "accents": 0,
            "missing": ["top", "bottom", "shoes"],
            "line": "An empty archive? Minimalism has gone too far, darling. Upload your staples.",
        }

    missing: list[str] = []
    if cats["bottom"] == 0 and cats["dress"] == 0:
        missing.append("bottom")
    if cats["top"] == 0 and cats["dress"] == 0:
        missing.append("top")
    if cats["shoes"] == 0:
        missing.append("shoes")
    if cats["outerwear"] == 0:
        missing.append("outerwear")

    if cats["top"] >= 3 and cats["bottom"] == 0:
        line = f"{cats['top']} tops and zero trousers or skirts—we're building a house with no foundation, darling."
        status = "gap"
    elif cats["shoes"] == 0 and (cats["top"] + cats["dress"]) >= 2:
        line = "Gorgeous silhouettes, zero shoes. Are we floating down the runway barefoot?"
        status = "gap"
    elif accents > neutrals and neutrals <= 2:
        line = f"{accents} statement shades and barely any neutrals—anchor the drama with black or cream trousers."
        status = "gap"
    elif accents == 0 and total >= 4:
        line = f"All {neutrals} neutrals and zero accents? Safe, darling, but a little crimson or olive wouldn't kill you."
        status = "gap"
    elif missing:
        line = f"Missing {missing[0]} in this capsule—add one to multiply your looks."
        status = "gap"
    else:
        line = f"Balanced capsule, darling: {neutrals} neutrals, {accents} accents across {total} pieces. The foundation holds."
        status = "balanced"

    return {
        "status": status,
        "total": total,
        "categories": dict(cats),
        "neutrals": neutrals,
        "accents": accents,
        "missing": missing,
        "line": line,
    }


def wardrobe_history_callout(
    items: Sequence[Row],
    wears: Sequence[Row],
    today: date,
    mode: str = "auto",
) -> dict[str, Any]:
    """Detect repeat offenders (3+ wears in a row or week) or pull a forgotten comeback piece."""
    by_id = {item["id"]: item for item in items}
    if not by_id:
        return {"kind": "none", "itemIds": [], "face": "idle", "line": "No pieces in your archive yet, darling."}

    # Check consecutive wears (sorted newest first)
    sorted_wears = sorted(
        [w for w in wears if _day(w.get("worn_on"))],
        key=lambda w: _day(w.get("worn_on")) or date.min,
        reverse=True,
    )
    repeat_piece: Row | None = None
    if len(sorted_wears) >= 3:
        recent_sets = [set(w.get("item_ids") or []) for w in sorted_wears[:3]]
        common = recent_sets[0] & recent_sets[1] & recent_sets[2]
        for pid in common:
            if pid in by_id:
                repeat_piece = by_id[pid]
                break

    if not repeat_piece:
        since = today - timedelta(days=MEMORY_DAYS)
        counts: Counter[str] = Counter()
        for wear in wears:
            day = _day(wear.get("worn_on"))
            if day and day > since:
                counts.update(wear.get("item_ids") or [])
        for pid, times in counts.most_common():
            if times >= MEMORY_TIMES and pid in by_id:
                repeat_piece = by_id[pid]
                break

    if mode == "repeat" or (mode == "auto" and repeat_piece):
        if repeat_piece:
            return {
                "kind": "repeat",
                "pieceId": repeat_piece["id"],
                "pieceName": repeat_piece.get("name") or "That piece",
                "itemIds": [repeat_piece["id"]],
                "face": "judging",
                "line": stylist.day_line("memory", repeat_piece["id"], piece=repeat_piece.get("name") or "That piece"),
            }
        if mode == "repeat":
            return {
                "kind": "none",
                "itemIds": [],
                "face": "verified",
                "line": "No repeat offenders this week—you're actually rotating your archive. Shocking.",
            }

    # Comeback look: oldest unworn or longest-neglected piece
    seen = last_worn(wears)
    unworn = [item for item in items if item["id"] not in seen]
    hero = unworn[0] if unworn else min(items, key=lambda i: seen.get(i["id"], date.min))
    chosen, _ = _pick_best_harmony_look(items, hero)
    return {
        "kind": "comeback",
        "pieceId": hero["id"],
        "pieceName": hero.get("name") or "That piece",
        "itemIds": [p["id"] for p in chosen],
        "face": "ready",
        "line": f"Comeback tour for {hero.get('name') or 'this piece'}—it's been gathering dust in the back row.",
    }
