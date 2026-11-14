"""A small async client for the parts of Supabase this app uses.

Every call takes the caller's access token explicitly. For player actions that
is the player's JWT, so Postgres sees the player as ``auth.uid()`` and row level
security applies exactly as it did when the browser called Supabase directly.
Scheduled jobs pass the service-role key instead.
"""

from __future__ import annotations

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
    """Encode a Python value as a PostgREST ``eq`` / ``in`` filter."""
    if isinstance(value, (list, tuple, set)):
        inner = ",".join(f'"{item}"' for item in value)
        return f"in.({inner})"
    if isinstance(value, bool):
        return f"is.{str(value).lower()}"
    if value is None:
        return "is.null"
    return f"eq.{value}"


def object_path(path: str) -> str:
    """URL-encode each segment of a storage object path."""
    return "/".join(quote(part, safe="") for part in path.split("/"))


class Supabase:
    def __init__(self, settings: Settings, http: httpx.AsyncClient) -> None:
        self.settings = settings
        self.http = http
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

    async def sign_many(self, paths: Iterable[str], token: str) -> dict[str, str]:
        """Sign many private object paths in one request.

        Returns ``{path: absolute signed URL}``. Paths the caller may not read
        are left out, so callers fall back to an empty image instead of failing
        the whole page.
        """
        unique = sorted({path for path in paths if is_storage_path(path)})
        if not unique:
            return {}
        response = await self._send(
            "POST",
            f"{self.storage}/object/sign/{self.settings.bucket}",
            token,
            json={"expiresIn": self.settings.signed_url_seconds, "paths": unique},
        )
        signed: dict[str, str] = {}
        rows = response.json()
        for row in rows if isinstance(rows, list) else []:
            relative = row.get("signedURL") or row.get("signedUrl")
            if row.get("error") or not relative or not row.get("path"):
                continue
            signed[row["path"]] = f"{self.storage}{relative}"
        return signed


def is_storage_path(path: str | None) -> bool:
    """True for a private bucket path like ``<uid>/wardrobe/x.jpg``.

    Absolute URLs and site paths (``/media/hero.jpg``) are served as they are.
    """
    if not path:
        return False
    lowered = path.lower()
    if path.startswith("/") or lowered.startswith("http://") or lowered.startswith("https://"):
        return False
    # Reject anything that could climb out of the bucket ("a/../../x").
    return ".." not in path.split("/") and "\\" not in path
