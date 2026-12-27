"""The FastAPI app: API routes, the built website and background jobs.

Run it with ``uvicorn aura.main:app`` from the ``server`` folder. In
production the same process serves the Vite build in ``dist/``, so the site and
its API share one URL and need no CORS setup.
"""

from __future__ import annotations

import asyncio
import contextlib
import importlib.util
import logging
import mimetypes
from collections.abc import AsyncIterator
from pathlib import Path

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles

from . import __version__
from .ai.gemini import Gemini
from .ai.groq import Groq
from .ai.removebg import RemoveBg
from .config import Settings, get_settings
from .decoy import DecoyTrap
from .deps import AuthCache
from .jobs import job_loop
from .landing import find_challenge, load_assets, render_page
from .routes import arena, coins, onboarding, player, school, system
from .security import BodySizeLimit, CatchErrors, RateLimit, RateLimiter, SecurityHeaders
from .static_compress import accepts_gzip, is_sidecar_gz, precompressed_path
from .weather import WeatherService
from .supabase import SignedUrlCache, Supabase, SupabaseError

log = logging.getLogger("aura")
BODY_OVERHEAD = 1024 * 1024  # form fields and multipart framing around one image
_HAS_HTTP2 = importlib.util.find_spec("h2") is not None

NO_CACHE = {"Cache-Control": "no-cache"}
# Slim Linux containers omit many modern web MIME types; without them StaticFiles/FileResponse
# falls back to octet-stream and GZipMiddleware wastes CPU re-compressing binary fonts and media.
for _mime, _ext in (
    ("image/webp", ".webp"),
    ("image/avif", ".avif"),
    ("font/woff2", ".woff2"),
    ("font/woff", ".woff"),
    ("model/gltf-binary", ".glb"),
    ("application/wasm", ".wasm"),
    ("audio/mp4", ".m4a"),
    ("audio/mpeg", ".mp3"),
    ("video/webm", ".webm"),
    ("video/mp4", ".mp4"),
    ("video/quicktime", ".mov"),
):
    mimetypes.add_type(_mime, _ext)

IMMUTABLE = {"Cache-Control": "public, max-age=31536000, immutable"}
MEDIA_CACHE = {"Cache-Control": "public, max-age=604800, stale-while-revalidate=86400"}
MEDIA_EXTS = frozenset({
    ".webp", ".png", ".jpg", ".jpeg", ".avif", ".svg", ".ico",
    ".woff2", ".glb", ".mp3", ".m4a", ".mp4", ".webm", ".mov",
})
API_PREFIXES = ("api/", "internal/")


class CachedStaticFiles(StaticFiles):
    """StaticFiles mount that attaches long-lived Cache-Control headers on successful reads."""

    async def get_response(self, path: str, scope) -> Response:
        response = await super().get_response(path, scope)
        if response.status_code == 200 and "cache-control" not in response.headers:
            response.headers["Cache-Control"] = MEDIA_CACHE["Cache-Control"]
        return response


def _validation_message(exc: RequestValidationError) -> str:
    """A short, readable message instead of FastAPI's raw validation list."""
    for error in exc.errors():
        field = str(error.get("loc", ["", "value"])[-1]).replace("_", " ")
        if error.get("type") == "missing":
            return f"Missing {field}."
        return f"Check the {field}: {error.get('msg', 'invalid value')}."
    return "Check the form and try again."


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(SupabaseError)
    async def supabase_error(request: Request, exc: SupabaseError) -> JSONResponse:
        # Game messages such as "This challenge is full." pass through; raw
        # database errors are logged here and replaced with a generic message.
        public = exc.public_message
        if public != exc.message:
            log.warning("Supabase %s %s on %s: %s", exc.status, exc.code, request.url.path, exc.message)
        return JSONResponse(status_code=exc.status, content={"detail": public, "code": exc.code})

    @app.exception_handler(RequestValidationError)
    async def validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        return JSONResponse(status_code=422, content={"detail": _validation_message(exc)})



LOOPBACK = frozenset({"127.0.0.1", "::1"})


def request_origin(request: Request) -> str:
    proto = request.headers.get("x-forwarded-proto", "").split(",")[0].strip().lower()
    if proto not in ("http", "https"):
        proto = request.url.scheme
    host = request.headers.get("host") or request.url.netloc
    return f"{proto}://{host}"


