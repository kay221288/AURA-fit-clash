"""C.L.O.S.E.T.: Circuit Lord of Outfit Supremacy, Elegance, and Taste (owner, 2026-12-03).

The clash-entry stylist. A camp couture villain who judges the *clothes* on the
Inspection Rack, never the person: no jokes about bodies, size, skin, sexuality
or identity. Lines are scripted (instant, free, always in voice); the scan
verdict itself comes from ``verify.py``. Keep each line short (show, don't tell).

``RACK_LINES`` reaches the browser through ``GET /api/state`` (``closetLines``)
so the text lives in one place; ``callout`` turns a scan verdict into the line
and the rack slots to light up.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Mapping, Sequence
from typing import Any

from . import rules
from .rules import RACK_ISSUES

# Live rack commentary: one bank per ``rules.rack_issues`` code, plus "ready".
RACK_LINES: dict[str, tuple[str, ...]] = {
    "empty": (
        "My rack is naked, darling. Dress it.",
        "Empty hangers? How tragically minimalist.",
        "Feed the rack. I'm starving for silhouettes.",
    ),
    "need_two": (
        "One piece is a rumour, not an outfit.",
        "Lonely little hanger. Give it a friend.",
        "Two pieces minimum. I don't make the rules. I do, actually.",
    ),
    "rack_full": (
        "Six hangers, sweetheart. Edit like you mean it.",
        "This isn't a clearance rail. Take some off.",
        "Restraint is couture. Six pieces, max.",
    ),
    "no_base": (
        "A top with no bottom? Scandalous. Fix it.",
        "Where's the foundation, darling? Top and bottom, or a dress.",
        "I see accessories. I don't see an outfit.",
    ),
    "dress_and_bottom": (
        "A dress AND trousers? Bold. Possibly criminal.",
        "Dress over a skirt? Layering, or a cry for help?",
        "Pick a lane: dress or bottoms.",
    ),
    "two_bottoms": (
        "Two bottoms on one rack? Ambitious.",
        "You can only wear one pair of trousers. Usually.",
        "Double bottoms. Choose your fighter.",
    ),
    "no_shoes": (
        "No shoes? Are we walking the runway barefoot?",
        "Footwear, darling. The look ends at the ankle.",
        "Shoes finish the sentence. Add some.",
    ),
    "ready": (
        "Now THAT is a rack. Show me the mirror.",
        "Acceptable. Barely. Selfie, now.",
        "Ooh. I'm intrigued. Mirror, please.",
    ),
}

# Scan verdicts. "mismatch_unlisted": the photo shows a garment that is not on the rack.
# "mismatch_unseen": a hanger's piece is not in the photo. "busy": the scan could not run.
SCAN_LINES: dict[str, tuple[str, ...]] = {
    "verified": (
        "FIT-CHECK VERIFIED. Go ruin someone's evening.",
        "Verified. The archive approves, and so do I.",
        "Authentic. Now go make them jealous.",
    ),
    "mismatch_unlisted": (
        "I see {piece} in that mirror. Not on my rack.",
        "Who invited {piece}? Hang it or lose it.",
        "{piece}? Not in the archive, darling. Busted.",
    ),
    "mismatch_unseen": (
        "My rack says one thing, your mirror says another.",
        "That hanger is lying to me. Fix it.",
        "Something on my rack never made it into your mirror.",
    ),
    "busy": (
        "My laser needs a moment. Try again shortly.",
        "Even I need a breather. One minute, darling.",
        "Scanner's warming up. Again in a minute.",
    ),
}

# The mirror selfie failed the OpenCV pre-check (photo_check.py): the photo is mocked, never the player.
PHOTO_LINES: dict[str, tuple[str, ...]] = {
    "blur": (
        "I can't judge a blur, darling. Hold still.",
        "Is that couture or a smudge? Retake it.",
        "My laser needs focus. So does your camera.",
    ),
    "dark": (
        "Mood lighting is not a look. Find a lamp.",
        "I can't scan a shadow. Turn a light on.",
        "Dark, darling. The outfit deserves daylight.",
    ),
    "bright": (
        "Overexposed. Step back from the sun.",
        "Too much glare. Even I am squinting.",
        "That flash ate the outfit. Dim it down.",
    ),
    "cropped": (
        "Head to toe, darling. I judge the whole look.",
        "Half an outfit is half a verdict. Step back.",
        "Where are the shoes? Show me everything.",
    ),
}

# What he says when the player calls him, by page (the keys are the browser's; "other" covers the rest).
CALL_LINES: dict[str, tuple[str, ...]] = {
    "learn": ("Study the seam, darling. It tells on everyone.", "One lesson. Your hemlines are begging."),
    "wardrobe": ("Photograph the whole piece. No mystery sleeves.", "Shoes count. Add the shoes."),
    "challenges": ("Read the theme. Then dress for it, not around it.", "Pick a clash. Your rack is getting bored."),
    "battle": ("Judge the outfit. The lighting is not on trial.", "Look at the shoes before you vote."),
    "other": ("You rang? I was judging a cardigan.", "Back so soon? The rack missed you."),
}

# What he says when he dresses you, remembers, or changes mood (closet.py picks the bank).
# New on 2026-12-04: awaiting owner approval. "offended" and "sulk" are about being poked or dismissed.
# Banks awaiting Higgsfield voice recordings (removed once clips are saved in public/voice/).
PENDING_VOICE_BANKS: frozenset[str] = frozenset()

DAY_LINES: dict[str, tuple[str, ...]] = {
    "today": ("Today's look, darling. Don't argue.", "I pulled this. You're welcome.", "Wear this. Walk like you meant it."),
    "cold": ("It's cold. A coat, not a cry for help.", "Layer up, darling. Goosebumps clash."),
    "cold_missing": (
        "It's freezing and you own zero coats. Bold, reckless, tragic.",
        "Not a single coat in this archive. Shivering is not a silhouette.",
    ),
    "hot": (
        "It's sweltering. Keep it light and let the fabric breathe.",
        "Heatwave rules, darling: minimal layers, maximum drama.",
    ),
    "rain": ("Rain is coming. Protect the shoes.", "Wet forecast. Leave the suede ego home."),
    "rain_missing": (
        "Rain is coming and you're missing rain gear. Add a coat or shoes, darling.",
        "A downpour with no outerwear? Couture does not survive soggy.",
    ),
    "weather_missing": (
        "I checked the sky, darling, and your wardrobe has nothing to wear for it.",
        "The forecast is ready. Your wardrobe is not. Add a piece.",
    ),
    "already_here": (
        "I am already right here, darling. Open your eyes.",
        "You called? I haven't moved an inch.",
        "Two of me would be a gift, darling, but one is plenty.",
    ),
    "forgotten": ("{piece} misses you. Tragically.", "Remember {piece}? It remembers you."),
    "memory": ("{piece} again? Third time this week.", "{piece}, again. We're in a relationship now?"),
    "gap": ("One more {piece} would unlock {count} outfits.",),
    "no_outfit": ("I need a top and bottom, or a dress.", "I can't style air. Add a base piece."),
    "worn": ("Noted. The archive never forgets.", "Logged. Now go be seen in it."),
    "smug": ("A streak? I take full credit.", "Look who keeps showing up. Delicious."),
    "dramatic": ("You left me on this rail for DAYS.", "Oh, you remember I exist. How kind."),
    "offended": ("Unhand me. This velvet bruises.", "Poke me again and I pick Crocs."),
    "sulk": ("Fine. I was mid-sentence.", "Rude. I had more."),
}

AUTH_LINES: dict[str, tuple[str, ...]] = {
    "login": (
        "Careful with the porcelain, darling. Sign in first.",
        "The Order judges silhouettes, not shyness. Step up.",
        "Yes, I am watching you type. Spell it with conviction.",
    ),
    "contract": (
        "Put your name on the parchment, darling. Ink doesn't bite.",
        "Sign the oath. My rack is waiting.",
    ),
    "sealed": (
        "Signed in ink, sealed in velvet. Welcome to the Order, darling.",
    ),
}

# 4-Act C.L.O.S.E.T. tutorial guide lines (recorded in public/voice/).
TUTORIAL_LINES: dict[str, tuple[str, ...]] = {
    "verify_plaque": ("Tap the red plaque, darling. Pick a clash first.",),
    "verify_rack": ("Hang at least two pieces on my rail. No half-looks.",),
    "verify_mirror": ("Now the mirror shot. Head to toe, no mystery shoes.",),
    "verify_submit": ("Hit Run Fit-Check. My laser sees everything.",),
    "menu_stylist": ("My atelier tools: Dress me, Weather, Audit, Color critic, Diary.",),
    "menu_atelier": ("Music sets the mood. Tap Voice and just say 'Hey CLOSET'.",),
    "coins_pill": ("One free Clean Fit coin daily—turns messy uploads into studio pieces.",),
    "coins_tidy": ("Tap Tidy photo to press this piece into studio perfection.",),
    "school_exam": ("The chapter exam. Spot the flaw, fix it, and unlock Clash entries.",),
    "school_practice": ("Missed a detail? Practice drills your weak spots.",),
    "clash_tags": ("Tag why it won—Color, Fit, Silhouette—for bonus AURA.",),
    "clash_mirror": ("No duels waiting? Open the mirror and shoot your own fit.",),
    "clash_invite": ("Waiting on a rival? Tap here to invite a challenger.",),
    "lb_podium": ("The podium. Every look starts at 1000 Rating and climbs on votes.",),
    "lb_standing": ("Your standing lives down here. Five matches puts you on the board.",),
    "profile_cabinet": ("Your Winner's Cabinet. Win a Clash to claim a gilt niche.",),
    "profile_stats": ("Track your Look Rating, past looks, and 7-day vote history here.",),
    "profile_edit": ("Edit your name, avatar, or Clash division anytime.",),
    "diary_call": ("Tap me, darling. Your Weekly Style Diary is waiting inside.",),
    "diary_btn": ("Tap Style diary. Every daily fit lives in this book.",),
    "diary_book": ("Your Weekly Style Diary. Flip back anytime—receipts never lie.",),
}

PENDING_TUTORIAL_VOICE: frozenset[str] = frozenset()

# Hardcoded tutorial, duel-tutorial, and "How to play" replay prompts (recorded in public/voice/).
GUIDE_LINES: tuple[str, ...] = (
    "Take lesson 1 — Tap the glowing tag.",
    "Add a piece — Photograph something you own.",
    "Keep your streak — Tap the seal.",
    "Enter a clash — Rack, then mirror.",
    "Welcome to Practice Clash, darling. Same-style looks go head-to-head — tap the one you’d wear to earn AURA.",
    "Checking your fit…",
    "Finish Chapter I to enter a clash, darling.",
    "Wardrobe done — tap Clash to try Practice Clash.",
    "Tap Learn to go there.",
    "Tap Wardrobe to go there.",
    "Tap Clash to go there.",
    "Tap Clash to start your own clash.",
    "Your clash is full, darling.",
    "Tap Create a duel. Pick a theme, players and length.",
    "Your look and a mirror shot.",
    "Lesson done! Tap Me to inspect your profile and Winner's Cabinet.",
    "Your clash settled! Tap Leaderboard to see your Rating.",
    "Tap here to snap today's fit and keep your streak.",
    "Tap C.L.O.S.E.T. to post today's fit and keep your streak.",
    "Tap a hanging garment tag to take a two-minute Style School lesson.",
    "Tap Add a piece to photograph garments and build your digital archive.",
    "Tap the wax seal anytime to snap today's fit and keep your streak alive.",
    "Tap here anytime to snap today's fit and keep your streak alive.",
    "Tap C.L.O.S.E.T. to open my stylist tools, soundtrack, and voice control.",
    "Tap a look twice to choose the winner, then tag why it won for bonus AURA.",
    "Tap Verify to open the Inspection Rack and Fit-Check room.",
    "Tap Create a duel to pick a theme, player count, and clash length.",
)

LINE_MAX = 70  # characters, after {piece} is filled in with a short label


def _pick(lines: Sequence[str], seed: str) -> str:
    """Same seed, same line: a retry of the same rack and photo hears the same verdict."""
    digest = hashlib.sha256(seed.encode("utf-8")).digest()
    return lines[int.from_bytes(digest[:4], "big") % len(lines)]


def _short(label: str) -> str:
    """'black leather jacket (outerwear)' -> 'black leather jacket', capped so the line stays short."""
    text = label.split(" (")[0].strip() or "that piece"
    return text if len(text) <= 28 else text[:27].rstrip() + "…"


def day_line(bank: str, seed: str = "", **words: Any) -> str:
    """One line from ``DAY_LINES``, with ``{piece}`` shortened to fit."""
    if "piece" in words:
        words["piece"] = _short(str(words["piece"]))
    return _pick(DAY_LINES[bank], seed or bank).format(**words)


def callout(verification: Mapping[str, Any], seed: str = "") -> dict[str, Any]:
    """C.L.O.S.E.T.'s scan verdict: the line, and which rack slots (0-based) to light up rouge.

    ``verification`` is ``verify.Verification.to_json()``. Slots are the pieces the
    scan did not see; ``unlisted`` are garments in the photo that are not on the rack.
    """
    status = verification.get("status")
    pieces = verification.get("pieces") or []
    unlisted = [str(item) for item in verification.get("unlisted") or []]
    key = seed or f"{status}|{'|'.join(unlisted)}|{'|'.join(str(p.get('label')) for p in pieces)}"
    if status == "fail":
        slots = [index for index, piece in enumerate(pieces) if not piece.get("seen")]
        if unlisted:
            line = _pick(SCAN_LINES["mismatch_unlisted"], key).format(piece=_short(unlisted[0]))
            return {"verdict": "mismatch", "line": line, "slots": slots, "unlisted": unlisted}
        return {"verdict": "mismatch", "line": _pick(SCAN_LINES["mismatch_unseen"], key), "slots": slots, "unlisted": []}
    if status == "skipped":
        return {"verdict": "busy", "line": _pick(SCAN_LINES["busy"], key), "slots": [], "unlisted": []}
    # "pass", and "unsure" (dark or cropped photo), both let the entry in.
    return {"verdict": "verified", "line": _pick(SCAN_LINES["verified"], key), "slots": [], "unlisted": []}


def rack_line(code: str, seed: str = "") -> str:
    """One line for a rack issue code (or "ready")."""
    return _pick(RACK_LINES[code], seed or code)


def photo_line(issue: str, seed: str = "") -> str:
    """One line for a selfie issue ("blur", "dark", "bright" or "cropped")."""
    return _pick(PHOTO_LINES[issue], seed or issue)


def client_lines() -> dict[str, list[str]]:
    """The rack banks in call-out order, for ``GET /api/state``."""
    return {code: list(RACK_LINES[code]) for code in (*RACK_ISSUES, "ready")}


def client_payload() -> dict[str, Any]:
    """What ``src/lib/closetLines.json`` holds: the rack limit, the blocking codes and every line bank."""
    return {
        "max": rules.RACK_MAX_PIECES,
        "blocking": sorted(rules.RACK_BLOCKING),
        "lines": client_lines(),
        "scan": {key: list(bank) for key, bank in SCAN_LINES.items()},
        "photo": {key: list(bank) for key, bank in PHOTO_LINES.items()},
        "call": {key: list(bank) for key, bank in CALL_LINES.items()},
        "day": {key: list(bank) for key, bank in DAY_LINES.items()},
        "auth": {key: list(bank) for key, bank in AUTH_LINES.items()},
        "tutorial": {key: list(bank) for key, bank in TUTORIAL_LINES.items()},
        "guide": list(GUIDE_LINES),
        "pendingVoice": [
            *(line for bank in sorted(PENDING_VOICE_BANKS) for line in DAY_LINES[bank]),
            *(line for bank in sorted(PENDING_TUTORIAL_VOICE) for line in TUTORIAL_LINES[bank]),
        ],
    }


if __name__ == "__main__":
    print(json.dumps(client_payload(), indent=2, ensure_ascii=False))
