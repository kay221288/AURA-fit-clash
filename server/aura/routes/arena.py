"""Challenges, verified entries, votes and critiques."""

from __future__ import annotations

import asyncio
import inspect
import logging
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from .. import blur_heads, guide, photo_check, practice, rules, stylist
from ..ai.gemini import Gemini
from ..config import Settings
from ..deps import Player, current_player, get_db, get_gemini, get_settings, service_db
from ..images import PreparedImage, for_ai
from ..state import parse_time
from ..supabase import Supabase, SupabaseError
from ..verify import load_reference_images, rejection_message, verify_entry
from .common import (
    catalog_reader,
    clean_text,
    discard_image,
    parse_uuid,
    parse_uuid_list,
    prepare,
    read_upload,
    require_clash,
    require_create_clash,
    require_vote,
    store_image,
)

router = APIRouter(prefix="/api", tags=["arena"])

DUEL_THEMES = ("night out", "street style", "everyday", "color story")
CRITIQUE_TAGS = rules.CRITIQUE_TAGS


def theme_label(theme: str) -> str:
    """A duel's only name: its theme, as players read it ("street style" -> "Street style")."""
    return theme[:1].upper() + theme[1:]


class DuelIn(BaseModel):
    title: str = Field("", max_length=80)  # ignored: a duel is named by its theme (older clients still send one)
    theme: str = Field(..., max_length=40)
    max_players: int = Field(rules.DUEL_MIN_PLAYERS, ge=rules.DUEL_MIN_PLAYERS, le=rules.DUEL_MAX_PLAYERS)
    hours: int = Field(rules.DUEL_DEFAULT_HOURS)
    gender_scope: str = Field("all", max_length=16)


@router.post("/challenges")
async def create_duel(body: DuelIn, player: Player = Depends(current_player), db: Supabase = Depends(get_db)) -> dict:
    """Open a duel for 2 to 10 players (level 2, after Chapter II). Once full, its clock of ``hours`` starts."""
    await require_create_clash(db, player)
    raw_theme = clean_text(body.theme, 40)
    if not raw_theme:
        raise HTTPException(422, "Enter a theme name for your clash.")
    theme = raw_theme.lower()
    title = theme_label(raw_theme)
    if body.hours not in rules.DUEL_HOURS:
        raise HTTPException(422, "Choose a clash length: 1h, 6h, 24h, 3 days or 7 days.")
    gender_scope = clean_text(body.gender_scope, 16).lower() or "all"
    if gender_scope not in rules.CLASH_GENDER_SCOPES:
        raise HTTPException(422, "Choose a division: all, male or female.")
    challenge = await db.rpc(
        "aura_create_duel",
        player.token,
        {
            "p_title": title,
            "p_theme": theme,
            "p_duration_hours": body.hours,
            "p_max_entries": body.max_players,
            "p_gender_scope": gender_scope,
        },
    )
    return {"challenge": challenge}


async def _check_can_enter(db: Supabase, player: Player, challenge_id: str) -> None:
    """Refuse entries the database would refuse anyway, before any upload or AI call.

    The database function repeats every check inside its transaction; this is
    only an early exit so failed entries cost nothing.
    """
    clashes, mine, entries = await asyncio.gather(
        db.select(
            "clashes",
            player.token,
            "id,is_active,status,ends_at,entries_close_at,max_entries,gender_scope",
            {"id": challenge_id},
        ),
        db.select("submissions", player.token, "id", {"clash_id": challenge_id, "user_id": player.id}),
        db.select("submissions", player.token, "id", {"clash_id": challenge_id}),
    )
    if not clashes:
        raise HTTPException(404, "That challenge was not found.")
    clash = clashes[0]
    now = datetime.now(timezone.utc)
    ends, closes = parse_time(clash.get("ends_at")), parse_time(clash.get("entries_close_at"))
    if not clash.get("is_active") or (ends and ends <= now):
        raise HTTPException(409, "This challenge has ended.")
    if clash.get("status") != "open" or (closes and closes <= now):
        raise HTTPException(409, "Entries for this challenge are closed.")
    scope = clash.get("gender_scope") or "all"
    if scope != "all":
        profiles = await db.select("profiles", player.token, "gender", {"id": player.id})
        player_gender = (profiles[0].get("gender") if profiles else None) or "unspecified"
        if not rules.can_enter_gender_scope(player_gender, scope):
            raise HTTPException(403, f"This clash is for {scope} looks only.")
    if mine:
        raise HTTPException(409, "You already entered this challenge.")
    if len(entries) >= (clash.get("max_entries") or 24):
        raise HTTPException(409, "This challenge is full.")


RACK_MESSAGES = {
    "empty": "Hang at least two pieces on the rack.",
    "need_two": "Hang at least two pieces on the rack.",
    "rack_full": "Ten pieces at most on the rack.",
    "no_base": "Add a top and a bottom, or a dress.",
}


log = logging.getLogger(__name__)

PHOTO_MESSAGES = {
    "blur": "That photo is too blurry. Retake it.",
    "dark": "That photo is too dark. Retake it in better light.",
    "bright": "That photo is washed out. Retake it.",
    "cropped": "Show the whole outfit, head to toe.",
}