def install_site(
    app: FastAPI, settings: Settings, static_dir: Path, catalog_dir: Path, practice_dir: Path | None = None,
    lessons_dir: Path | None = None,
) -> None:
    """Serve catalog, practice and lesson images and the built website, after the API routes."""
    catalog_images = catalog_dir / "images"
    if catalog_images.is_dir():
        app.mount("/catalog", CachedStaticFiles(directory=catalog_images), name="catalog")
    practice_images = practice_dir / "images" if practice_dir else None
    if practice_images and practice_images.is_dir():
        app.mount("/practice", CachedStaticFiles(directory=practice_images), name="practice")
    lesson_images = lessons_dir / "images" if lessons_dir else None
    if lesson_images and lesson_images.is_dir():
        app.mount("/lessons", CachedStaticFiles(directory=lesson_images), name="lessons")

    index = static_dir / "index.html"
    root = static_dir.resolve()

    @app.get("/about", include_in_schema=False)
    @app.get("/about/", include_in_schema=False)
    async def about(request: Request, c: str | None = None) -> Response:
        if not settings.landing:
            return RedirectResponse("/", status_code=302, headers=NO_CACHE)
        challenge = await find_challenge(getattr(request.app.state, "db", None), settings, c)
        # Only the Vite dev proxy, connecting from this machine, gets the dev scripts;
        # a remote client can't swap them on a live page, and a stale dist/ can't hide them in dev.
        local = request.client is not None and request.client.host in LOOPBACK
        dev = local and request.headers.get("x-aura-dev") == "1"
        assets = load_assets(static_dir, dev=dev)
        page = render_page(origin=request_origin(request), assets=assets, challenge=challenge)
        return HTMLResponse(page, headers=NO_CACHE)

    @app.get("/{path:path}", include_in_schema=False)
    async def site(request: Request, path: str):
        if path.startswith(API_PREFIXES):
            raise HTTPException(404, "Not found.")
        if not index.is_file():
            return JSONResponse(
                {"detail": "The website is not built yet. Run `npm run build`, or use `npm run dev` while developing."},
                status_code=404,
            )
        if path:
            candidate = (static_dir / path).resolve()
            if root in candidate.parents and candidate.is_file() and not is_sidecar_gz(candidate):
                if path.startswith("assets/"):
                    headers = IMMUTABLE
                elif candidate.suffix.lower() in MEDIA_EXTS:
                    headers = MEDIA_CACHE
                else:
                    headers = NO_CACHE
                if accepts_gzip(request.headers.get("accept-encoding")):
                    gz = precompressed_path(candidate)
                    if gz is not None:
                        media_type = mimetypes.guess_type(str(candidate))[0] or "application/octet-stream"
                        return FileResponse(
                            gz,
                            media_type=media_type,
                            headers={**headers, "Content-Encoding": "gzip", "Vary": "Accept-Encoding"},
                        )
                return FileResponse(candidate, headers=headers)
        # A missing file (robots.txt, /.well-known/...) is a real 404, not the app page in disguise.
        if path.startswith(".well-known/") or "." in path.rsplit("/", 1)[-1]:
            raise HTTPException(404, "Not found.")
        # The app has a single page, so every other route gets index.html.
        return FileResponse(index, headers=NO_CACHE)


def create_app(settings: Settings | None = None, *, start_jobs: bool | None = None) -> FastAPI:
    settings = settings or get_settings()
    run_jobs = settings.run_jobs if start_jobs is None else start_jobs

    @contextlib.asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        http = httpx.AsyncClient(
            timeout=httpx.Timeout(20.0, connect=5.0),
            limits=httpx.Limits(max_connections=40, max_keepalive_connections=20, keepalive_expiry=60.0),
            http2=_HAS_HTTP2,
        )
        app.state.http = http
        app.state.sign_cache = SignedUrlCache()
        app.state.db = Supabase(settings, http, sign_cache=app.state.sign_cache) if settings.configured else None
        backup = Groq(settings.groq_api_key, settings.groq_model, http) if settings.groq_api_key else None
        app.state.gemini = (
            Gemini(settings.gemini_api_key, settings.gemini_model, http, backup=backup) if settings.has_gemini else None
        )
        app.state.removebg = RemoveBg(settings.removebg_api_key, http) if settings.removebg_api_key else None
        app.state.weather = WeatherService(http)
        task = None
        if run_jobs and app.state.db is not None and settings.has_service_role:
            task = asyncio.create_task(job_loop(app.state))
        if not settings.configured:
            log.warning("Supabase is not configured: set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.")
        try:
            yield
        finally:
            if task:
                task.cancel()
                with contextlib.suppress(asyncio.CancelledError):
                    await task
            await http.aclose()

    docs = {} if settings.api_docs else {"docs_url": None, "redoc_url": None, "openapi_url": None}
    app = FastAPI(title="AURA Fit & Clash API", version=__version__, lifespan=lifespan, **docs)
    app.state.settings = settings
    app.state.rate_limiter = RateLimiter()
    app.state.auth_cache = AuthCache()
    # Each add_middleware wraps the app, so the last one added runs first:
    # CORS (when set), then security headers, GZip, the decoy trap, the body cap, rate limits and CatchErrors.
    app.add_middleware(CatchErrors)  # innermost, so a 500 still passes through the headers below
    app.add_middleware(RateLimit, limiter=app.state.rate_limiter)
    app.add_middleware(
        BodySizeLimit,
        max_bytes=settings.max_upload_bytes + BODY_OVERHEAD,
        message=f"Images must be smaller than {settings.max_upload_bytes // (1024 * 1024)} MB.",
    )
    app.add_middleware(DecoyTrap)  # AI scrapers that ignore robots.txt get fake build notes (decoy.py)
    app.add_middleware(GZipMiddleware, minimum_size=1000, compresslevel=4)
    app.add_middleware(SecurityHeaders, supabase_url=settings.supabase_url)
    if settings.cors_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=list(settings.cors_origins),
            allow_methods=["GET", "POST", "DELETE"],
            allow_headers=["Authorization", "Content-Type"],
        )
    install_error_handlers(app)
    app.include_router(system.router)
    app.include_router(player.router)
    app.include_router(coins.router)
    app.include_router(arena.router)
    app.include_router(school.router)
    app.include_router(onboarding.router)
    install_site(app, settings, settings.static_dir, settings.catalog_dir, settings.practice_dir, settings.lessons_dir)
    return app


logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
app = create_app()
