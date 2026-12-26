"""HTTP hardening: security headers, a request body cap and write rate limits.

All three are plain ASGI middleware so they also cover multipart uploads
before Starlette spools the body to disk.
"""

from __future__ import annotations

import hashlib
import logging
import json
import math
import time
from collections import deque
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from urllib.parse import urlparse

Scope = dict
Receive = Callable[[], Awaitable[dict]]
Send = Callable[[dict], Awaitable[None]]
ASGIApp = Callable[[Scope, Receive, Send], Awaitable[None]]


async def _send_json(send: Send, status: int, detail: str, headers: list[tuple[bytes, bytes]] = ()) -> None:
    body = json.dumps({"detail": detail}).encode()
    await send({
        "type": "http.response.start",
        "status": status,
        "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode()), *headers],
    })
    await send({"type": "http.response.body", "body": body})


def content_security_policy(supabase_url: str) -> str:
    """A CSP for the single-page app: our own scripts, Google Fonts, Supabase.

    WebAssembly ('wasm-unsafe-eval') and the Hugging Face hosts are for the
    in-browser background remover (src/lib/cutout.js), which downloads its model.
    """
    supabase = supabase_url.rstrip("/")
    host = urlparse(supabase).netloc
    realtime = f" wss://{host}" if host else ""
    return "; ".join([
        "default-src 'self'",
        "script-src 'self' 'wasm-unsafe-eval'",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com",
        f"img-src 'self' data: blob: {supabase}".rstrip(),
        "media-src 'self' blob:",
        f"connect-src 'self' {supabase}{realtime} https://huggingface.co https://*.hf.co https://api.open-meteo.com",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
    ])


log = logging.getLogger("aura.security")
DOCS_PATHS = {"/docs", "/redoc"}  # FastAPI's docs pages load their own CDN scripts


class CatchErrors:
    """Turns an unhandled error into a plain 500 *inside* the other middleware,
    so the reply still gets security and CORS headers. (FastAPI's own
    ``Exception`` handler runs outside every middleware.)"""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        started = False

        async def tracking(message: dict) -> None:
            nonlocal started
            started = started or message["type"] == "http.response.start"
            await send(message)

        try:
            await self.app(scope, receive, tracking)
        except Exception:
            log.exception("Unhandled error on %s %s", scope.get("method"), scope.get("path"))
            if not started:
                await _send_json(send, 500, "Something went wrong. Try again in a moment.")


class SecurityHeaders:
    """Adds hardening headers to every response."""

    def __init__(self, app: ASGIApp, supabase_url: str = "") -> None:
        self.app = app
        self.headers = [
            (b"x-content-type-options", b"nosniff"),
            (b"x-frame-options", b"DENY"),
            (b"referrer-policy", b"strict-origin-when-cross-origin"),
            (b"permissions-policy", b"camera=(self), microphone=(self), geolocation=(self)"),
            (b"content-security-policy", content_security_policy(supabase_url).encode()),
        ]

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            return await self.app(scope, receive, send)

        async def send_with_headers(message: dict) -> None:
            if message["type"] == "http.response.start":
                present = {name.lower() for name, _ in message.get("headers", [])}
                extra = [(n, v) for n, v in self.headers if n not in present]
                if scope.get("path") in DOCS_PATHS:
                    extra = [(n, v) for n, v in extra if n != b"content-security-policy"]
                if scope.get("scheme") == "https" or _forwarded_https(scope):
                    extra.append((b"strict-transport-security", b"max-age=31536000; includeSubDomains"))
                message = {**message, "headers": [*message.get("headers", []), *extra]}
            await send(message)

        await self.app(scope, receive, send_with_headers)


def _forwarded_https(scope: Scope) -> bool:
    for name, value in scope.get("headers", []):
        if name == b"x-forwarded-proto":
            return value.split(b",")[0].strip() == b"https"
    return False


class BodySizeLimit:
    """Refuses request bodies over ``max_bytes``, declared or streamed."""

    def __init__(self, app: ASGIApp, max_bytes: int, message: str = "That upload is too large.") -> None:
        self.app = app
        self.max_bytes = max_bytes
        self.message = message  # the same words read_upload uses, wherever the size check fires

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        for name, value in scope.get("headers", []):
            if name == b"content-length":
                try:
                    declared = int(value)
                except ValueError:
                    return await _send_json(send, 400, "Bad request.")
                if declared > self.max_bytes:
                    return await _send_json(send, 413, self.message)
        received = 0
        too_large = False

        async def counted() -> dict:
            nonlocal received, too_large
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > self.max_bytes:
                    too_large = True
                    raise _BodyTooLarge
            return message

        started = False

        async def tracked_send(message: dict) -> None:
            # FastAPI turns a failed body read into its own 400; answer 413.
            nonlocal started
            if too_large:
                if not started:
                    started = True
                    await _send_json(send, 413, self.message)
                return
            if message["type"] == "http.response.start":
                started = True
            await send(message)

        try:
            await self.app(scope, counted, tracked_send)
        except Exception:
            if not too_large:
                raise
            if not started:
                await _send_json(send, 413, self.message)


class _BodyTooLarge(Exception):
    pass


@dataclass
class RateRule:
    limit: int
    window: float = 60.0