class RackRefused(HTTPException):
    """422 for a rack C.L.O.S.E.T. will not scan: the message, plus the line to speak."""

    def __init__(self, code: str):
        super().__init__(422, RACK_MESSAGES[code])
        self.closet = {"verdict": "blocked", "issue": code, "line": stylist.rack_line(code)}


async def _entry_items(db: Supabase, player: Player, outfit_id: str | None, item_ids: list[str]) -> list[dict]:
    """The wardrobe pieces in this entry, read as the player so RLS applies."""
    if outfit_id:
        outfits = await db.select(
            "outfits", player.token, "id,item_ids,removed_at", {"id": outfit_id, "user_id": player.id}
        )
        if not outfits:
            raise HTTPException(422, "Choose an outfit you built from your own wardrobe.")
        if outfits[0].get("removed_at"):
            raise HTTPException(422, "That look was erased. Build it again to enter.")
        item_ids = parse_uuid_list(outfits[0].get("item_ids") or [], "piece")
    if not item_ids:
        raise RackRefused("empty")
    items = await db.select(
        "items", player.token, "id,name,category,color,image_url,photo_url", {"id": item_ids, "user_id": player.id}
    )
    if len(items) != len(item_ids):
        raise HTTPException(422, "Only clothes from your own wardrobe can be entered.")
    order = {item_id: index for index, item_id in enumerate(item_ids)}
    return sorted(items, key=lambda item: order[item["id"]])


@router.post("/entries")
async def enter_challenge(
    challenge_id: str = Form(...),
    outfit_id: str | None = Form(None),
    item_ids: list[str] | None = Form(None),
    outfit_name: str | None = Form(None),
    worn_photo: UploadFile | None = File(None),
    player: Player = Depends(current_player),
    db: Supabase = Depends(get_db),
    settings: Settings = Depends(get_settings),
    gemini: Gemini | None = Depends(get_gemini),
    service: tuple[Supabase, str] = Depends(service_db),
):
    """Enter a challenge with a worn photo, which is verified before saving.

    1. Check the pieces belong to the player (RLS, as the player).
    2. Refuse a rack C.L.O.S.E.T. will not scan (fewer than two pieces, too many, no
       top and bottom or dress), before any upload or Gemini call.
    3. Store the worn photo in the player's private ``worn/`` folder.
    4. Ask Gemini whether the photo shows only those pieces.
    5. Save the entry with the server-only database function, passing the user
       id that Supabase Auth confirmed, never one from the request.
    """
    await require_clash(db, player, "enter a clash")
    challenge_id = parse_uuid(challenge_id, "challenge")
    if not challenge_id:
        raise HTTPException(422, "Choose a challenge to enter.")
    outfit_id = parse_uuid(outfit_id, "outfit")
    # Cheap checks first, so a doomed entry never spends Gemini quota.
    await _check_can_enter(db, player, challenge_id)
    try:
        items = await _entry_items(db, player, outfit_id, parse_uuid_list(item_ids, "piece"))
        code = rules.rack_blocked([item.get("category") for item in items])
        if code:
            raise RackRefused(code)
    except RackRefused as refused:
        return JSONResponse(status_code=422, content={"detail": refused.detail, "closet": refused.closet})
    verifying = gemini is not None and gemini.enabled
    if verifying and any(not item.get("image_url") for item in items):
        raise HTTPException(422, "Add a photo to every piece in this look, so AURA can check your outfit.")

    data = await read_upload(worn_photo, settings)
    if data is None:
        raise HTTPException(422, "Add a photo of yourself wearing this look.")
    # OpenCV pre-check: a clearly unusable selfie is refused before it is stored or sent to Gemini.
    selfie = await asyncio.to_thread(photo_check.check_selfie, data)
    log.info("selfie check %s %s %s", selfie.status, selfie.issue, selfie.metrics)
    if selfie.status == "fail":
        return JSONResponse(
            status_code=422,
            content={
                "detail": PHOTO_MESSAGES[selfie.issue],
                "closet": {
                    "verdict": "photo",
                    "issue": selfie.issue,
                    "line": stylist.photo_line(selfie.issue, f"{player.id}:{challenge_id}:{selfie.issue}"),
                },
            },
        )
    prepared = await prepare(data, settings)
    worn_path = await store_image(db, prepared, player.id, "worn", player.token)
    ai_worn: bytes | None = None

    try:
        if verifying:
            references, ai_worn = await asyncio.gather(
                load_reference_images(db, player.token, items, catalog_reader(settings.catalog_dir)),
                asyncio.to_thread(for_ai, prepared.data),
            )
        else:
            references = await load_reference_images(db, player.token, items, catalog_reader(settings.catalog_dir))
        result = await verify_entry(gemini, references, prepared.data, ai_photo=ai_worn)
    except Exception:
        await discard_image(db, worn_path, player.token)
        raise
    if result.rejected:
        await discard_image(db, worn_path, player.token)
        return JSONResponse(
            status_code=422,
            content={
                "detail": rejection_message(result),
                "verification": result.to_json(),
                "closet": stylist.callout(result.to_json(), seed=worn_path),
            },
        )
    # With verification switched on, a skipped check must not let an entry in:
    # otherwise retrying until Gemini is busy would bypass it.
    if verifying and result.status == "skipped":
        await discard_image(db, worn_path, player.token)
        return JSONResponse(
            status_code=503,
            content={
                "detail": "Verification is busy right now. Try again in a minute.",
                "closet": stylist.callout(result.to_json(), seed=worn_path),
            },
        )

    display_path: str | None = None
    try:
        blur_kwargs = (
            {"ai_photo": ai_worn}
            if ai_worn is not None and "ai_photo" in inspect.signature(blur_heads.blur_entry_photo).parameters
            else {}
        )
        blurred_data, blurred_heads = await blur_heads.blur_entry_photo(gemini, prepared.data, **blur_kwargs)
        if blurred_heads:
            blurred_img = PreparedImage(blurred_data, "image/webp", prepared.width, prepared.height)
            display_path = await store_image(db, blurred_img, player.id, "worn", player.token)
    except Exception:
        log.warning("Face blur skipped on entry; keeping original photo", exc_info=True)
        display_path = None

    service_client, service_key = service
    rpc_args = {
        "p_user_id": player.id,
        "p_clash_id": challenge_id,
        "p_outfit_id": outfit_id,
        "p_item_ids": None if outfit_id else [item["id"] for item in items],
        "p_outfit_name": clean_text(outfit_name, 60) or "Mirror fit",
        "p_worn_photo_path": worn_path,
        "p_verification": {**result.to_json(), "photo_check": selfie.to_json()},
    }
    if display_path:
        rpc_args["p_display_photo_path"] = display_path
    try:
        entry = await service_client.rpc("aura_submit_verified_entry", service_key, rpc_args)
    except SupabaseError:
        await discard_image(db, worn_path, player.token)
        await discard_image(db, display_path, player.token)
        raise
    return {
        "entry": entry,
        "verification": result.to_json(),
        "closet": stylist.callout(result.to_json(), seed=worn_path),
    }


