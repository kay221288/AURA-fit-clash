"""The player's own data: the store, wardrobe, outfits and profile."""

from __future__ import annotations

import asyncio
import json
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile
from pydantic import BaseModel, Field

from ..ai.gemini import CATEGORIES, Gemini, GeminiUnavailable
from ..ai.removebg import CutoutUnavailable, RemoveBg
from ..config import Settings
from ..deps import Player, current_player, get_db, get_gemini, get_removebg, get_settings, get_weather
from ..images import for_ai
from ..matchmaking import add_rankings
from ..state import load_store
from ..supabase import Supabase, SupabaseError, is_storage_path
from ..tidy import REJECTED, run_tidy_check
from ..weather import WeatherService, WeatherUnavailable
from .common import clean_text, discard_image, parse_uuid, parse_uuid_list, prepare, read_upload, store_image

router = APIRouter(prefix="/api", tags=["player"])
DETECT_TIMEOUT_S = 25.0


@router.get("/state")
async def get_state(player: Player = Depends(current_player), db: Supabase = Depends(get_db)) -> dict:
    """Everything the app shows for this player, in one response."""
    now = datetime.now(timezone.utc)
    store = await load_store(db, player.token, player.user, now)
    return add_rankings(store, now)


@router.post("/items/detect")
async def detect_items(
    image: UploadFile = File(...),
    player: Player = Depends(current_player),
    settings: Settings = Depends(get_settings),
    gemini: Gemini | None = Depends(get_gemini),
) -> dict:
    """Find each garment in a photo (one piece, or an outfit selfie) to prefill Add piece.

    Nothing is stored. Without Gemini the list is empty and the player fills the form in.
    """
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
    settings: Settings = Depends(get_settings),
    removebg: RemoveBg | None = Depends(get_removebg),
) -> Response:
    """Cloud background removal for one piece. 503 means "use the on-device remover"."""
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


@router.get("/weather")
async def weather(
    lat: float = Query(..., ge=-90, le=90),
    lon: float = Query(..., ge=-180, le=180),
    player: Player = Depends(current_player),
    service: WeatherService = Depends(get_weather),
) -> dict:
    """Today's weather where the player is, for the Home page."""
    try:
        return await service.lookup(lat, lon)
    except WeatherUnavailable as exc:
        raise HTTPException(503, "Weather is unavailable right now.") from exc


@router.post("/items")
async def add_item(
    name: str = Form(...),
    category: str = Form(...),
    color: str | None = Form(None),
    image: UploadFile | None = File(None),
    detected: bool = Form(False),
    player: Player = Depends(current_player),
    db: Supabase = Depends(get_db),
    settings: Settings = Depends(get_settings),
    gemini: Gemini | None = Depends(get_gemini),
) -> dict:
    """Add a wardrobe piece. Photos go through Tidy Check first.

    ``detected`` pieces were cropped from a photo the piece finder already read as
    clothing, so they skip it: one Gemini call per piece is most of the save time.
    shortcut: the flag is the client's word; Tidy Check is a quality gate, not security
    (it already passes whenever Gemini is down), and entries have their own verifier.
    """
    name = clean_text(name, 80)
    category = clean_text(category, 20).lower()
    color = clean_text(color, 50) or None
    if not name:
        raise HTTPException(422, "Give this piece a name.")
    if category not in CATEGORIES:
        raise HTTPException(422, "Choose a valid wardrobe category.")

    tidy = None
    image_url: str | None = None
    uploaded: str | None = None
    data = await read_upload(image, settings)
    if data is not None:
        prepared = await prepare(data, settings)
        if not detected:
            tidy = await run_tidy_check(prepared.data, category, gemini, settings.catalog_dir, settings.tidy_match_threshold)
        if tidy and tidy.status == REJECTED:
            raise HTTPException(422, tidy.message)
        uploaded = await store_image(db, prepared, player.id, "wardrobe", player.token)
        image_url = uploaded

    try:
        item = await db.rpc(
            "aura_add_item",
            player.token,
            {"p_name": name, "p_category": category, "p_color": color, "p_image_url": image_url},
        )
    except SupabaseError:
        await discard_image(db, uploaded, player.token)
        raise
    return {"item": item, "tidy": tidy.to_json() if tidy else None}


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
    return {"removed": item_id}


class OutfitIn(BaseModel):
    name: str = Field("", max_length=80)
    item_ids: list[str] = Field(default_factory=list, max_length=20)


@router.post("/outfits")
async def save_outfit(
    body: OutfitIn, player: Player = Depends(current_player), db: Supabase = Depends(get_db)
) -> dict:
    ids = parse_uuid_list(body.item_ids, "piece")
    if not ids:
        raise HTTPException(422, "Choose at least one piece from your wardrobe.")
    outfit = await db.rpc(
        "aura_save_outfit", player.token, {"p_name": clean_text(body.name, 80) or "Untitled look", "p_item_ids": ids}
    )
    return {"outfit": outfit}


@router.post("/profile")
async def update_profile(
    username: str = Form(...),
    avatar: UploadFile | None = File(None),
    player: Player = Depends(current_player),
    db: Supabase = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    username = clean_text(username, 40)
    if not username:
        raise HTTPException(422, "Choose a display name.")
    uploaded = None
    data = await read_upload(avatar, settings)
    if data is not None:
        uploaded = await store_image(db, await prepare(data, settings), player.id, "avatar", player.token)
    try:
        await db.rpc("aura_update_profile", player.token, {"p_username": username, "p_avatar_path": uploaded})
    except SupabaseError:
        await discard_image(db, uploaded, player.token)
        raise
    return {"username": username, "avatar_path": uploaded}
