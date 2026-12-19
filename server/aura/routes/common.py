"""Helpers shared by the route modules."""

from __future__ import annotations

import asyncio
import uuid
from pathlib import Path

from fastapi import HTTPException, UploadFile

from .. import rules
from ..config import Settings
from ..deps import Player
from ..images import ImageError, PreparedImage, prepare_upload, storage_path
from ..supabase import Supabase, SupabaseError

CATALOG_PREFIX = "/catalog/"


async def read_upload(upload: UploadFile | None, settings: Settings) -> bytes | None:
    """Read an optional upload, refusing anything over the size limit early."""
    if upload is None or not upload.filename:
        return None
    data = await upload.read(settings.max_upload_bytes + 1)
    if not data:
        return None
    if len(data) > settings.max_upload_bytes:
        raise HTTPException(413, f"Images must be smaller than {settings.max_upload_bytes // (1024 * 1024)} MB.")
    return data


async def prepare(data: bytes, settings: Settings) -> PreparedImage:
    try:
        return await asyncio.to_thread(prepare_upload, data, settings.max_upload_bytes)
    except ImageError as exc:
        raise HTTPException(422, str(exc)) from exc


async def store_image(db: Supabase, image: PreparedImage, user_id: str, folder: str, token: str) -> str:
    path = storage_path(user_id, folder, image.extension)
    await db.upload(path, image.data, image.content_type, token)
    return path


async def discard_image(db: Supabase, path: str | None, token: str) -> None:
    """Best-effort cleanup of an upload whose database write failed."""
    if not path:
        return
    try:
        await db.remove([path], token)
    except SupabaseError:
        pass


def parse_uuid(value: str | None, what: str) -> str | None:
    if value in (None, ""):
        return None
    try:
        return str(uuid.UUID(str(value)))
    except ValueError as exc:
        raise HTTPException(422, f"That {what} is not valid.") from exc


def parse_uuid_list(values: list[str] | None, what: str) -> list[str]:
    ids: list[str] = []
    for value in values or []:
        parsed = parse_uuid(value, what)
        if parsed and parsed not in ids:
            ids.append(parsed)
    return ids


def clean_text(value: str | None, limit: int) -> str:
    """Collapse whitespace and drop NUL, which Postgres text cannot hold."""
    return " ".join((value or "").replace("\x00", "").split())[:limit]


def catalog_file(url: str, catalog_dir: Path) -> Path | None:
    """Map ``/catalog/x.png`` to a file inside the catalog, refusing ``..`` tricks."""
    if not url.startswith(CATALOG_PREFIX):
        return None
    images = (catalog_dir / "images").resolve()
    candidate = (images / url[len(CATALOG_PREFIX) :]).resolve()
    if images not in candidate.parents or not candidate.is_file():
        return None
    return candidate


def catalog_reader(catalog_dir: Path):
    def read(url: str) -> bytes | None:
        path = catalog_file(url, catalog_dir)
        return path.read_bytes() if path else None

    return read


async def player_level(db: Supabase, player: Player) -> int:
    """The signed-in player's level, from their lifetime AURA (read as the player)."""
    rows = await db.select("profiles", player.token, "aura_points", {"id": player.id})
    return rules.level_for((rows[0] if rows else {}).get("aura_points"))["level"]


async def require_level(db: Supabase, player: Player, minimum: int, what: str) -> None:
    """403 ``Reach level N to <what>.`` below ``minimum``. SQL has no such gate for these actions."""
    if await player_level(db, player) < minimum:
        raise HTTPException(403, f"Reach level {minimum} to {what}.")


async def require_vote(db: Supabase, player: Player) -> None:
    """403 ``Finish Chapter I to vote in clashes.`` while ``rules.vote_open`` says no."""
    profiles, paid = await asyncio.gather(
        db.select("profiles", player.token, "clash_grandfathered,placement_passed", {"id": player.id}),
        db.select("aura_rewards", player.token, "ref", {"user_id": player.id, "ref": "exam:c1"}),
    )
    if not rules.vote_open(profiles[0] if profiles else None, [row.get("ref") for row in paid]):
        raise HTTPException(403, "Finish Chapter I to vote in clashes.")


async def require_clash(db: Supabase, player: Player, what: str = "enter a clash") -> None:
    """403 ``Finish Chapter I to <what>.`` while ``rules.clash_open`` says no."""
    profiles, paid = await asyncio.gather(
        db.select("profiles", player.token, "clash_grandfathered,placement_passed", {"id": player.id}),
        db.select("aura_rewards", player.token, "ref", {"user_id": player.id, "ref": "exam:c1"}),
    )
    if not rules.clash_open(profiles[0] if profiles else None, [row.get("ref") for row in paid]):
        raise HTTPException(403, f"Finish Chapter I to {what}.")


async def require_create_clash(db: Supabase, player: Player) -> None:
    """403 ``Finish Chapter II to create a clash.`` while ``rules.create_clash_open`` says no."""
    profiles, paid = await asyncio.gather(
        db.select("profiles", player.token, "clash_grandfathered", {"id": player.id}),
        db.select("aura_rewards", player.token, "ref", {"user_id": player.id, "ref": "exam:c2"}),
    )
    if not rules.create_clash_open(profiles[0] if profiles else None, [row.get("ref") for row in paid]):
        raise HTTPException(403, "Finish Chapter II to create a clash.")
