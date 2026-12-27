"""The player's own data: the store, wardrobe, outfits and profile."""

from __future__ import annotations

import asyncio
import json
import logging
import uuid
from datetime import datetime, timezone

import httpx
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, Response, UploadFile
from pydantic import BaseModel, Field

from ..ai.gemini import CATEGORIES, Gemini, GeminiUnavailable
from ..ai.removebg import CutoutUnavailable, RemoveBg
from ..ai.tidy_image import TIDY_AI_MAX_SIDE, TidyImageError, generate_with_server_key, strip_studio_to_webp
from ..config import Settings
from .. import closet, coins, guide, rules, stylist
from ..colors import evaluate_outfit_harmony, extract_garment_color
from ..deps import Player, current_player, get_db, get_gemini, get_http, get_removebg, get_settings, get_weather, service_db
from ..images import ImageError, for_ai
from ..matchmaking import add_rankings
from ..state import load_store, optional_select
from ..supabase import Supabase, SupabaseError, is_storage_path
from ..tidy import REJECTED, run_tidy_check
from ..weather import CityNotFound, WeatherService, WeatherUnavailable
from .common import clean_text, discard_image, parse_uuid, parse_uuid_list, prepare, read_upload, require_level, store_image

log = logging.getLogger("aura")
router = APIRouter(prefix="/api", tags=["player"])
DETECT_TIMEOUT_S = 25.0


@router.get("/state")
async def get_state(player: Player = Depends(current_player), db: Supabase = Depends(get_db)) -> dict:
    """Everything the app shows for this player, in one response."""
    now = datetime.now(timezone.utc)
    store = await load_store(db, player.token, player.user, now)
    return guide.attach(add_rankings(store, now))


@router.post("/items/detect")
async def detect_items(
    image: UploadFile = File(...),
    player: Player = Depends(current_player),
    db: Supabase = Depends(get_db),
    settings: Settings = Depends(get_settings),
    gemini: Gemini | None = Depends(get_gemini),
) -> dict:
    """Find each garment in a photo (one piece, or an outfit selfie) to prefill Add piece.

    Nothing is stored. Without Gemini the list is empty and the player fills the form in.
    """
    await require_level(db, player, rules.CLOSET_MIN_LEVEL, "add pieces")
    data = await read_upload(image, settings)
    if data is None:
        raise HTTPException(422, "Choose a photo first.")
    prepared = await prepare(data, settings)
    if gemini is None or not gemini.enabled:
        return {"status": "skipped", "pieces": []}
    try:
        # The player is waiting on the Add piece sheet: past this, blank fields beat a spinner.
        pieces = await asyncio.wait_for(gemini.detect_pieces(await asyncio.to_thread(for_ai, prepared.data)), DETECT_TIMEOUT_S)
    except (GeminiUnavailable, asyncio.TimeoutError):
        return {"status": "skipped", "pieces": []}
    return {"status": "ok", "pieces": [piece.to_json() for piece in pieces]}


@router.post("/items/cutout")
async def cutout_item(
    image: UploadFile = File(...),
    player: Player = Depends(current_player),
    db: Supabase = Depends(get_db),
    settings: Settings = Depends(get_settings),
    removebg: RemoveBg | None = Depends(get_removebg),
) -> Response:
    """Cloud background removal for one piece. 503 means "use the on-device remover"."""
    await require_level(db, player, rules.CLOSET_MIN_LEVEL, "add pieces")
    data = await read_upload(image, settings)
    if data is None:
        raise HTTPException(422, "Choose a photo first.")
    prepared = await prepare(data, settings)
    if removebg is None:
        raise HTTPException(503, "Cloud cut-out is off on this server.")
    try:
        png = await removebg.remove(await asyncio.to_thread(for_ai, prepared.data, max_side=1024))
    except CutoutUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc
    return Response(png, media_type="image/png", headers={"Cache-Control": "no-store"})


