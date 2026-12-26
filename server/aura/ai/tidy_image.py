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
import io
import logging
from typing import TYPE_CHECKING, Any

import httpx
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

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
TIDY_AI_MAX_SIDE = 1536
TIDY_TEMPERATURE = 0.15

# v3 (strict 1:1 preservation): anchor on the uploaded photo first, use low temperature, and
# forbid any redesign/recoloring/simplification so only wrinkles, temporary dirt, and background change.
PROMPT = (
    "Retouch and straighten the exact physical garment shown in the reference photo into a clean front-view "
    "product cutout of that exact same single item. Do NOT redesign, restyle, modernize, simplify, or reinterpret it. "
    "Preserve every permanent design feature 1:1 with maximum accuracy: exact silhouette, cut, fit, proportions, "
    "length, neckline, collar, hood, lapels, sleeve length, cuffs, hem, pockets, pleats, darts, seams, topstitching, "
    "colour hue and shade, fabric weave or knit, denim wash, fading, intentional distressing, prints, graphics, "
    "logos, text, embroidery, stripes, plaid scale and alignment, tags, buttons, zips, buckles, and drawstrings "
    "in their exact count, shape, colour, and position. "
    "Do not add, remove or move any design detail. "
    "Show fastenings exactly as they exist on the garment; never invent visible buttons, zips or pockets. "
    "Change ONLY physical presentation and temporary mess only: unfold, straighten symmetrically, steam out "
    "creases and wrinkles, and clean away dirt, mud, stains, lint, and fluff. "
    "Remove the person, hands, hanger, bed, furniture, floor, room and any other clothing. "
    "Show the garment front view, neatly laid flat or on an invisible mannequin, centred, filling about 85% of a "
    "portrait 3:4 frame, on a plain seamless pure white background (#FFFFFF) with neutral true-to-life studio light "
    "and no drop shadow. No added text, no watermark, no props."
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
            {"inline_data": {"mime_type": "image/jpeg", "data": base64.b64encode(photo).decode()}},
            {"text": PROMPT},
        ]}],
        "generationConfig": {
            "responseModalities": ["IMAGE"],
            "temperature": TIDY_TEMPERATURE,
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


def strip_studio_background(image_bytes: bytes) -> bytes:
    """Turn Gemini's seamless white studio backdrop into true alpha transparency (PNG bytes).

    Flood-fills strictly from the 4 outer edges so interior white logos, stripes, or buttons
    stay solid. Returns the original bytes untouched if the image is already transparent,
    doesn't have a bright uniform studio border, or would erase >94% of the garment.
    """
    try:
        rgba = Image.open(io.BytesIO(image_bytes)).convert("RGBA")
    except Exception:
        return image_bytes

    arr = np.array(rgba)
    h, w = arr.shape[:2]
    if h < 16 or w < 16:
        return image_bytes
    if float((arr[:, :, 3] < 16).mean()) > 0.10:
        return image_bytes

    rim = min(4, h // 4, w // 4)
    border_rgb = np.concatenate(
        [
            arr[:rim, :, :3].reshape(-1, 3),
            arr[-rim:, :, :3].reshape(-1, 3),
            arr[:, :rim, :3].reshape(-1, 3),
            arr[:, -rim:, :3].reshape(-1, 3),
        ],
        axis=0,
    ).astype(np.float32)
    bg_rgb = np.median(border_rgb, axis=0)
    if float(bg_rgb.mean()) < 210.0 or float(border_rgb.std()) > 28.0:
        return image_bytes

    rgb = arr[:, :, :3].astype(np.float32)
    dist = np.linalg.norm(rgb - bg_rgb, axis=2)

    # White (255,255,255) = candidate background, black = garment. Flood-fill from border seeds marks exterior (128,0,0).
    mask_img = Image.fromarray(np.where(dist <= 28.0, 255, 0).astype(np.uint8), mode="L").convert("RGB")
    px = mask_img.load()
    for x in range(w):
        if px[x, 0] == (255, 255, 255):
            ImageDraw.floodfill(mask_img, (x, 0), (128, 0, 0))
        if px[x, h - 1] == (255, 255, 255):
            ImageDraw.floodfill(mask_img, (x, h - 1), (128, 0, 0))
    for y in range(h):
        if px[0, y] == (255, 255, 255):
            ImageDraw.floodfill(mask_img, (0, y), (128, 0, 0))
        if px[w - 1, y] == (255, 255, 255):
            ImageDraw.floodfill(mask_img, (w - 1, y), (128, 0, 0))

    exterior = np.array(mask_img)[:, :, 0] == 128
    fg_ratio = float((~exterior).mean())
    if fg_ratio < 0.06 or fg_ratio > 0.99:
        return image_bytes

    # Soft anti-aliased transition only on the 2px rim adjacent to the exterior background.
    dilated_ext = np.array(Image.fromarray((exterior * 255).astype(np.uint8), mode="L").filter(ImageFilter.MaxFilter(5))) > 0
    fringe = dilated_ext & (~exterior)

    alpha = np.where(exterior, 0.0, 255.0).astype(np.float32)
    if fringe.any():
        ramp = np.clip((dist[fringe] - 12.0) / 30.0, 0.0, 1.0) * 255.0
        alpha[fringe] = ramp

    alpha_img = Image.fromarray(alpha.astype(np.uint8), mode="L").filter(ImageFilter.GaussianBlur(radius=0.6))
    arr[:, :, 3] = np.where(exterior, 0, np.array(alpha_img))

    result = _tight_frame_rgba(Image.fromarray(arr, mode="RGBA"))
    out = io.BytesIO()
    result.save(out, format="PNG")
    return out.getvalue()


def _tight_frame_rgba(image: Image.Image, target_fill: float = 0.90, max_scale: float = 2.2) -> Image.Image:
    """Scale and center a transparent garment cutout so it fills ``target_fill`` of its canvas."""
    alpha = np.array(image.getchannel("A"))
    ys, xs = np.where(alpha >= 24)
    if ys.size == 0 or xs.size == 0:
        return image
    left, right = int(xs.min()), int(xs.max()) + 1
    top, bottom = int(ys.min()), int(ys.max()) + 1
    bw, bh = right - left, bottom - top
    w, h = image.size
    if bw <= 0 or bh <= 0:
        return image
    current_fill = max(bw / w, bh / h)
    if current_fill >= target_fill - 0.04:
        return image
    scale = min(max_scale, (w * target_fill) / bw, (h * target_fill) / bh)
    if scale <= 1.04:
        return image
    cropped = image.crop((left, top, right, bottom))
    nw = max(1, min(w, round(bw * scale)))
    nh = max(1, min(h, round(bh * scale)))
    resized = cropped.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    canvas.paste(resized, ((w - nw) // 2, (h - nh) // 2), resized)
    return canvas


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
