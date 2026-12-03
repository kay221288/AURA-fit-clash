"""AI tidy product photos, made with the player's own Gemini or OpenAI key.

The key comes in a request header, is used for one call and is never stored or
logged. Free Gemini keys get no image generation (Google's free limit for image
models is 0) and OpenAI's image models are paid, so this needs a key with billing
on. Every failure raises ``TidyImageError`` with a message for the player; the
browser then keeps the plain cut-out, so a saved piece never depends on it.
"""

from __future__ import annotations

import base64
import binascii
from typing import Any

import httpx

from .gemini import API_ROOT

PROVIDERS = ("gemini", "openai")
# shortcut: model ids are fixed here; move them to settings when a provider renames them again.
GEMINI_MODEL = "gemini-3.1-flash-image"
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


def _refused(status: int, provider: str) -> TidyImageError:
    name = "Gemini" if provider == "gemini" else "OpenAI"
    if status in (401, 403):
        return TidyImageError(400, f"{name} didn't accept this API key. Check it in your profile.")
    if status == 429:
        return TidyImageError(429, f"Your {name} key is out of quota. Image models need billing turned on.")
    return TidyImageError(503, f"{name} couldn't make the tidy photo right now.")


def gemini_image(data: Any) -> bytes:
    for candidate in (data or {}).get("candidates") or []:
        for part in (candidate.get("content") or {}).get("parts") or []:
            inline = part.get("inline_data") or part.get("inlineData")
            if inline and inline.get("data"):
                return base64.b64decode(inline["data"])
    raise TidyImageError(503, "Gemini didn't return an image for this piece.")


def openai_image(data: Any) -> bytes:
    try:
        return base64.b64decode(data["data"][0]["b64_json"])
    except (KeyError, IndexError, TypeError, binascii.Error) as exc:
        raise TidyImageError(503, "OpenAI didn't return an image for this piece.") from exc


async def generate(http: httpx.AsyncClient, provider: str, key: str, photo: bytes) -> bytes:
    """A tidy product photo of ``photo`` (a JPEG), as image bytes straight from the provider."""
    if provider not in PROVIDERS:
        raise TidyImageError(400, "Choose Gemini or OpenAI for AI tidy photos.")
    key = key.strip()
    if not key or len(key) > MAX_KEY_LENGTH:
        raise TidyImageError(400, "Add your API key in your profile first.")
    try:
        if provider == "gemini":
            response = await http.post(
                f"{API_ROOT}/models/{GEMINI_MODEL}:generateContent",
                headers={"x-goog-api-key": key},
                json={
                    "contents": [{"parts": [
                        {"text": PROMPT},
                        {"inline_data": {"mime_type": "image/jpeg", "data": base64.b64encode(photo).decode()}},
                    ]}],
                    "generationConfig": {"responseModalities": ["IMAGE"]},
                },
                timeout=TIMEOUT_S,
            )
        else:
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
        raise _refused(response.status_code, provider)
    try:
        body = response.json()
    except ValueError as exc:
        raise TidyImageError(503, "The AI service sent an unreadable reply.") from exc
    return gemini_image(body) if provider == "gemini" else openai_image(body)
