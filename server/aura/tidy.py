"""Tidy Check: keep wardrobe photos clean enough to style with.

The flow for every wardrobe upload with a photo:

1. Gemini looks at the photo. Is it clothing? Is it messy? Which category?
2. If it is clean, the player's own photo is kept.
3. If it is messy and the FashionCLIP catalog is installed, the closest clean
   catalog image in the same category is returned as a suggestion, as long as
   the match is close enough (``AURA_TIDY_THRESHOLD``, cosine similarity).
   The player's own photo is always kept: the Fit Authenticator compares the
   mirror shot with it, so a lookalike must never replace it silently.
4. If it is messy but no catalog match is good enough, the photo is kept and
   the player is told why it was flagged.

Every step is optional. Without Gemini the check is skipped, and without the
catalog a messy photo is only flagged. An upload is never lost because an AI
service is down.
"""

from __future__ import annotations

import asyncio
import logging
from dataclasses import asdict, dataclass, field
from pathlib import Path

from .ai.gemini import Gemini, GeminiUnavailable
from .images import for_ai

log = logging.getLogger("aura.tidy")
TIDY_TIMEOUT_S = 25.0

# Statuses, from best to worst for the player.
CLEAN = "clean"  # photo kept as uploaded
SUGGESTED = "suggested"  # messy, kept, a clean catalog lookalike offered
FLAGGED = "flagged"  # messy, kept, player told why
SKIPPED = "skipped"  # no AI available, photo kept unchecked
REJECTED = "rejected"  # not clothing at all; nothing saved


@dataclass(frozen=True)
class TidyResult:
    status: str
    message: str
    category: str | None = None
    description: str = ""
    catalog_url: str | None = None
    catalog_name: str | None = None
    score: float | None = None
    reasons: tuple[str, ...] = field(default_factory=tuple)

    @property
    def keeps_upload(self) -> bool:
        return self.status != REJECTED

    def to_json(self) -> dict:
        data = asdict(self)
        data["reasons"] = list(self.reasons)
        return data


def _category_note(chosen: str, seen: str | None) -> str:
    if seen and seen != chosen:
        return f" It looks more like a {seen} than a {chosen}; you can change the category any time."
    return ""


async def find_catalog_match(photo: bytes, category: str, catalog_dir: Path, threshold: float):
    """Closest clean catalog image, or ``None``. Runs the encoder off the event loop."""
    from .ai.fashionclip import load_encoder
    from .catalog import get_catalog

    catalog = get_catalog(catalog_dir)
    if catalog is None or len(catalog) == 0:
        return None
    encoder = load_encoder(catalog_dir)
    if encoder is None:
        return None
    try:
        embedding = await asyncio.to_thread(encoder.embed, photo)
    except Exception:  # an encoder failure must not block the upload
        log.exception("FashionCLIP embedding failed")
        return None
    matches = catalog.search(embedding, category, k=1)
    if not matches or matches[0].score < threshold:
        return None
    return matches[0]


async def run_tidy_check(
    photo: bytes,
    category: str,
    gemini: Gemini | None,
    catalog_dir: Path,
    threshold: float,
) -> TidyResult:
    """Run Tidy Check on an already validated photo (see ``images.prepare_upload``)."""
    if gemini is None or not gemini.enabled:
        return TidyResult(SKIPPED, "Saved. Photo check is off on this server.")
    try:
        # the player is waiting on Save; an overloaded Gemini must not hold the upload
        verdict = await asyncio.wait_for(gemini.tidy_check(await asyncio.to_thread(for_ai, photo)), TIDY_TIMEOUT_S)
    except (GeminiUnavailable, asyncio.TimeoutError) as exc:
        log.warning("Tidy Check skipped: %s", exc)
        return TidyResult(SKIPPED, "Saved. Photo check is busy right now, so this photo was not checked.")

    if not verdict.is_clothing:
        return TidyResult(
            REJECTED,
            "That photo doesn't look like a clothing item. Try a photo of just the piece.",
            verdict.category,
            verdict.description,
            reasons=verdict.reasons,
        )

    note = _category_note(category, verdict.category)
    if not verdict.messy:
        return TidyResult(CLEAN, "Photo check passed." + note, verdict.category, verdict.description)

    match = await find_catalog_match(photo, category, catalog_dir, threshold)
    if match is not None:
        return TidyResult(
            SUGGESTED,
            f"Saved. Your photo was a little messy; a clean match is in the catalog: {match.name}." + note,
            verdict.category,
            verdict.description,
            catalog_url=match.url,
            catalog_name=match.name,
            score=round(float(match.score), 3),
            reasons=verdict.reasons,
        )

    reason = verdict.reasons[0] if verdict.reasons else "the photo is hard to read"
    return TidyResult(
        FLAGGED,
        f"Saved, but Photo check flagged this photo: {reason}. A plain background works best." + note,
        verdict.category,
        verdict.description,
        reasons=verdict.reasons,
    )
