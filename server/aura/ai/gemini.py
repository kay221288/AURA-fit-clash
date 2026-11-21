"""Google Gemini vision calls for Tidy Check, piece detection, fit verification and themes.

Uses the public REST API (``generateContent``) with structured JSON output, so
replies are parsed against a schema rather than scraped from free text. The key
lives only on the server, set as ``GEMINI_API_KEY``.

Free-tier note: Google may use free-tier inputs to improve its models, and the
free tier is rate limited. Every caller treats a Gemini failure as "no
verdict" rather than an error, so a quota hiccup never blocks a player.
"""

from __future__ import annotations

import asyncio
import base64
import json
import logging
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any

import httpx

log = logging.getLogger("aura.gemini")

API_ROOT = "https://generativelanguage.googleapis.com/v1beta"
CATEGORIES = ("top", "bottom", "dress", "shoes", "outerwear", "accessory")
FALLBACK_STATUSES = {404, 429, 500, 502, 503, 504}


class GeminiUnavailable(Exception):
    """Gemini is not configured, timed out, hit a quota or replied badly."""


# -- result types ------------------------------------------------------------


@dataclass(frozen=True)
class TidyVerdict:
    """Gemini's read on one wardrobe photo."""

    is_clothing: bool
    messy: bool
    category: str | None
    description: str
    reasons: tuple[str, ...] = ()


@dataclass(frozen=True)
class FitVerdict:
    """Whether a worn photo shows only the selected wardrobe pieces."""

    verdict: str  # "pass", "fail" or "unsure"
    reason: str
    matched: tuple[int, ...] = ()
    unlisted: tuple[str, ...] = ()

    @property
    def rejected(self) -> bool:
        return self.verdict == "fail"


@dataclass(frozen=True)
class ThemeIdea:
    title: str
    theme: str


@dataclass(frozen=True)
class PieceGuess:
    """One garment Gemini found in a wardrobe photo, for the player to confirm.

    ``box`` is (left, top, right, bottom) as fractions of the photo's width and height.
    """

    name: str
    category: str | None
    color: str
    box: tuple[float, float, float, float]

    def to_json(self) -> dict[str, Any]:
        return {"name": self.name, "category": self.category, "color": self.color, "box": list(self.box)}


@dataclass
class Part:
    """One prompt piece: text, or an image as JPEG bytes."""

    text: str | None = None
    image: bytes | None = None
    mime: str = "image/jpeg"

    def to_json(self) -> dict[str, Any]:
        if self.image is not None:
            return {"inline_data": {"mime_type": self.mime, "data": base64.b64encode(self.image).decode()}}
        return {"text": self.text or ""}


# -- schemas -----------------------------------------------------------------

TIDY_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "is_clothing": {"type": "BOOLEAN"},
        "messy": {"type": "BOOLEAN"},
        "category": {"type": "STRING", "enum": list(CATEGORIES) + ["unknown"]},
        "description": {"type": "STRING"},
        "reasons": {"type": "ARRAY", "items": {"type": "STRING"}},
    },
    "required": ["is_clothing", "messy", "category", "description"],
}

FIT_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "verdict": {"type": "STRING", "enum": ["pass", "fail", "unsure"]},
        "reason": {"type": "STRING"},
        "matched_pieces": {"type": "ARRAY", "items": {"type": "INTEGER"}},
        "unlisted_items": {"type": "ARRAY", "items": {"type": "STRING"}},
    },
    "required": ["verdict", "reason", "matched_pieces", "unlisted_items"],
}

PIECES_SCHEMA = {
    "type": "ARRAY",
    "items": {
        "type": "OBJECT",
        "properties": {
            "name": {"type": "STRING"},
            "category": {"type": "STRING", "enum": list(CATEGORIES)},
            "color": {"type": "STRING"},
            "box_2d": {"type": "ARRAY", "items": {"type": "INTEGER"}},
        },
        "required": ["name", "category", "color", "box_2d"],
    },
}

THEMES_SCHEMA = {
    "type": "ARRAY",
    "items": {
        "type": "OBJECT",
        "properties": {"title": {"type": "STRING"}, "theme": {"type": "STRING"}},
        "required": ["title", "theme"],
    },
}

TIDY_PROMPT = """You check photos people upload to a digital wardrobe app.
Look at the photo and answer in JSON.
- is_clothing: true if the main subject is one clothing item, shoe or fashion accessory.
- messy: true if the photo is hard to use as a clean catalog picture: crumpled or
  heaped clothes, a cluttered background, several items mixed together, very dark
  or blurry, or the item mostly cut off. A worn item on a plain background is not messy.
- category: one of top, bottom, dress, shoes, outerwear, accessory, or unknown.
- description: a short catalog-style description, such as "white cotton crew-neck t-shirt".
- reasons: short reasons when messy is true; otherwise an empty list."""

