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
from PIL import Image

from ..images import (
    ALLOWED_FORMATS,
    FORMAT_MAX_PIXELS,
    STORE_MAX_SIDE,
    ImageError,
    PreparedImage,
    _fit,
    _fit_upright,
    _flatten,
)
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

SHOES_PROMPT = (
    "Retouch the exact physical pair of shoes (or single shoe if only one is shown) from the reference photo into a "
    "clean studio e-commerce product cutout of that exact same footwear. Do NOT redesign, restyle, modernize, simplify, "
    "or reinterpret it. Preserve every permanent design feature 1:1 with maximum accuracy: exact silhouette, toe shape, "
    "heel height and shape, outsole and midsole profile, tread, welt, upper panelling, stitching, colour hue and shade, "
    "material texture (leather, suede, patent, canvas, mesh, rubber, knit), laces, eyelets, tongues, straps, buckles, "
    "zips, tabs, logos, text, and markings in their exact count, shape, colour, and position. "
    "Do not add, remove or move any design detail. Never invent visible buttons, buckles, straps, zips or logos. "
    "Change ONLY physical presentation and temporary mess only: straighten laces and tongues neatly, remove minor "
    "wearing creases, and clean away dirt, mud, scuffs, stains, dust, and lint. "
    "Remove the person, feet, ankles, legs, socks, hands, floor, shoeboxes, furniture, and any other items. "
    "Present the footwear upright in a clean studio 3/4 side-profile product angle that clearly shows toe, side, heel, "
    "and sole, centred, filling about 82% of a portrait 3:4 frame, on a plain seamless pure white background (#FFFFFF) "
    "with neutral true-to-life studio light and no drop shadow. No added text, no watermark, no props."
)

ACCESSORY_PROMPT = (
    "Retouch the exact physical fashion accessory shown in the reference photo (such as a bag, sunglasses, hat, belt, "
    "scarf, watch, necklace, earrings, bracelet, or tie) into a clean studio e-commerce product cutout of that exact "
    "same single item. Do NOT redesign, restyle, modernize, simplify, or reinterpret it. Preserve every permanent "
    "design feature 1:1 with maximum accuracy: exact shape, structure, proportions, straps, handles, chains, clasps, "
    "buckles, hinges, frames, lenses, watch dial and hands, stones, beads, seams, stitching, colour hue and shade, "
    "material finish (leather, metal, acetate, fabric, knit, straw), prints, engravings, logos, and tags in their "
    "exact count, shape, colour, and position. "
    "Do not add, remove or move any design detail. Never invent visible buttons, zips, pockets, clasps or logos. "
    "Change ONLY physical presentation and temporary mess only: straighten and arrange cleanly in its natural studio "
    "product orientation (upright for bags and hats, front-facing for sunglasses, watches and jewelry, neatly coiled "
    "or laid flat for belts and scarves), smooth creases, and clean away dust, fingerprints, dirt, mud, stains, and "
    "harsh glare. Remove the person, hands, head, neck, wrist, clothing, furniture, floor, and background clutter. "
    "Centred, filling about 82% of a portrait 3:4 frame, on a plain seamless pure white background (#FFFFFF) with "
    "neutral true-to-life studio light and no drop shadow. No added text, no watermark, no props."
)

CATEGORY_PROMPTS: dict[str, str] = {
    "shoes": SHOES_PROMPT,
    "accessory": ACCESSORY_PROMPT,
}


