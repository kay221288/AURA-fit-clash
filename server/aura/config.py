"""Settings read from the environment, with optional ``.env`` files.

The server shares the frontend's ``VITE_SUPABASE_*`` values, so one
``.env.local`` file configures both. Server-only secrets (the service-role key
and the Gemini key) never get a ``VITE_`` prefix, because Vite would ship
anything with that prefix to the browser.
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
ENV_FILES = (".env", ".env.local")


def parse_env_file(text: str) -> dict[str, str]:
    """Parse ``KEY=value`` lines. Ignores blanks, comments and ``export``."""
    values: dict[str, str] = {}
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        if line.startswith("export "):
            line = line[len("export ") :]
        key, _, value = line.partition("=")
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        elif " #" in value:
            value = value.split(" #", 1)[0].rstrip()
        if key:
            values[key] = value
    return values


def load_env_files(root: Path = REPO_ROOT) -> None:
    """Load ``.env`` then ``.env.local`` without overriding real env vars."""
    merged: dict[str, str] = {}
    for name in ENV_FILES:
        path = root / name
        if path.is_file():
            merged.update(parse_env_file(path.read_text(encoding="utf-8")))
    for key, value in merged.items():
        os.environ.setdefault(key, value)


def _first(*names: str) -> str:
    for name in names:
        value = os.environ.get(name, "").strip()
        if value:
            return value
    return ""


def _flag(name: str, default: bool) -> bool:
    value = os.environ.get(name)
    if value is None or not value.strip():
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _number(name: str, default: float) -> float:
    try:
        return float(os.environ.get(name, default))
    except ValueError:
        return default


@dataclass(frozen=True)
class Settings:
    supabase_url: str
    anon_key: str
    service_role_key: str = ""
    gemini_api_key: str = ""
    gemini_tidy_api_key: str = ""
    gemini_tidy_model: str = "gemini-2.5-flash-image"
    gemini_model: str = "gemini-flash-latest"
    groq_api_key: str = ""
    groq_model: str = "meta-llama/llama-4-scout-17b-16e-instruct"
    removebg_api_key: str = ""
    polar_access_token: str = ""
    polar_webhook_secret: str = ""
    polar_server: str = "production"
    polar_product_ids: tuple[tuple[str, str], ...] = ()
    public_app_url: str = ""
    bucket: str = "aura-media"
    max_upload_bytes: int = 8 * 1024 * 1024
    signed_url_seconds: int = 3600
    catalog_dir: Path = field(default_factory=lambda: REPO_ROOT / "catalog")
    practice_dir: Path = field(default_factory=lambda: REPO_ROOT / "practice")
    practice_base_url: str = ""
    lessons_dir: Path = field(default_factory=lambda: REPO_ROOT / "lessons")
    static_dir: Path = field(default_factory=lambda: REPO_ROOT / "dist")
    run_jobs: bool = True
    theme_every_seconds: float = 6 * 3600.0
    tidy_match_threshold: float = 0.80
    themes_per_week: int = 1
    job_secret: str = ""
    cors_origins: tuple[str, ...] = ()
    api_docs: bool = False
    # The /about landing page is hidden for now; VITE_LANDING=1 brings it back (the app reads the same flag).
    landing: bool = False

    @property
    def configured(self) -> bool:
        return bool(self.supabase_url and self.anon_key)

    @property
    def has_service_role(self) -> bool:
        return bool(self.service_role_key)

    @property
    def has_gemini(self) -> bool:
        return bool(self.gemini_api_key)

    @property
    def tidy_gemini_key(self) -> str:
        """Server-side Gemini key used for Clean Fit tidy photos (friend's API hook)."""
        return self.gemini_tidy_api_key or self.gemini_api_key

    @property
    def has_tidy_ai(self) -> bool:
        return bool(self.tidy_gemini_key)

    @property
    def has_coin_checkout(self) -> bool:
        return bool(self.polar_access_token and self.polar_product_ids)

    @property
    def polar_api_base(self) -> str:
        if self.polar_server.strip().lower() == "sandbox":
            return "https://sandbox-api.polar.sh"
        return "https://api.polar.sh"

    def polar_product_for(self, pack_id: str) -> str:
        mapping = dict(self.polar_product_ids)
        return mapping.get(pack_id, "")

    def pack_for_polar_product(self, product_id: str) -> str:
        for pack_id, prod_id in self.polar_product_ids:
            if prod_id == product_id:
                return pack_id
        return ""


def settings_from_env() -> Settings:
    origins = tuple(
        origin.strip()
        for origin in os.environ.get("AURA_CORS_ORIGINS", "").split(",")
        if origin.strip()
    )
    catalog = os.environ.get("AURA_CATALOG_DIR")
    practice = os.environ.get("AURA_PRACTICE_DIR")
    lessons = os.environ.get("AURA_LESSONS_DIR")
    static = os.environ.get("AURA_STATIC_DIR")
    return Settings(
        supabase_url=_first("SUPABASE_URL", "VITE_SUPABASE_URL").rstrip("/"),
        anon_key=_first("SUPABASE_ANON_KEY", "VITE_SUPABASE_ANON_KEY"),
        service_role_key=_first("SUPABASE_SERVICE_ROLE_KEY"),
        gemini_api_key=_first("GEMINI_API_KEY", "GOOGLE_API_KEY"),
        gemini_tidy_api_key=_first("GEMINI_TIDY_API_KEY"),
        gemini_tidy_model=_first("GEMINI_TIDY_MODEL") or "gemini-2.5-flash-image",
        gemini_model=_first("GEMINI_MODEL") or "gemini-flash-latest",
        groq_api_key=_first("GROQ_API_KEY"),
        groq_model=_first("GROQ_MODEL") or "meta-llama/llama-4-scout-17b-16e-instruct",
        removebg_api_key=_first("REMOVEBG_API_KEY"),
        polar_access_token=_first("POLAR_ACCESS_TOKEN"),
        polar_webhook_secret=_first("POLAR_WEBHOOK_SECRET"),
        polar_server=_first("POLAR_SERVER").lower() or "production",
        polar_product_ids=tuple(
            (pack_id, value)
            for pack_id, env_name in (
                ("coin-5", "POLAR_PRODUCT_COIN_5"),
                ("coin-15", "POLAR_PRODUCT_COIN_15"),
                ("coin-40", "POLAR_PRODUCT_COIN_40"),
                ("coin-100", "POLAR_PRODUCT_COIN_100"),
            )
            if (value := _first(env_name))
        ),
        public_app_url=_first("PUBLIC_APP_URL").rstrip("/"),
        catalog_dir=Path(catalog) if catalog else REPO_ROOT / "catalog",
        practice_dir=Path(practice) if practice else REPO_ROOT / "practice",
        practice_base_url=_first("AURA_PRACTICE_BASE_URL").rstrip("/"),
        lessons_dir=Path(lessons) if lessons else REPO_ROOT / "lessons",
        static_dir=Path(static) if static else REPO_ROOT / "dist",
        run_jobs=_flag("AURA_RUN_JOBS", True),
        theme_every_seconds=max(60.0, _number("AURA_THEME_SECONDS", 6 * 3600.0)),
        tidy_match_threshold=_number("AURA_TIDY_THRESHOLD", 0.80),
        themes_per_week=max(0, int(_number("AURA_THEMES_PER_WEEK", 1))),
        job_secret=_first("AURA_JOB_SECRET"),
        cors_origins=origins,
        api_docs=_flag("AURA_API_DOCS", False),
        landing=_flag("VITE_LANDING", False),
    )


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    load_env_files()
    return settings_from_env()