PIECES_PROMPT = """You catalog clothes for a digital wardrobe app. The photo shows either one
piece (laid flat, hung up or on a bed) or a person wearing an outfit.
List every separate clothing item, pair of shoes and fashion accessory that is clearly
visible, at most 8, largest first. Skip items that are mostly hidden or cut off, and
never list the person, furniture or hangers. List each item once: a pair of shoes
(or earrings, socks, gloves) is ONE item with one box around both.
- name: a short catalog-style name without brands, such as "Burgundy wool blazer".
- category: top, bottom, dress, shoes, outerwear or accessory.
- color: the main color in one or two words, such as "Navy" or "Cream".
- box_2d: [ymin, xmin, ymax, xmax] of the whole item, scaled 0 to 1000.
Return an empty list if there is no clothing in the photo."""

FIT_PROMPT = """You verify entries in a fashion challenge. The player says they are wearing
ONLY pieces from their own wardrobe, shown below as numbered reference photos.
The last image is the player's photo of themselves wearing the outfit.

Decide:
- matched_pieces: numbers of the reference pieces you can see being worn.
- unlisted_items: visible main garments or shoes that are NOT among the reference
  pieces (for example "blue denim jacket"). Ignore underwear, socks, small
  jewellery, hair accessories, phones and bags held in hand unless a bag is a reference piece.
- verdict:
  "pass" if every visible main garment matches a reference piece and at least one piece is worn;
  "fail" if a clearly visible main garment is not among the reference pieces, or none of the pieces are worn;
  "unsure" if the photo is too dark, cropped or blurry to tell.
- reason: one sentence the player will read. Be kind and specific."""


# -- client ------------------------------------------------------------------


