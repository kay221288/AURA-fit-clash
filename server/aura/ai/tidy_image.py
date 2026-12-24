"""AI tidy product photos powered by the server's Gemini credit (1 Clean Fit coin = 1 garment).

Uses ``GEMINI_TIDY_API_KEY`` (falling back to ``GEMINI_API_KEY``) against Google's
Generative Language REST API (``generateContent`` with ``responseModalities: ["IMAGE"]``
and ``imageConfig.aspectRatio: "3:4"``). Defaults to ``gemini-2.5-flash-image`` (GA,
~$0.039/image) with automatic fallback to ``gemini-3.1-flash-image-preview`` on
``404``/``429``/``5xx``. Every failure raises ``TidyImageError`` so the route refunds
the spent coin and the browser keeps the original cut-out.
"""

from __future__ import annotations

import base64
import binascii
import logging
from typing import TYPE_CHECKING, Any

import httpx

from .gemini import API_ROOT, FALLBACK_STATUSES

if TYPE_CHECKING:
    from ..config import Settings

log = logging.getLogger("aura.tidy_image")

PROVIDERS = ("gemini", "openai")
GEMINI_MODEL = "gemini-2.5-flash-image"
GEMINI_FALLBACK_MODELS = ("gemini-2.5-flash-image", "gemini-3.1-flash-image-preview")
OPENAI_MODEL = "gpt-image-2.5-flare"
OPENAI_URL = "https://api.openai.com/v1/images/edits"
TIMEOUT_S = 60.0
MAX_KEY_LENGTH = 300

# v2 (owner-tested on Higgsfield, 2026-12-03): v1-style prompts kept mud on boots and invented an
# exposed button fly on jeans, so the permanent design is pinned, only temporary mess is cleaned,
# and the framing matches the 3:4 wardrobe cards.
PROMPT = (
    "Turn the garment in this photo into a clean e-commerce product photo of the same single item. "
    "Keep its permanent design exactly: colour and shade, fabric, pattern, print, logos, distressing, "
    "buttons, zips, stitching, pockets, hems and cut. Do not add, remove or move any design detail. "
    "Show fastenings exactly as they exist on the garment; never invent visible buttons, zips or pockets. "
    "Clean away temporary mess only: dirt, mud, stains, lint, fluff and creases. "
    "Remove the person, hands, hanger, furniture, floor, room and any other clothing. "
    "Front view, laid flat or on an invisible mannequin, centred, filling about 85% of a portrait 3:4 frame, "
    "on a plain seamless white background with soft even studio light and a faint shadow. "
    "True-to-life colour. No text, no watermark, no props."
)


class TidyImageError(Exception):
    """The provider refused or failed. ``status`` is what our API answers."""

    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


def _refused(status: int, provider: str, *, server_key: bool = False) -> TidyImageError:
    if server_key:
        if status == 429:
            return TidyImageError(503, "Clean Fit AI is busy right now. Your coin was refunded.")
        return TidyImageError(503, "Clean Fit AI couldn't make the tidy photo right now. Your coin was refunded.")
    name = "Gemini" if provider == "gemini" else "OpenAI"
    if status in (401, 403):
        return TidyImageError(400, f"{name} didn't accept this API key. Check it in your profile.")
    if status == 429:
        return TidyImageError(429, f"Your {name} key is out of quota. Image models need billing turned on.")
    return TidyImageError(503, f"{name} couldn't make the tidy photo right now.")


def gemini_image(data: Any, *, server_key: bool = False) -> bytes:
    for candidate in (data or {}).get("candidates") or []:
        for part in (candidate.get("content") or {}).get("parts") or []:
            inline = part.get("inline_data") or part.get("inlineData")
            if inline and inline.get("data"):
                try:
                    return base64.b64decode(inline["data"])
                except (binascii.Error, ValueError) as exc:
                    raise TidyImageError(503, "Gemini returned a corrupted image.") from exc
    msg = (
        "Clean Fit AI didn't return an image for this piece. Your coin was refunded."
        if server_key
        else "Gemini didn't return an image for this piece."
    )
    raise TidyImageError(503, msg)


def openai_image(data: Any) -> bytes:
    try:
        return base64.b64decode(data["data"][0]["b64_json"])
    except (KeyError, IndexError, TypeError, binascii.Error) as exc:
        raise TidyImageError(503, "OpenAI didn't return an image for this piece.") from exc