class VoteIn(BaseModel):
    left: str = Field(..., min_length=1)
    right: str = Field(..., min_length=1)
    winner: str = Field(..., min_length=1)


@router.post("/votes")
async def cast_vote(body: VoteIn, player: Player = Depends(current_player), db: Supabase = Depends(get_db)) -> dict:
    """Record a vote. Elo updates happen in the same database transaction.

    Live voting opens after Chapter I (``require_vote``).
    The reply also carries the crowd split for that pair (how many voters made
    the same pick), which the database only reveals after the vote. The split is
    decoration: if it cannot be read, the vote still stands and ``split`` is None.
    """
    pair = {"p_left": parse_uuid(body.left, "look"), "p_right": parse_uuid(body.right, "look")}
    winner = parse_uuid(body.winner, "look")
    await require_vote(db, player)
    vote = await db.rpc("aura_cast_vote", player.token, {**pair, "p_winner": winner})
    try:
        split = guide.crowd_split(await db.rpc("aura_pair_split", player.token, pair))
    except SupabaseError:
        split = None
    return {"vote": vote, "split": split}


@router.post("/practice-votes")
async def cast_practice_vote(
    body: VoteIn,
    player: Player = Depends(current_player),
    db: Supabase = Depends(get_db),
    service: tuple[Supabase, str] = Depends(service_db),
) -> dict:
    """Record a vote on a practice pair. Same reply shape as ``/votes``, and no Elo.

    The vote function is server-only, so the manifest check here cannot be skipped.
    """
    service_client, service_key = service
    known = {look["id"] for look in practice.load_manifest()}
    if body.left not in known or body.right not in known or body.left == body.right or body.winner not in (body.left, body.right):
        raise HTTPException(400, "Choose one of the two practice looks.")
    args = {"p_user_id": player.id, "p_left": body.left, "p_right": body.right, "p_winner": body.winner}
    vote = await service_client.rpc("aura_cast_practice_vote", service_key, args)
    try:
        split = guide.crowd_split(await db.rpc("aura_practice_split", player.token, {"p_pair_key": practice.pair_key(body.left, body.right)}))
    except SupabaseError:
        split = None
    return {"vote": vote, "split": split}


class CritiqueIn(BaseModel):
    vote_id: str = Field(..., min_length=1)
    tags: list[str] = Field(default_factory=list, max_length=3)
    body: str | None = Field(None, max_length=300)


@router.post("/critiques")
async def add_critique(
    body: CritiqueIn, player: Player = Depends(current_player), db: Supabase = Depends(get_db)
) -> dict:
    tags = [tag for tag in dict.fromkeys(tag.lower() for tag in body.tags) if tag in CRITIQUE_TAGS]
    critique = await db.rpc(
        "aura_add_vote_critique",
        player.token,
        {"p_vote_id": parse_uuid(body.vote_id, "vote"), "p_tags": tags, "p_body": clean_text(body.body, 300) or None},
    )
    return {"critique": critique}