@dataclass
class Gemini:
    api_key: str
    model: str = "gemini-flash-latest"
    http: httpx.AsyncClient | None = None
    timeout: float = 40.0
    retries: int = 2  # extra attempts when Gemini is overloaded (503/500) or times out
    retry_delay: float = 1.5
    # Tried in order when the main model is busy, over its free quota, or retired.
    # Each model has its own free-tier quota, so a fallback often still answers.
    fallback_models: tuple[str, ...] = ("gemini-flash-lite-latest",)
    last_model: str = field(default="", repr=False)  # the model that answered last
    backup: Any = None  # a Groq (or None), asked only when every Gemini model failed
    _owned: bool = field(default=False, repr=False)

    @property
    def enabled(self) -> bool:
        return bool(self.api_key)

    @property
    def answered_by_backup(self) -> bool:
        return self.last_model.startswith("groq:")

    async def generate(
        self, parts: Sequence[Part], schema: dict[str, Any], temperature: float = 0.0, fast_first: bool = False
    ) -> Any:
        return (await self._generate_sourced(parts, schema, temperature, fast_first))[0]

    async def _generate_sourced(
        self, parts: Sequence[Part], schema: dict[str, Any], temperature: float = 0.0, fast_first: bool = False
    ) -> tuple[Any, bool]:
        """Like ``generate`` but also says whether the backup answered.

        This instance is shared by concurrent requests, so callers that must not let the
        backup reject anything use this flag rather than re-reading ``last_model``.
        """
        try:
            return await self._generate_gemini(parts, schema, temperature, fast_first), False
        except GeminiUnavailable as exc:
            if self.backup is None or not self.backup.enabled:
                raise
            log.warning("Gemini unavailable (%s); trying the backup AI", exc)
            data = await self.backup.generate(parts, schema, temperature)
            self.last_model = f"groq:{self.backup.model}"
            return data, True

    async def _generate_gemini(
        self, parts: Sequence[Part], schema: dict[str, Any], temperature: float, fast_first: bool
    ) -> Any:
        """Call ``generateContent`` and return the parsed JSON reply.

        ``fast_first`` tries the lighter fallback models before the main one: for simple
        reads a player waits on (finding pieces, Tidy Check), where the main model can
        stall for a minute when overloaded while the light one answers in seconds.
        """
        if not self.enabled:
            raise GeminiUnavailable("Gemini is not configured.")
        body = {
            "contents": [{"role": "user", "parts": [part.to_json() for part in parts]}],
            "generationConfig": {
                "temperature": temperature,
                "responseMimeType": "application/json",
                "responseSchema": schema,
            },
        }
        client = self.http or httpx.AsyncClient()
        order = (*self.fallback_models, self.model) if fast_first else (self.model, *self.fallback_models)
        models = list(dict.fromkeys(order))
        try:
            for index, model in enumerate(models):
                try:
                    response = await self._post_with_retry(client, body, model)
                except GeminiUnavailable:
                    if index == len(models) - 1:
                        raise
                    continue
                # 404: model retired; 429: this model's quota is used up; 5xx: overloaded.
                if response.status_code in FALLBACK_STATUSES and index < len(models) - 1:
                    log.warning("Gemini %s returned %s, trying %s", model, response.status_code, models[index + 1])
                    continue
                break
        finally:
            if self.http is None:
                await client.aclose()
        if response.status_code == 429:
            raise GeminiUnavailable("Gemini free-tier limit reached.")
        if response.status_code >= 400:
            raise GeminiUnavailable(f"Gemini returned {response.status_code}: {response.text[:200]}")
        self.last_model = model
        return parse_reply(response.json())

    async def _post_with_retry(
        self, client: httpx.AsyncClient, body: dict[str, Any], model: str | None = None
    ) -> httpx.Response:
        """POST to Gemini, retrying overloads and timeouts with a growing pause.

        Free-tier Gemini often answers 503 "high demand" for a few seconds, so a
        couple of quick retries turn most of those into a normal answer. Quota
        errors (429) are not retried: waiting a second does not refill a quota.
        """
        url = f"{API_ROOT}/models/{model or self.model}:generateContent"
        headers = {"x-goog-api-key": self.api_key, "Content-Type": "application/json"}
        for attempt in range(self.retries + 1):
            last = attempt == self.retries
            try:
                response = await client.post(url, headers=headers, json=body, timeout=self.timeout)
            except httpx.HTTPError as exc:
                if last:
                    raise GeminiUnavailable(f"Gemini request failed: {type(exc).__name__}") from exc
            else:
                if response.status_code not in (500, 502, 503, 504) or last:
                    return response
            await asyncio.sleep(self.retry_delay * (attempt + 1))
        raise GeminiUnavailable("Gemini did not answer.")  # unreachable; keeps type checkers happy

    async def tidy_check(self, photo: bytes) -> TidyVerdict:
        data, by_backup = await self._generate_sourced(
            [Part(text=TIDY_PROMPT), Part(image=photo)], TIDY_SCHEMA, fast_first=True
        )
        verdict = tidy_from_json(data)
        if by_backup and not verdict.is_clothing:
            raise GeminiUnavailable("Backup AI can't reject uploads.")
        return verdict

    async def detect_pieces(self, photo: bytes) -> list[PieceGuess]:
        data = await self.generate([Part(text=PIECES_PROMPT), Part(image=photo)], PIECES_SCHEMA, fast_first=True)
        return pieces_from_json(data)

    async def verify_fit(self, pieces: Sequence[tuple[str, bytes]], worn_photo: bytes) -> FitVerdict:
        """``pieces`` is ``[(label, jpeg bytes), ...]`` in reference order."""
        parts: list[Part] = [Part(text=FIT_PROMPT)]
        for index, (label, image) in enumerate(pieces, start=1):
            parts.append(Part(text=f"Reference piece {index}: {label}"))
            parts.append(Part(image=image))
        parts.append(Part(text="Player's photo wearing the outfit:"))
        parts.append(Part(image=worn_photo))
        # Lite first: the main model often stalls past the 30 s entry budget, and lite was
        # already answering almost every production check after the main model failed.
        data, by_backup = await self._generate_sourced(parts, FIT_SCHEMA, fast_first=True)
        verdict = fit_from_json(data, len(pieces))
        if by_backup and verdict.verdict == "fail":
            return FitVerdict(
                "unsure",
                "We couldn't fully confirm every piece, so this entry is marked for a closer look.",
                verdict.matched,
                verdict.unlisted,
            )
        return verdict

    async def theme_ideas(self, count: int, avoid: Sequence[str]) -> list[ThemeIdea]:
        prompt = (
            f"Suggest {count} fresh themes for week-long outfit challenges in a fashion app "
            "where players style looks from clothes they already own. Each needs a short "
            "catchy title (max 40 characters) and a one- or two-word lowercase theme tag "
            "such as 'streetwear', 'monochrome' or 'date night'. Keep them wearable and "
            "inclusive, with no brands. Avoid these recent themes: "
            + (", ".join(avoid) if avoid else "none")
            + "."
        )
        data = await self.generate([Part(text=prompt)], THEMES_SCHEMA, temperature=0.9)
        return themes_from_json(data, count)