def _gemini_models(primary: str | None) -> tuple[str, ...]:
    ordered: list[str] = []
    for name in (primary or GEMINI_MODEL, *GEMINI_FALLBACK_MODELS):
        cleaned = (name or "").strip()
        if cleaned and cleaned not in ordered:
            ordered.append(cleaned)
    return tuple(ordered)


async def _call_gemini(
    http: httpx.AsyncClient,
    key: str,
    photo: bytes,
    *,
    model: str | None = None,
    server_key: bool = False,
) -> bytes:
    payload = {
        "contents": [{"parts": [
            {"text": PROMPT},
            {"inline_data": {"mime_type": "image/jpeg", "data": base64.b64encode(photo).decode()}},
        ]}],
        "generationConfig": {
            "responseModalities": ["IMAGE"],
            "imageConfig": {"aspectRatio": "3:4"},
        },
    }
    models = _gemini_models(model)
    last_status = 503
    for index, candidate_model in enumerate(models):
        try:
            response = await http.post(
                f"{API_ROOT}/models/{candidate_model}:generateContent",
                headers={"x-goog-api-key": key},
                json=payload,
                timeout=TIMEOUT_S,
            )
        except httpx.TimeoutException as exc:
            log.warning("tidy image model=%s timed out", candidate_model)
            msg = "Clean Fit AI took too long. Your coin was refunded." if server_key else "The AI took too long. Your cut-out is kept instead."
            raise TidyImageError(504, msg) from exc
        except httpx.HTTPError as exc:
            log.warning("tidy image model=%s transport error: %s", candidate_model, type(exc).__name__)
            msg = "Couldn't reach Clean Fit AI right now. Your coin was refunded." if server_key else "Couldn't reach the AI service right now."
            raise TidyImageError(503, msg) from exc

        if response.status_code == 200:
            try:
                body = response.json()
            except ValueError as exc:
                raise TidyImageError(503, "The AI service sent an unreadable reply.") from exc
            return gemini_image(body, server_key=server_key)

        last_status = response.status_code
        log.warning("tidy image model=%s failed status=%s", candidate_model, last_status)
        if last_status in FALLBACK_STATUSES and index + 1 < len(models):
            continue
        raise _refused(last_status, "gemini", server_key=server_key)

    raise _refused(last_status, "gemini", server_key=server_key)


async def generate(
    http: httpx.AsyncClient,
    provider: str,
    key: str,
    photo: bytes,
    *,
    model: str | None = None,
    server_key: bool = False,
) -> bytes:
    """A tidy product photo of ``photo`` (a JPEG), as image bytes straight from the provider."""
    if provider not in PROVIDERS:
        raise TidyImageError(400, "Choose Gemini or OpenAI for AI tidy photos.")
    key = key.strip()
    if not key or len(key) > MAX_KEY_LENGTH:
        if server_key:
            raise TidyImageError(503, "Clean Fit AI is not connected yet. Your coin was refunded.")
        raise TidyImageError(400, "Add your API key in your profile first.")
    if provider == "gemini":
        return await _call_gemini(http, key, photo, model=model, server_key=server_key)
    try:
        response = await http.post(
            OPENAI_URL,
            headers={"Authorization": f"Bearer {key}"},
            data={"model": OPENAI_MODEL, "prompt": PROMPT},
            files={"image": ("piece.jpg", photo, "image/jpeg")},
            timeout=TIMEOUT_S,
        )
    except httpx.TimeoutException as exc:
        raise TidyImageError(504, "The AI took too long. Your cut-out is kept instead.") from exc
    except httpx.HTTPError as exc:
        raise TidyImageError(503, "Couldn't reach the AI service right now.") from exc
    if response.status_code != 200:
        raise _refused(response.status_code, provider, server_key=server_key)
    try:
        body = response.json()
    except ValueError as exc:
        raise TidyImageError(503, "The AI service sent an unreadable reply.") from exc
    return openai_image(body)


async def generate_with_server_key(http: httpx.AsyncClient, settings: Settings, photo: bytes) -> bytes:
    """Server-owned Clean Fit photo generation using ``GEMINI_TIDY_API_KEY`` / ``GEMINI_API_KEY``."""
    return await generate(
        http,
        "gemini",
        settings.tidy_gemini_key,
        photo,
        model=settings.gemini_tidy_model,
        server_key=True,
    )