def prompt_for(category: str | None = None) -> str:
    """Return the studio-retouch prompt tailored to the wardrobe item's category."""
    key = (category or "").strip().lower()
    return CATEGORY_PROMPTS.get(key, PROMPT)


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
    category: str | None = None,
    server_key: bool = False,
) -> bytes:
    payload = {
        "contents": [{"parts": [
            {"inline_data": {"mime_type": "image/jpeg", "data": base64.b64encode(photo).decode()}},
            {"text": prompt_for(category)},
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
    category: str | None = None,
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
        return await _call_gemini(http, key, photo, model=model, category=category, server_key=server_key)
    try:
        response = await http.post(
            OPENAI_URL,
            headers={"Authorization": f"Bearer {key}"},
            data={"model": OPENAI_MODEL, "prompt": prompt_for(category)},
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


_KERNEL_5X5 = np.ones((5, 5), np.uint8)
_DIST2_THRESHOLD = 28.0 * 28.0
_U8_F32 = np.arange(256, dtype=np.float32)


def _tight_frame_bounds(
    alpha: np.ndarray,
    target_fill: float = 0.90,
    max_scale: float = 2.8,
) -> tuple[int, int, int, int, int, int] | None:
    h, w = alpha.shape[:2]
    mask = alpha >= 24
    ys = np.flatnonzero(mask.any(axis=1))
    if ys.size == 0:
        return None
    xs = np.flatnonzero(mask.any(axis=0))
    left, right = int(xs[0]), int(xs[-1]) + 1
    top, bottom = int(ys[0]), int(ys[-1]) + 1
    bw, bh = right - left, bottom - top
    if bw <= 0 or bh <= 0:
        return None
    current_fill = max(bw / w, bh / h)
    if current_fill >= target_fill - 0.04:
        return None
    scale = min(max_scale, (w * target_fill) / bw, (h * target_fill) / bh)
    if scale <= 1.04:
        return None
    nw = max(1, min(w, round(bw * scale)))
    nh = max(1, min(h, round(bh * scale)))
    return left, top, right, bottom, nw, nh


def _strip_studio_arr(arr: np.ndarray) -> np.ndarray | Image.Image | None:
    h, w = arr.shape[:2]
    if h < 16 or w < 16:
        return None
    total_px = h * w
    if np.count_nonzero(arr[:, :, 3] < 16) / total_px > 0.10:
        return None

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
        return None

    lut0 = (_U8_F32 - bg_rgb[0]) ** 2
    lut1 = (_U8_F32 - bg_rgb[1]) ** 2
    lut2 = (_U8_F32 - bg_rgb[2]) ** 2
    dist2 = lut0[arr[:, :, 0]] + lut1[arr[:, :, 1]] + lut2[arr[:, :, 2]]
    cand = (dist2 <= _DIST2_THRESHOLD).astype(np.uint8)

    import cv2

    num_labels, labels = cv2.connectedComponents(cand, connectivity=4)
    ext_lut = np.zeros(num_labels, dtype=bool)
    ext_lut[labels[0, :]] = True
    ext_lut[labels[-1, :]] = True
    ext_lut[labels[:, 0]] = True
    ext_lut[labels[:, -1]] = True
    ext_lut[0] = False
    exterior = ext_lut[labels]

    fg_ratio = 1.0 - (np.count_nonzero(exterior) / total_px)
    if fg_ratio < 0.015 or fg_ratio > 0.99:
        return None

    # Soft anti-aliased transition only on the 2px rim adjacent to the exterior background.
    dilated_ext = cv2.dilate(exterior.astype(np.uint8), _KERNEL_5X5) > 0
    fringe = dilated_ext & (~exterior)

    alpha_u8 = np.where(exterior, np.uint8(0), np.uint8(255))
    if fringe.any():
        fringe_dist = np.sqrt(dist2[fringe])
        alpha_u8[fringe] = (np.clip((fringe_dist - 12.0) / 30.0, 0.0, 1.0) * 255.0).astype(np.uint8)

    blurred = cv2.GaussianBlur(alpha_u8, (0, 0), sigmaX=0.6, sigmaY=0.6)
    blurred[exterior] = 0

    out_arr = np.empty_like(arr)
    out_arr[:, :, :3] = arr[:, :, :3]
    out_arr[:, :, 3] = blurred

    bounds = _tight_frame_bounds(blurred)
    if bounds is None:
        return out_arr
    left, top, right, bottom, nw, nh = bounds
    cropped = Image.fromarray(out_arr[top:bottom, left:right], mode="RGBA")
    resized = cropped.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    canvas.paste(resized, ((w - nw) // 2, (h - nh) // 2), resized)
    return canvas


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

    stripped = _strip_studio_arr(np.asarray(rgba))
    if stripped is None:
        return image_bytes

    import cv2

    bgra = cv2.cvtColor(np.asarray(stripped), cv2.COLOR_RGBA2BGRA)
    ok, encoded = cv2.imencode(".png", bgra, [cv2.IMWRITE_PNG_COMPRESSION, 1])
    if ok:
        return encoded.tobytes()

    result = stripped if isinstance(stripped, Image.Image) else Image.fromarray(stripped, mode="RGBA")
    out = io.BytesIO()
    result.save(out, format="PNG")
    return out.getvalue()


def strip_studio_to_webp(
    image_bytes: bytes,
    max_bytes: int,
    max_side: int = STORE_MAX_SIDE,
) -> PreparedImage:
    """Strip a studio backdrop and encode directly to a checked ``PreparedImage`` WebP.

    Preserves upload byte/pixel validation, EXIF-upright fallback when studio stripping
    is skipped, and ``max_side`` downscaling without an intermediate PNG round-trip.
    """
    if not image_bytes:
        raise ImageError("Choose an image file.")
    if len(image_bytes) > max_bytes:
        raise ImageError(f"Images must be smaller than {max_bytes // (1024 * 1024)} MB.")
    try:
        image = Image.open(io.BytesIO(image_bytes))
        source_format = image.format
        if source_format not in ALLOWED_FORMATS:
            raise ImageError("Use a JPEG, PNG, WebP or HEIC photo.")
        if image.width * image.height > FORMAT_MAX_PIXELS[source_format]:
            raise ImageError("That photo is too large. Try a smaller one.")
        image.load()
    except ImageError:
        raise
    except Exception as exc:
        raise ImageError("That file is not a photo we can read.") from exc

    rgba = image if image.mode == "RGBA" else image.convert("RGBA")
    stripped = _strip_studio_arr(np.asarray(rgba))
    buffer = io.BytesIO()
    if stripped is not None:
        img = stripped if isinstance(stripped, Image.Image) else Image.fromarray(stripped, mode="RGBA")
        out_img = _fit(img, max_side)
        out_img.save(buffer, format="WEBP", quality=85, method=2)
        return PreparedImage(buffer.getvalue(), "image/webp", out_img.width, out_img.height)

    keep_alpha = source_format in ("PNG", "WEBP") and image.mode in ("RGBA", "LA", "P")
    out_img = _fit_upright(image, max_side)
    if keep_alpha:
        out_img.convert("RGBA").save(buffer, format="WEBP", quality=85, method=2)
    else:
        _flatten(out_img).save(buffer, format="WEBP", quality=82, method=2)
    return PreparedImage(buffer.getvalue(), "image/webp", out_img.width, out_img.height)


def _tight_frame_rgba(image: Image.Image, target_fill: float = 0.90, max_scale: float = 2.2) -> Image.Image:
    """Scale and center a transparent garment cutout so it fills ``target_fill`` of its canvas."""
    bounds = _tight_frame_bounds(np.asarray(image.getchannel("A")), target_fill=target_fill, max_scale=max_scale)
    if bounds is None:
        return image
    left, top, right, bottom, nw, nh = bounds
    cropped = image.crop((left, top, right, bottom))
    resized = cropped.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", image.size, (0, 0, 0, 0))
    canvas.paste(resized, ((image.width - nw) // 2, (image.height - nh) // 2), resized)
    return canvas


async def generate_with_server_key(
    http: httpx.AsyncClient,
    settings: Settings,
    photo: bytes,
    *,
    category: str | None = None,
) -> bytes:
    """Server-owned Clean Fit photo generation using ``GEMINI_TIDY_API_KEY`` / ``GEMINI_API_KEY``."""
    return await generate(
        http,
        "gemini",
        settings.tidy_gemini_key,
        photo,
        model=settings.gemini_tidy_model,
        category=category,
        server_key=True,
    )