# -- parsing (pure, so it is unit tested) ------------------------------------


def parse_reply(payload: dict[str, Any]) -> Any:
    """Pull the JSON text out of a ``generateContent`` response."""
    candidates = payload.get("candidates") or []
    if not candidates:
        reason = (payload.get("promptFeedback") or {}).get("blockReason", "no candidates")
        raise GeminiUnavailable(f"Gemini gave no answer ({reason}).")
    parts = (candidates[0].get("content") or {}).get("parts") or []
    return parse_json_text("".join(part.get("text", "") for part in parts), "Gemini")


def parse_json_text(text: str, who: str = "Gemini") -> Any:
    """Parse a model's JSON text, tolerating a Markdown code fence."""
    text = text.strip()
    if text.startswith("```"):
        text = text.strip("`")
        text = text[text.find("\n") + 1 :] if "\n" in text else text
    try:
        return json.loads(text)
    except json.JSONDecodeError as exc:
        raise GeminiUnavailable(f"{who} replied with something that is not JSON.") from exc


def _text(value: Any, limit: int = 300) -> str:
    return str(value or "").strip()[:limit]


def tidy_from_json(data: Any) -> TidyVerdict:
    if not isinstance(data, dict):
        raise GeminiUnavailable("Unexpected Tidy Check reply.")
    category = _text(data.get("category"), 20).lower()
    return TidyVerdict(
        is_clothing=bool(data.get("is_clothing")),
        messy=bool(data.get("messy")),
        category=category if category in CATEGORIES else None,
        description=_text(data.get("description"), 120),
        reasons=tuple(_text(reason, 120) for reason in (data.get("reasons") or [])[:4] if _text(reason)),
    )


def fit_from_json(data: Any, piece_count: int) -> FitVerdict:
    if not isinstance(data, dict):
        raise GeminiUnavailable("Unexpected verification reply.")
    verdict = _text(data.get("verdict"), 10).lower()
    if verdict not in {"pass", "fail", "unsure"}:
        verdict = "unsure"
    matched = []
    for value in data.get("matched_pieces") or []:
        try:
            number = int(value)
        except (TypeError, ValueError):
            continue
        if 1 <= number <= piece_count and number not in matched:
            matched.append(number)
    unlisted = tuple(_text(item, 80) for item in (data.get("unlisted_items") or [])[:6] if _text(item))
    # A "pass" that matched nothing is not a pass.
    if verdict == "pass" and not matched:
        verdict = "unsure"
    return FitVerdict(verdict, _text(data.get("reason")) or "No reason given.", tuple(matched), unlisted)


MAX_PIECES = 8
MIN_BOX = 0.04  # boxes thinner than 4% of the photo are noise, not a garment


def pieces_from_json(data: Any) -> list[PieceGuess]:
    """Keep well-formed guesses, with boxes clamped into the photo and sane sizes."""
    pieces: list[PieceGuess] = []
    for row in data if isinstance(data, list) else []:
        if not isinstance(row, dict):
            continue
        raw = row.get("box_2d")
        if not isinstance(raw, list) or len(raw) != 4 or not all(isinstance(v, (int, float)) for v in raw):
            continue
        top, left, bottom, right = (min(1.0, max(0.0, float(v) / 1000)) for v in raw)
        left, right = sorted((left, right))
        top, bottom = sorted((top, bottom))
        if right - left < MIN_BOX or bottom - top < MIN_BOX:
            continue
        category = _text(row.get("category"), 20).lower()
        pieces.append(PieceGuess(
            name=_text(row.get("name"), 80),
            category=category if category in CATEGORIES else None,
            color=_text(row.get("color"), 50),
            box=(round(left, 4), round(top, 4), round(right, 4), round(bottom, 4)),
        ))
        if len(pieces) == MAX_PIECES:
            break
    return pieces


def themes_from_json(data: Any, count: int) -> list[ThemeIdea]:
    ideas: list[ThemeIdea] = []
    seen: set[str] = set()
    for row in data if isinstance(data, list) else []:
        if not isinstance(row, dict):
            continue
        title = _text(row.get("title"), 40)
        theme = _text(row.get("theme"), 24).lower()
        if not title or not theme or theme in seen:
            continue
        seen.add(theme)
        ideas.append(ThemeIdea(title, theme))
        if len(ideas) == count:
            break
    return ideas
