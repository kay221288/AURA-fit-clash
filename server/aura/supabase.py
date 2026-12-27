"""A small async client for the parts of Supabase this app uses.

Every call takes the caller's access token explicitly. For player actions that
is the player's JWT, so Postgres sees the player as ``auth.uid()`` and row level
security applies exactly as it did when the browser called Supabase directly.
Scheduled jobs pass the service-role key instead.
"""

from __future__ import annotations

import hashlib
import time
from collections import OrderedDict
from collections.abc import Iterable, Mapping
from typing import Any
from urllib.parse import quote

import httpx

from .config import Settings


class SupabaseError(Exception):
    """An error response from Supabase, with a message safe to show players."""

    def __init__(self, message: str, status: int = 400, code: str = "") -> None:
        super().__init__(message)
        self.message = message
        self.status = status
        self.code = code

    @property
    def public_message(self) -> str:
        """The message to show players.

        Game rules raise their own messages (``P0001``, plus the custom
        ``28000`` and ``23505`` raises), so those pass through. Anything else,
        such as a constraint name or a PostgREST parser error, is replaced so
        schema details never reach the browser.
        """
        if self.code in _GAME_CODES and not self.message.startswith(_RAW_PREFIXES):
            return self.message
        if self.code == "" and self.status == 503:
            return self.message  # raised by this client with a player-facing message
        if self.code == "" and self.status == 401 and self.message == SIGN_IN_AGAIN:
            return self.message
        return _GENERIC.get(self.status, "That request could not be completed.")


SIGN_IN_AGAIN = "Sign in again to continue."
# Codes the SQL functions raise with messages written for players.
_GAME_CODES = {"P0001", "28000", "23505"}
# Postgres' own wording for those codes, which names tables and constraints.
_RAW_PREFIXES = ("duplicate key value", "permission denied", "new row violates")
_GENERIC = {
    401: SIGN_IN_AGAIN,
    403: "You are not allowed to do that.",
    404: "That could not be found.",
    409: "That already exists.",
    413: "That upload is too large.",
    415: "That file type is not supported.",
    502: "AURA's database is busy. Try again in a moment.",
}

# Postgres error codes that mean "you are not signed in / not allowed".
_AUTH_CODES = {"28000", "42501", "PGRST301", "PGRST302"}


def error_from_response(response: httpx.Response) -> SupabaseError:
    """Turn a PostgREST, Storage or Auth error body into a ``SupabaseError``."""
    status = response.status_code
    try:
        body = response.json()
    except ValueError:
        body = {}
    if not isinstance(body, dict):
        body = {}
    code = str(body.get("code") or body.get("error_code") or "")
    message = (
        body.get("message")
        or body.get("msg")
        or body.get("error_description")
        or body.get("error")
        or response.reason_phrase
        or "Supabase request failed."
    )
    if code in _AUTH_CODES:
        status = 401 if code in {"28000", "PGRST301", "PGRST302"} else 403
    elif status >= 500:
        status = 502
    elif status not in (400, 401, 403, 404, 409, 413, 415, 422):
        status = 400
    return SupabaseError(str(message), status=status, code=code)


def _filter_value(value: Any) -> str:
    """Encode a Python value as a PostgREST ``eq`` / ``in`` filter.

    Values inside ``in.(...)`` are quoted, and quotes or backslashes in them
    are refused, so a value can never close the list and add a filter.
    """
    if isinstance(value, (list, tuple, set)):
        items = [str(item) for item in value]
        if any('"' in item or "\\" in item for item in items):
            raise ValueError("Filter values may not contain quotes or backslashes.")
        inner = ",".join(f'"{item}"' for item in items)
        return f"in.({inner})"
    if isinstance(value, bool):
        return f"is.{str(value).lower()}"
    if value is None:
        return "is.null"
    return f"eq.{value}"


def object_path(path: str) -> str:
    """URL-encode each segment of a storage object path."""
    return "/".join(quote(part, safe="") for part in path.split("/"))


LIST_PAGE = 1000
SIGNED_URL_MARGIN_S = 600.0  # stop reusing a signed URL 10 min before it expires
SIGNED_CACHE_MAX = 4096


