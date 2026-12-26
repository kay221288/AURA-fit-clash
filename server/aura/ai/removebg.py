"""Optional cloud background removal with remove.bg (``REMOVEBG_API_KEY``).

The free plan covers the first 50 calls a month at preview size (about 0.25 MP),
shared by the whole app. When those run out the API answers 402, and this
client pauses itself until the next month so players aren't kept waiting on a
call that will fail. Every failure raises ``CutoutUnavailable``; the browser
then uses its on-device remover, so a cut-out is never blocked by this service.
"""

from __future__ import annotations

import logging
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timezone

import httpx

log = logging.getLogger("aura.removebg")

API_URL = "https://api.remove.bg/v1.0/removebg"
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"


class CutoutUnavailable(Exception):
    """remove.bg is off, out of free credits, rate limited or failed."""


def start_of_next_month(now: float) -> float:
    today = datetime.fromtimestamp(now, timezone.utc)
    year, month = (today.year + 1, 1) if today.month == 12 else (today.year, today.month + 1)
    return datetime(year, month, 1, tzinfo=timezone.utc).timestamp()


@dataclass
class RemoveBg:
    api_key: str
    http: httpx.AsyncClient
    timeout: float = 20.0
    clock: Callable[[], float] = time.time
    paused_until: float = field(default=0.0, repr=False)

    async def remove(self, photo: bytes) -> bytes:
        """A transparent PNG of the photo's subject, or ``CutoutUnavailable``."""
        if self.clock() < self.paused_until:
            raise CutoutUnavailable("Cloud cut-out is paused.")
        try:
            response = await self.http.post(
                API_URL,
                headers={"X-Api-Key": self.api_key},
                files={"image_file": ("photo.jpg", photo, "image/jpeg")},
                data={"size": "preview", "format": "png"},
                timeout=self.timeout,
            )
        except httpx.HTTPError as exc:
            raise CutoutUnavailable(f"remove.bg request failed: {type(exc).__name__}") from exc
        if response.status_code == 402:
            self.paused_until = start_of_next_month(self.clock())
            log.warning("remove.bg free images used up; on-device cut-outs until next month")
            raise CutoutUnavailable("Free cloud cut-outs are used up for this month.")
        if response.status_code == 429:
            try:
                wait = float(response.headers.get("Retry-After") or 60)
            except ValueError:
                wait = 60.0
            self.paused_until = self.clock() + min(max(wait, 0.0), 3600)
            raise CutoutUnavailable("remove.bg is rate limiting.")
        if response.status_code != 200 or not response.content.startswith(PNG_MAGIC):
            log.warning("remove.bg returned %s", response.status_code)
            raise CutoutUnavailable(f"remove.bg returned {response.status_code}.")
        return response.content