@router.post("/items/tidy-image")
async def tidy_image(
    image: UploadFile = File(...),
    category: str | None = Form(None),
    player: Player = Depends(current_player),
    db: Supabase = Depends(get_db),
    settings: Settings = Depends(get_settings),
    http: httpx.AsyncClient = Depends(get_http),
) -> Response:
    """Regenerate one uploaded wardrobe item (clothing, shoes, or accessory) into a clean studio photo for 1 coin.

    Spends 1 coin atomically before calling Gemini and refunds it automatically if
    generation fails or times out. Uses the server's Gemini credit (``GEMINI_TIDY_API_KEY``
    or ``GEMINI_API_KEY``).
    """
    await require_level(db, player, rules.CLOSET_MIN_LEVEL, "add pieces")
    data = await read_upload(image, settings)
    if data is None:
        raise HTTPException(422, "Choose a photo first.")
    prepared = await prepare(data, settings)
    if not settings.has_tidy_ai:
        raise HTTPException(503, "Clean Fit AI is not connected yet. Your original cut-out is kept.")

    ref = f"tidy:{uuid.uuid4()}"
    try:
        spent = await coins.spend_tidy_coin(db, settings, player.id, ref)
    except coins.CoinError as exc:
        raise HTTPException(exc.status, str(exc)) from None

    clean_category = clean_text(category, 20).lower() or None
    try:
        made = await generate_with_server_key(
            http,
            settings,
            await asyncio.to_thread(for_ai, prepared.data, TIDY_AI_MAX_SIDE),
            category=clean_category,
        )
        result = await asyncio.to_thread(strip_studio_to_webp, made, settings.max_upload_bytes)
    except ImageError as exc:
        await coins.refund_tidy_coin(db, settings, player.id, ref)
        raise HTTPException(422, str(exc)) from exc
    except TidyImageError as exc:
        await coins.refund_tidy_coin(db, settings, player.id, ref)
        raise HTTPException(exc.status, str(exc)) from None
    except HTTPException:
        await coins.refund_tidy_coin(db, settings, player.id, ref)
        raise
    except Exception:
        await coins.refund_tidy_coin(db, settings, player.id, ref)
        raise

    headers = {
        "Cache-Control": "no-store",
        "X-Coins-Total": str(spent.get("total", "")),
        "X-Coins-Free-Today": str(spent.get("free_today", "")),
        "X-Coins-Paid": str(spent.get("paid", "")),
    }
    return Response(result.data, media_type=result.content_type, headers=headers)


