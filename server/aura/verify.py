"""Fit verification for challenge entries.

A player enters a challenge with pieces from their wardrobe plus a photo of
themselves wearing them. Gemini compares the worn photo with each selected
piece's wardrobe photo and the entry is rejected if the player is clearly
wearing main garments that are not among the selected pieces.

Only a clear "fail" rejects an entry. "unsure" (dark or cropped photo) and
"skipped" (Gemini off or busy) let the entry in, and the result is stored with
the entry so it can be reviewed later.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

from .ai.gemini import Gemini, GeminiUnavailable
from .images import ImageError, for_ai
from .supabase import Supabase, SupabaseError, is_storage_path

log = logging.getLogger("aura.verify")
VERIFY_TIMEOUT_S = 30.0

MAX_REFERENCE_PIECES = 10


@dataclass(frozen=True)
class Verification:
    status: str  # "pass", "fail", "unsure" or "skipped"
    reason: str
    matched: tuple[str, ...] = ()
    unlisted: tuple[str, ...] = ()
    model: str = ""
    # Each compared piece, in reference order: {"label", "seen"}. Built from indices, since labels can repeat.
    pieces: tuple[dict[str, Any], ...] = ()
    checked_at: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

    @property
    def rejected(self) -> bool:
        return self.status == "fail"

    def to_json(self) -> dict[str, Any]:
        return {
            "status": self.status,
            "reason": self.reason,
            "matched": list(self.matched),
            "unlisted": list(self.unlisted),
            "model": self.model,
            "pieces": [dict(piece) for piece in self.pieces],
            "checked_at": self.checked_at,
        }


def piece_label(item: Mapping[str, Any]) -> str:
    bits = [item.get("color") or "", item.get("name") or "piece", f"({item.get('category') or 'item'})"]
    return " ".join(bit for bit in bits if bit).strip()


def rejection_message(result: Verification) -> str:
    if result.unlisted:
        listed = ", ".join(result.unlisted[:3])
        return f"Entry not accepted: your photo shows {listed}, which isn't in the look you picked. {result.reason}"
    return f"Entry not accepted. {result.reason}"


async def load_reference_images(
    db: Supabase, token: str, items: Sequence[Mapping[str, Any]], catalog_reader
) -> list[tuple[str, bytes]]:
    """Fetch each selected piece's photo as a small JPEG, in parallel.

    Pieces without a photo are skipped. ``catalog_reader(url) -> bytes | None``
    reads swapped-in catalog images from disk.
    """

    async def one(item: Mapping[str, Any]) -> tuple[str, bytes] | None:
        path = item.get("photo_url") or item.get("image_url")  # the real photo, not an AI tidy version
        if not path:
            return None
        try:
            if is_storage_path(path):
                raw = await db.download(path, token)
            else:
                raw = await asyncio.to_thread(catalog_reader, path)
                if raw is None:
                    return None
            return piece_label(item), await asyncio.to_thread(for_ai, raw)
        except (SupabaseError, ImageError, OSError) as exc:
            log.warning("Could not load reference photo %s: %s", path, exc)
            return None

    results = await asyncio.gather(*(one(item) for item in items[:MAX_REFERENCE_PIECES]))
    return [result for result in results if result is not None]


async def verify_entry(
    gemini: Gemini | None,
    references: Sequence[tuple[str, bytes]],
    worn_photo: bytes,
    ai_photo: bytes | None = None,
) -> Verification:
    if gemini is None or not gemini.enabled:
        return Verification("skipped", "Fit verification is off on this server.")
    if not references:
        return Verification("skipped", "The selected pieces have no photos to compare against.", model=getattr(gemini, "last_model", "") or gemini.model)
    try:
        # the Fit Authenticator scan is on screen; an overloaded Gemini must not hold the entry
        worn_for_ai = ai_photo if ai_photo is not None else await asyncio.to_thread(for_ai, worn_photo)
        verdict = await asyncio.wait_for(gemini.verify_fit(references, worn_for_ai), VERIFY_TIMEOUT_S)
    except (GeminiUnavailable, asyncio.TimeoutError) as exc:
        log.warning("Fit verification skipped: %s", exc)
        return Verification("skipped", "Fit verification is busy right now.", model=getattr(gemini, "last_model", "") or gemini.model)
    labels = [label for label, _ in references]
    matched = tuple(labels[number - 1] for number in verdict.matched if 0 < number <= len(labels))
    seen = set(verdict.matched)
    pieces = tuple({"label": label, "seen": index in seen} for index, label in enumerate(labels, start=1))
    return Verification(verdict.verdict, verdict.reason, matched, verdict.unlisted, getattr(gemini, "last_model", "") or gemini.model, pieces)