class SignedUrlCache:
    """Bounded per-caller cache of Supabase Storage signed URLs.

    Keyed by ``(scope, path)`` so one player never receives a URL signed under
    another player's RLS context. Avoids an extra sequential Storage round-trip
    on repeated ``/api/state`` refreshes while signed URLs stay fresh.
    """

    def __init__(self, max_entries: int = SIGNED_CACHE_MAX, margin_seconds: float = SIGNED_URL_MARGIN_S) -> None:
        self.max_entries = max_entries
        self.margin_seconds = margin_seconds
        self._entries: OrderedDict[tuple[str, str], tuple[float, str]] = OrderedDict()

    def get(self, scope: str, path: str) -> str | None:
        key = (scope, path)
        item = self._entries.get(key)
        if item is None:
            return None
        expires_at, url = item
        if time.monotonic() >= expires_at:
            self._entries.pop(key, None)
            return None
        self._entries.move_to_end(key)
        return url

    def set(self, scope: str, path: str, url: str, expires_in: float) -> None:
        ttl = expires_in - self.margin_seconds
        if ttl <= 0:
            return
        key = (scope, path)
        self._entries[key] = (time.monotonic() + ttl, url)
        self._entries.move_to_end(key)
        while len(self._entries) > self.max_entries:
            self._entries.popitem(last=False)

    def invalidate_paths(self, paths: Iterable[str]) -> None:
        dead = set(paths)
        if not dead:
            return
        for key in [k for k in self._entries if k[1] in dead]:
            self._entries.pop(key, None)

    def invalidate_scope(self, scope: str) -> None:
        for key in [k for k in self._entries if k[0] == scope]:
            self._entries.pop(key, None)