@router.post("/items/{item_id}/tidy")
async def tidy_existing_item(
    item_id: str,
    player: Player = Depends(current_player),
    db: Supabase = Depends(get_db),
    settings: Settings = Depends(get_settings),
    http: httpx.AsyncClient = Depends(get_http),
) -> dict:
    """Regenerate an existing wardrobe piece into a clean studio photo for 1 Clean Fit coin.

    Preserves the piece's original real photo in ``photo_url`` for Fit Authenticator checks.
    """
    await require_level(db, player, rules.CLOSET_MIN_LEVEL, "tidy pieces")
    item_id = parse_uuid(item_id, "piece")
    rows = await db.select("items", player.token, "id,name,category,color,image_url,photo_url", {"id": item_id, "user_id": player.id})
    if not rows:
        raise HTTPException(404, "That piece is not in your wardrobe.")
    item = rows[0]
    source_path = item.get("photo_url") or item.get("image_url")
    if not source_path or not is_storage_path(source_path):
        raise HTTPException(422, "This piece has no photo to tidy.")
    if not settings.has_tidy_ai:
        raise HTTPException(503, "Clean Fit AI is not connected yet.")
    if not settings.has_service_role:
        raise HTTPException(503, "Coin ledger is not configured on this server yet.")

    raw_bytes = await db.download(source_path, player.token)
    prepared = await prepare(raw_bytes, settings)

    ref = f"tidy-item:{item_id}:{uuid.uuid4()}"
    try:
        spent = await coins.spend_tidy_coin(db, settings, player.id, ref)
    except coins.CoinError as exc:
        raise HTTPException(exc.status, str(exc)) from None

    uploaded: str | None = None
    try:
        made = await generate_with_server_key(
            http,
            settings,
            await asyncio.to_thread(for_ai, prepared.data, TIDY_AI_MAX_SIDE),
            category=item.get("category"),
        )
        result = await asyncio.to_thread(strip_studio_to_webp, made, settings.max_upload_bytes)
        uploaded = await store_image(db, result, player.id, "wardrobe", player.token)
        # public.items intentionally has no FOR UPDATE RLS policy for authenticated so players
        # cannot PATCH arbitrary URLs directly; update via service_role after verifying ownership above.
        updated = await db.update(
            "items",
            settings.service_role_key,
            {"image_url": uploaded, "photo_url": source_path},
            {"id": item_id, "user_id": player.id},
        )
        if not updated:
            raise HTTPException(404, "That piece is not in your wardrobe.")
    except ImageError as exc:
        await discard_image(db, uploaded, player.token)
        await coins.refund_tidy_coin(db, settings, player.id, ref)
        raise HTTPException(422, str(exc)) from exc
    except TidyImageError as exc:
        await discard_image(db, uploaded, player.token)
        await coins.refund_tidy_coin(db, settings, player.id, ref)
        raise HTTPException(exc.status, str(exc)) from None
    except (HTTPException, SupabaseError):
        await discard_image(db, uploaded, player.token)
        await coins.refund_tidy_coin(db, settings, player.id, ref)
        raise
    except Exception:
        await discard_image(db, uploaded, player.token)
        await coins.refund_tidy_coin(db, settings, player.id, ref)
        raise

    # Clean up a replaced prior AI photo if it is no longer shown in any clash entry.
    old_image = item.get("image_url")
    if old_image and old_image != source_path and is_storage_path(old_image):
        in_use = await db.select(
            "submissions",
            player.token,
            "id",
            {"user_id": player.id},
            extra={"entry_items": "cs." + json.dumps([{"image_path": old_image}]), "limit": "1"},
        )
        if not in_use:
            await discard_image(db, old_image, player.token)

    signed = await db.sign_many([uploaded], player.token, cache_scope=player.id)
    return {
        "item": {
            "id": item_id,
            "image_url": signed.get(uploaded, ""),
            "ai_tidy": True,
        },
        "coins": coins.wallet_snapshot(
            spent,
            datetime.now(timezone.utc),
            checkout_enabled=settings.has_coin_checkout,
            ai_enabled=settings.has_tidy_ai,
        ),
    }


@router.get("/weather")
async def weather(
    lat: float | None = Query(None, ge=-90, le=90),
    lon: float | None = Query(None, ge=-180, le=180),
    city: str | None = Query(None),
    player: Player = Depends(current_player),
    service: WeatherService = Depends(get_weather),
) -> dict:
    """Today's weather for the Home page, by coordinates (lat+lon) or by city name."""
    name = (city or "").strip()
    if (lat is None) != (lon is None) or (lat is None and not name) or len(name) > 80:
        raise HTTPException(422, "Give a city or a location.")
    try:
        if lat is None or lon is None:
            lat, lon = await service.geocode(name)
        return await service.lookup(lat, lon)
    except CityNotFound:
        raise HTTPException(404, "We couldn't find that city.") from None
    except WeatherUnavailable as exc:
        logging.getLogger(__name__).warning("weather unavailable: %s", exc)
        raise HTTPException(503, "Weather is unavailable right now.") from exc