# Which write endpoints share a budget. Uploads reach Gemini, so they are the
# tightest; votes are quick swipes, so they get the most room.
DEFAULT_RULES: dict[str, RateRule] = {
    "upload": RateRule(20),
    # POST /api/items/detect: one Gemini call per photo, nothing stored (Add piece takes up to 10 photos).
    "detect": RateRule(20),
    # POST /api/items/cutout: one remove.bg call per piece (the browser falls back to its own remover).
    "cutout": RateRule(30),
    # POST /api/items/tidy-image & /api/items/{id}/tidy: 1 Clean Fit coin per garment.
    "tidyimage": RateRule(20),
    # Stripe webhooks do not carry a user bearer token.
    "webhook": RateRule(120),
    # GET /api/weather: cached per ~1 km, so this only stops someone sweeping coordinates.
    "weather": RateRule(20),
    # GET /api/closet/tts: edge-tts external synthesis, cached in memory and /tmp.
    "tts": RateRule(30),
    "vote": RateRule(90),
    "write": RateRule(40),
    # GET /api/state: the client reloads after each vote and on live updates, so leave room.
    "read": RateRule(240),
    # Tokens Supabase rejected, per client address: stops a flood of made-up tokens,
    # each of which would otherwise get its own fresh budget above.
    "authfail": RateRule(30),
}
MAX_KEYS = 20_000
UPLOAD_PATHS = {"/api/items", "/api/entries", "/api/profile"}
VOTE_PATHS = {"/api/votes", "/api/critiques"}


def bucket_for(method: str, path: str) -> str | None:
    if method == "GET" and path == "/api/state":
        return "read"
    if method == "GET" and path == "/api/weather":
        return "weather"
    if method == "GET" and path == "/api/closet/tts":
        return "tts"
    if method not in {"POST", "PUT", "PATCH", "DELETE"}:
        return None
    if not path.startswith(("/api/", "/internal/")):
        return None
    if method == "POST" and path == "/api/items/detect":
        return "detect"
    if method == "POST" and path == "/api/items/cutout":
        return "cutout"
    if method == "POST" and (path == "/api/items/tidy-image" or (path.startswith("/api/items/") and path.endswith("/tidy"))):
        return "tidyimage"
    if method == "POST" and path == "/api/coins/webhook":
        return "webhook"
    if method == "POST" and path in UPLOAD_PATHS:
        return "upload"
    if path in VOTE_PATHS:
        return "vote"
    return "write"


@dataclass
class RateLimiter:
    """An in-memory sliding window per caller and bucket.

    Requests count against their bearer token (hashed), or the client address
    without one. Made-up tokens are caught by the per-address ``authfail``
    bucket in ``deps.current_player``. One process serves the app; at most
    ``MAX_KEYS`` callers are kept, least recently seen dropped first.
    """

    rules: dict[str, RateRule] = field(default_factory=lambda: dict(DEFAULT_RULES))
    clock: Callable[[], float] = time.monotonic
    hits: dict[tuple[str, str], deque[float]] = field(default_factory=dict)

    def waiting(self, key: str, bucket: str) -> float:
        """Seconds until ``key`` may use ``bucket`` again, without recording a hit."""
        rule = self.rules[bucket]
        window = self.hits.get((key, bucket))
        now = self.clock()
        if not window:
            return 0.0
        live = [hit for hit in window if hit > now - rule.window]
        return max(0.0, live[0] + rule.window - now) if len(live) >= rule.limit else 0.0

    def check(self, key: str, bucket: str) -> float:
        """Record a hit. Returns 0 when allowed, else seconds until a slot frees."""
        rule = self.rules[bucket]
        limit = rule.limit
        now = self.clock()
        # Re-inserting keeps the dict in least-recently-seen order for _prune.
        window = self.hits.pop((key, bucket), None) or deque()
        self.hits[(key, bucket)] = window
        while window and window[0] <= now - rule.window:
            window.popleft()
        if len(window) >= limit:
            return max(0.0, window[0] + rule.window - now)
        window.append(now)
        if len(self.hits) > MAX_KEYS:
            self._prune(now)
        return 0.0

    def _prune(self, now: float) -> None:
        """Drop idle callers, then the least recently seen, down to 3/4 of the cap so this runs rarely."""
        longest = max(rule.window for rule in self.rules.values())
        for key in [k for k, hits in self.hits.items() if not hits or hits[-1] <= now - longest]:
            del self.hits[key]
        excess = len(self.hits) - MAX_KEYS * 3 // 4
        for key in list(self.hits)[:max(0, excess)]:  # check() re-inserts on use, so first = least recent
            del self.hits[key]


def client_ip(scope: Scope) -> str:
    """The address the platform proxy saw. Render appends to X-Forwarded-For, so the
    right-most entry is the one a client cannot forge (uvicorn's '*' trust takes the left-most).
    shortcut: assumes one proxy hop (Render); behind a second proxy, read the hop it appends."""
    for name, value in scope.get("headers", []):
        if name == b"x-forwarded-for":
            hops = [hop.strip() for hop in value.decode("latin-1").split(",") if hop.strip()]
            if hops:
                return hops[-1]
    client = scope.get("client") or ("unknown", 0)
    return str(client[0])


def caller_key(scope: Scope) -> str:
    for name, value in scope.get("headers", []):
        if name == b"authorization" and value[:7].lower() == b"bearer ":
            return "t:" + hashlib.sha256(value[7:].strip()).hexdigest()
    return f"ip:{client_ip(scope)}"


class RateLimit:
    def __init__(self, app: ASGIApp, limiter: RateLimiter) -> None:
        self.app = app
        self.limiter = limiter

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http":
            bucket = bucket_for(scope["method"], scope["path"])
            if bucket:
                wait = self.limiter.check(caller_key(scope), bucket)
                if wait:
                    retry = str(max(1, math.ceil(wait))).encode()
                    return await _send_json(
                        send, 429, "Too many requests. Wait a moment and try again.", [(b"retry-after", retry)]
                    )
        await self.app(scope, receive, send)