class Supabase:
    def __init__(
        self,
        settings: Settings,
        http: httpx.AsyncClient,
        *,
        sign_cache: SignedUrlCache | None = None,
    ) -> None:
        self.settings = settings
        self.http = http
        self.sign_cache = sign_cache
        self.rest = f"{settings.supabase_url}/rest/v1"
        self.storage = f"{settings.supabase_url}/storage/v1"
        self.auth = f"{settings.supabase_url}/auth/v1"

    # -- helpers ----------------------------------------------------------

    def headers(self, token: str, **extra: str) -> dict[str, str]:
        """Auth headers for one call.

        Player calls send the publishable key as ``apikey`` and the player's JWT
        as the bearer token. Service calls send the service key as ``apikey``.
        New-format secret keys (``sb_secret_...``) are not JWTs, so they go only
        in ``apikey``. A legacy JWT service key also goes in ``Authorization``.
        """
        if self.settings.service_role_key and token == self.settings.service_role_key:
            headers = {"apikey": token}
            if not token.startswith("sb_secret_"):
                headers["Authorization"] = f"Bearer {token}"
            return {**headers, **extra}
        return {"apikey": self.settings.anon_key, "Authorization": f"Bearer {token}", **extra}

    async def _send(self, method: str, url: str, token: str, **kwargs: Any) -> httpx.Response:
        headers = self.headers(token, **kwargs.pop("headers", {}))
        try:
            response = await self.http.request(method, url, headers=headers, **kwargs)
        except httpx.HTTPError as exc:
            raise SupabaseError("Could not reach Supabase. Try again in a moment.", 503) from exc
        if response.status_code >= 400:
            raise error_from_response(response)
        return response

    # -- auth -------------------------------------------------------------

    async def get_user(self, token: str) -> dict[str, Any]:
        """Validate an access token with Supabase Auth and return the user."""
        response = await self._send("GET", f"{self.auth}/user", token)
        user = response.json()
        if not isinstance(user, dict) or not user.get("id"):
            raise SupabaseError("Sign in again to continue.", 401)
        return user

    # -- database ---------------------------------------------------------

    async def select(
        self,
        table: str,
        token: str,
        columns: str = "*",
        filters: Mapping[str, Any] | None = None,
        order: str | None = None,
        extra: Mapping[str, str] | None = None,
    ) -> list[dict[str, Any]]:
        params: dict[str, str] = {"select": columns}
        for key, value in (filters or {}).items():
            params[key] = _filter_value(value)
        if order:
            params["order"] = order
        params.update(extra or {})
        response = await self._send("GET", f"{self.rest}/{table}", token, params=params)
        rows = response.json()
        return rows if isinstance(rows, list) else []

    async def rpc(self, function: str, token: str, args: Mapping[str, Any] | None = None) -> Any:
        response = await self._send("POST", f"{self.rest}/rpc/{function}", token, json=dict(args or {}))
        if not response.content:
            return None
        return response.json()

    async def insert(self, table: str, token: str, rows: Iterable[Mapping[str, Any]]) -> list[dict[str, Any]]:
        response = await self._send(
            "POST",
            f"{self.rest}/{table}",
            token,
            json=[dict(row) for row in rows],
            headers={"Prefer": "return=representation"},
        )
        data = response.json()
        return data if isinstance(data, list) else []

    async def update(
        self, table: str, token: str, values: Mapping[str, Any], filters: Mapping[str, Any]
    ) -> list[dict[str, Any]]:
        params = {key: _filter_value(value) for key, value in filters.items()}
        response = await self._send(
            "PATCH",
            f"{self.rest}/{table}",
            token,
            params=params,
            json=dict(values),
            headers={"Prefer": "return=representation"},
        )
        data = response.json()
        return data if isinstance(data, list) else []

    async def delete(self, table: str, token: str, filters: Mapping[str, Any]) -> list[dict[str, Any]]:
        if not filters:
            raise ValueError("Refusing to delete without a filter.")
        params = {key: _filter_value(value) for key, value in filters.items()}
        response = await self._send(
            "DELETE",
            f"{self.rest}/{table}",
            token,
            params=params,
            headers={"Prefer": "return=representation"},
        )
        data = response.json() if response.content else []
        return data if isinstance(data, list) else []

    # -- storage ----------------------------------------------------------

    async def upload(self, path: str, data: bytes, content_type: str, token: str) -> str:
        await self._send(
            "POST",
            f"{self.storage}/object/{self.settings.bucket}/{object_path(path)}",
            token,
            content=data,
            headers={"Content-Type": content_type, "x-upsert": "false", "Cache-Control": "3600"},
        )
        return path

    async def download(self, path: str, token: str) -> bytes:
        response = await self._send(
            "GET",
            f"{self.storage}/object/authenticated/{self.settings.bucket}/{object_path(path)}",
            token,
        )
        return response.content

    async def remove(self, paths: Iterable[str], token: str) -> None:
        prefixes = [path for path in paths if path]
        if not prefixes:
            return
        await self._send(
            "DELETE",
            f"{self.storage}/object/{self.settings.bucket}",
            token,
            json={"prefixes": prefixes},
        )
        if self.sign_cache is not None:
            self.sign_cache.invalidate_paths(prefixes)

    async def list_objects(self, prefix: str, token: str) -> list[str]:
        """Full paths of every file under a storage prefix (folder placeholders skipped)."""
        found: list[str] = []
        offset = 0
        while True:
            response = await self._send(
                "POST",
                f"{self.storage}/object/list/{self.settings.bucket}",
                token,
                json={"prefix": prefix, "limit": LIST_PAGE, "offset": offset},
            )
            entries = response.json()
            entries = entries if isinstance(entries, list) else []
            found += [f"{prefix}/{entry['name']}" for entry in entries if entry.get("id") and entry.get("name")]
            if len(entries) < LIST_PAGE:
                return found
            offset += LIST_PAGE

    async def delete_user(self, user_id: str) -> None:
        """Delete an auth user with the service key; their profile and data cascade."""
        await self._send("DELETE", f"{self.auth}/admin/users/{user_id}", self.settings.service_role_key)
        if self.sign_cache is not None:
            self.sign_cache.invalidate_scope(user_id)

    async def sign_many(
        self,
        paths: Iterable[str],
        token: str,
        *,
        cache_scope: str | None = None,
    ) -> dict[str, str]:
        """Sign many private object paths in one request.

        Returns ``{path: absolute signed URL}``. Paths the caller may not read
        are left out, so callers fall back to an empty image instead of failing
        the whole page.
        """
        unique = sorted({path for path in paths if is_storage_path(path)})
        if not unique:
            return {}
        signed: dict[str, str] = {}
        scope = cache_scope or hashlib.sha256(token.encode("utf-8")).hexdigest()
        if self.sign_cache is not None:
            missing: list[str] = []
            for path in unique:
                cached = self.sign_cache.get(scope, path)
                if cached is not None:
                    signed[path] = cached
                else:
                    missing.append(path)
            if not missing:
                return signed
            to_sign = missing
        else:
            to_sign = unique
        response = await self._send(
            "POST",
            f"{self.storage}/object/sign/{self.settings.bucket}",
            token,
            json={"expiresIn": self.settings.signed_url_seconds, "paths": to_sign},
        )
        rows = response.json()
        for row in rows if isinstance(rows, list) else []:
            relative = row.get("signedURL") or row.get("signedUrl")
            if row.get("error") or not relative or not row.get("path"):
                continue
            url = f"{self.storage}{relative}"
            signed[row["path"]] = url
            if self.sign_cache is not None:
                self.sign_cache.set(scope, row["path"], url, self.settings.signed_url_seconds)
        return signed


def is_storage_path(path: str | None) -> bool:
    """True for a private bucket path like ``<uid>/wardrobe/x.jpg``.

    Absolute URLs and site paths (``/media/hero.webp``) are served as they are.
    """
    if not path:
        return False
    lowered = path.lower()
    if path.startswith("/") or lowered.startswith("http://") or lowered.startswith("https://"):
        return False
    # Reject anything that could climb out of the bucket ("a/../../x").
    return ".." not in path.split("/") and "\\" not in path