@router.post("/items")
async def add_item(
    name: str = Form(...),
    category: str = Form(...),
    color: str | None = Form(None),
    image: UploadFile | None = File(None),
    photo: UploadFile | None = File(None),
    detected: bool = Form(False),
    player: Player = Depends(current_player),
    db: Supabase = Depends(get_db),
    settings: Settings = Depends(get_settings),
    gemini: Gemini | None = Depends(get_gemini),
) -> dict:
    """Add a wardrobe piece. Photos go through Tidy Check first.

    ``detected`` pieces were cropped from a photo the piece finder already read as
    clothing, so they skip it: one Gemini call per piece is most of the save time.
    ``photo`` is the player's real photo when ``image`` is an AI tidy version: the
    wardrobe shows ``image``, while Tidy Check and the Fit Authenticator use ``photo``.
    shortcut: the flag is the client's word; Tidy Check is a quality gate, not security
    (it already passes whenever Gemini is down), and entries have their own verifier.
    """
    await require_level(db, player, rules.CLOSET_MIN_LEVEL, "add pieces")
    name = clean_text(name, 80)
    category = clean_text(category, 20).lower()
    color = clean_text(color, 50) or None
    if not name:
        raise HTTPException(422, "Give this piece a name.")
    if category not in CATEGORIES:
        raise HTTPException(422, "Choose a valid wardrobe category.")

    tidy = None
    detected_color = None
    image_url: str | None = None
    uploaded: str | None = None
    photo_url: str | None = None
    data = await read_upload(image, settings)
    real = await read_upload(photo, settings) if data is not None else None
    if data is not None:
        prepared = await prepare(data, settings)
        real_prepared = await prepare(real, settings) if real is not None else prepared
        if not detected:
            tidy = await run_tidy_check(real_prepared.data, category, gemini, settings.catalog_dir, settings.tidy_match_threshold)
        if tidy and tidy.status == REJECTED:
            raise HTTPException(422, tidy.message)
        detected_color = extract_garment_color(prepared.data)
        if color is None and detected_color is not None:
            color = detected_color.name
        uploaded = await store_image(db, prepared, player.id, "wardrobe", player.token)
        image_url = uploaded
        if real is not None:
            try:
                photo_url = await store_image(db, real_prepared, player.id, "wardrobe", player.token)
            except SupabaseError:
                await discard_image(db, uploaded, player.token)
                raise

    args = {"p_name": name, "p_category": category, "p_color": color, "p_image_url": image_url}
    if photo_url:
        args["p_photo_url"] = photo_url  # only when used, so plain saves also work on the older function
    try:
        item = await db.rpc("aura_add_item", player.token, args)
    except SupabaseError:
        await discard_image(db, uploaded, player.token)
        await discard_image(db, photo_url, player.token)
        raise
    out = {"item": item, "tidy": tidy.to_json() if tidy else None}
    if detected_color is not None:
        out["detectedColor"] = detected_color.to_json()
    return out


@router.delete("/items/{item_id}")
async def remove_item(
    item_id: str, player: Player = Depends(current_player), db: Supabase = Depends(get_db)
) -> dict:
    """Remove a piece. Its photo is deleted too unless a past entry still shows it."""
    item_id = parse_uuid(item_id, "piece")
    removed = await db.delete("items", player.token, {"id": item_id, "user_id": player.id})
    if not removed:
        raise HTTPException(404, "That piece is not in your wardrobe.")
    path = removed[0].get("image_url")
    if is_storage_path(path):
        in_use = await db.select(
            "submissions",
            player.token,
            "id",
            {"user_id": player.id},
            extra={"entry_items": "cs." + json.dumps([{"image_path": path}]), "limit": "1"},
        )
        if not in_use:
            await discard_image(db, path, player.token)
    # The real photo behind an AI image is never shown in entries, so it always goes.
    await discard_image(db, removed[0].get("photo_url"), player.token)
    return {"removed": item_id}


class OutfitIn(BaseModel):
    name: str = Field("", max_length=80)
    item_ids: list[str] = Field(default_factory=list, max_length=20)


@router.post("/outfits")
async def save_outfit(
    body: OutfitIn, player: Player = Depends(current_player), db: Supabase = Depends(get_db)
) -> dict:
    ids = parse_uuid_list(body.item_ids, "piece")
    if len(ids) < rules.MIN_OUTFIT_PIECES:
        raise HTTPException(422, f"A fit needs at least {rules.MIN_OUTFIT_PIECES} pieces from your wardrobe.")
    outfit = await db.rpc(
        "aura_save_outfit", player.token, {"p_name": clean_text(body.name, 80) or "Untitled look", "p_item_ids": ids}
    )
    return {"outfit": outfit}


@router.delete("/outfits/{outfit_id}")
async def remove_outfit(
    outfit_id: str, player: Player = Depends(current_player), db: Supabase = Depends(get_db)
) -> dict:
    """Erase a saved look. It is hidden, not deleted, so its clash entries and votes stay."""
    outfit_id = parse_uuid(outfit_id, "look")
    outfit = await db.rpc("aura_remove_outfit", player.token, {"p_outfit_id": outfit_id})
    if not isinstance(outfit, dict) or not outfit.get("id"):
        raise HTTPException(404, "That look is not in your saved looks.")
    return {"removed": outfit_id}


@router.post("/profile")
async def update_profile(
    username: str = Form(...),
    gender: str | None = Form(None),
    avatar: UploadFile | None = File(None),
    player: Player = Depends(current_player),
    db: Supabase = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    username = clean_text(username, 40)
    if not username:
        raise HTTPException(422, "Choose a display name.")
    clean_gender = clean_text(gender, 16).lower() if gender is not None else None
    if clean_gender is not None and clean_gender not in rules.PLAYER_GENDERS:
        raise HTTPException(422, "Choose male, female or prefer not to say.")
    uploaded = None
    data = await read_upload(avatar, settings)
    if data is not None:
        uploaded = await store_image(db, await prepare(data, settings), player.id, "avatar", player.token)
    try:
        args: dict[str, object] = {"p_username": username, "p_avatar_path": uploaded}
        if clean_gender is not None:
            args["p_gender"] = clean_gender
        await db.rpc("aura_update_profile", player.token, args)
    except SupabaseError:
        await discard_image(db, uploaded, player.token)
        raise
    return {"username": username, "avatar_path": uploaded, "gender": clean_gender}


# -- today's fit ---------------------------------------------------------------


@router.post("/mirror")
async def post_mirror(
    photo: UploadFile | None = File(None),
    player: Player = Depends(current_player),
    db: Supabase = Depends(get_db),
    settings: Settings = Depends(get_settings),
    service: tuple[Supabase, str] = Depends(service_db),
) -> dict:
    """Today's fit: a mirror photo that keeps the daily streak and joins the profile gallery.

    No AI check (owner decision): any photo counts once it is decoded, resized and
    EXIF-stripped. The user id comes from the validated token, never the request.
    """
    data = await read_upload(photo, settings)
    if data is None:
        raise HTTPException(422, "Add a mirror photo of today's outfit.")
    path = await store_image(db, await prepare(data, settings), player.id, "worn", player.token)
    service_client, service_key = service
    try:
        streak = await service_client.rpc("aura_record_mirror", service_key, {"p_user_id": player.id, "p_image_path": path})
    except SupabaseError:
        await discard_image(db, path, player.token)
        raise
    return {"path": path, "streak": streak}


# -- C.L.O.S.E.T.: today's outfit and what was worn -----------------------------

WEAR_HISTORY = 120  # days of records are plenty for "neglected" and "overworn"


@router.get("/closet/today")
async def closet_today(
    turn: int = Query(0, ge=0, le=500),
    temp: float | None = Query(None, ge=-90, le=60),
    rain: int | None = Query(None, ge=0, le=100),
    player: Player = Depends(current_player),
    db: Supabase = Depends(get_db),
) -> dict:
    """An outfit from the player's own pieces. Works without the wear table; memory just stays quiet."""
    items, wears = await asyncio.gather(
        db.select("items", player.token, "id,name,category,created_at", {"user_id": player.id}),
        optional_select(
            db, "aura_wears", player.token, "worn_on,item_ids", {"user_id": player.id},
            order="worn_on.desc", extra={"limit": str(WEAR_HISTORY)},
        ),
    )
    today = datetime.now(timezone.utc).date()
    return closet.today_look(items, wears, today, turn=turn, temp=temp, rain=rain, seed=player.id)


class WearBody(BaseModel):
    item_ids: list[str] = Field(default_factory=list, max_length=rules.RACK_MAX_PIECES)


@router.post("/wears")
async def post_wear(
    body: WearBody,
    player: Player = Depends(current_player),
    db: Supabase = Depends(get_db),
    service: tuple[Supabase, str] = Depends(service_db),
) -> dict:
    """"Wearing this": today's record of the player's own pieces."""
    ids = parse_uuid_list(body.item_ids, "piece")
    if not ids:
        raise HTTPException(422, "Choose the pieces you're wearing.")
    owned = await db.select("items", player.token, "id", {"id": ids, "user_id": player.id})
    if len(owned) != len(ids):
        raise HTTPException(422, "Those pieces aren't all in your wardrobe.")
    service_client, service_key = service
    try:
        await service_client.rpc("aura_record_wear", service_key, {"p_user_id": player.id, "p_item_ids": ids})
    except SupabaseError as exc:
        log.warning("Wear not recorded: %s", exc.message)
        raise HTTPException(503, "I can't remember outfits yet. Try again later.") from exc
    return {"line": stylist.day_line("worn", "|".join(ids))}


@router.get("/closet/style")
async def closet_style(
    mood: str | None = Query(None, max_length=40),
    color: str | None = Query(None, max_length=40),
    category: str | None = Query(None, max_length=40),
    player: Player = Depends(current_player),
    db: Supabase = Depends(get_db),
) -> dict:
    """Occasion/mood/color outfit styling using CIELAB harmony."""
    items = await db.select("items", player.token, "id,name,category,color,created_at", {"user_id": player.id})
    return closet.style_for_mood(items, mood=mood, color=color, category=category)


@router.get("/closet/audit")
async def closet_audit(
    player: Player = Depends(current_player),
    db: Supabase = Depends(get_db),
) -> dict:
    """Capsule gap audit: category balance and neutral-vs-accent ratio."""
    items = await db.select("items", player.token, "id,name,category,color,created_at", {"user_id": player.id})
    return closet.capsule_audit(items)


@router.get("/closet/history")
async def closet_history(
    mode: str = Query("auto", max_length=20),
    player: Player = Depends(current_player),
    db: Supabase = Depends(get_db),
) -> dict:
    """Repeat offender (3+ wears) or forgotten piece comeback look."""
    items, wears = await asyncio.gather(
        db.select("items", player.token, "id,name,category,color,created_at", {"user_id": player.id}),
        optional_select(
            db, "aura_wears", player.token, "worn_on,item_ids", {"user_id": player.id},
            order="worn_on.desc", extra={"limit": str(WEAR_HISTORY)},
        ),
    )
    today = datetime.now(timezone.utc).date()
    return closet.wardrobe_history_callout(items, wears, today, mode=mode)


class CriticBody(BaseModel):
    item_ids: list[str] = Field(default_factory=list, max_length=4)


@router.post("/closet/critic")
async def closet_critic(
    body: CriticBody,
    player: Player = Depends(current_player),
    db: Supabase = Depends(get_db),
) -> dict:
    """Score 2-3 selected pieces in CIELAB space and suggest a 1-tap closet swap if they clash."""
    ids = parse_uuid_list(body.item_ids, "piece")
    items = await db.select("items", player.token, "id,name,category,color,created_at", {"user_id": player.id})
    by_id = {item["id"]: item for item in items}
    selected = [by_id[pid] for pid in ids if pid in by_id]
    return evaluate_outfit_harmony(selected, items)


# -- erase account -------------------------------------------------------------

ERASE_FOLDERS = ("wardrobe", "avatar", "worn")
ERASE_CHUNK = 100


class EraseBody(BaseModel):
    confirm: str = ""


@router.post("/account/erase")
async def erase_account(
    body: EraseBody,
    request: Request,
    player: Player = Depends(current_player),
    db: Supabase = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    """Permanently delete the signed-in player's account and everything they own."""
    if body.confirm.strip().upper() != "ERASE":
        raise HTTPException(422, "Type ERASE to confirm.")
    service = settings.service_role_key
    if not service:
        raise HTTPException(503, "Account erasing is unavailable right now.")
    uid = player.id  # from the validated token, never from the request
    for folder in ERASE_FOLDERS:
        try:
            paths = await db.list_objects(f"{uid}/{folder}", service)
            for start in range(0, len(paths), ERASE_CHUNK):
                await db.remove(paths[start : start + ERASE_CHUNK], service)
        except SupabaseError as exc:
            log.warning("Erase: could not clear %s/%s: %s", uid, folder, exc.message)
    try:
        # Two foreign keys would block the user delete; detach or drop them first.
        await db.update("outfits", service, {"original_creator_id": None}, {"original_creator_id": uid})
        await db.delete("royalties", service, {"earner_id": uid})
        await db.delete_user(uid)
    except SupabaseError as exc:
        log.error("Erase: could not delete account %s: %s", uid, exc.message)
        raise HTTPException(502, "We couldn't erase your account. Try again.") from exc
    auth_cache = getattr(request.app.state, "auth_cache", None)
    if auth_cache is not None:
        auth_cache.delete(player.token)
    return {"erased": True}
