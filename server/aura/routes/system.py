"""Health check, feature flags and the scheduled-job trigger."""

from __future__ import annotations

import hmac

from fastapi import APIRouter, Depends, Header, HTTPException, Request

from ..config import Settings
from ..deps import get_db, get_gemini, get_settings
from ..jobs import run_tick

router = APIRouter(tags=["system"])


def feature_flags(settings: Settings) -> dict[str, bool]:
    from ..ai.fashionclip import load_encoder
    from ..catalog import get_catalog

    catalog = get_catalog(settings.catalog_dir)
    return {
        "supabase": settings.configured,
        "tidyCheck": settings.has_gemini,
        "tidyImage": settings.has_tidy_ai,
        "coinCheckout": settings.has_coin_checkout,
        "cloudCutout": bool(settings.removebg_api_key),
        "catalog": bool(catalog and len(catalog)),
        "catalogSwap": bool(catalog and len(catalog) and load_encoder(settings.catalog_dir)),
        "fitVerification": settings.has_gemini,
        "entries": settings.has_service_role,
        "themedChallenges": settings.has_service_role and settings.themes_per_week > 0,
    }


@router.get("/api/health")
async def health(settings: Settings = Depends(get_settings)) -> dict:
    """Which features this server has switched on. No secrets."""
    return {"ok": True, "features": feature_flags(settings)}


@router.post("/internal/jobs/tick")
async def jobs_tick(
    request: Request,
    x_aura_job_secret: str | None = Header(default=None),
    settings: Settings = Depends(get_settings),
) -> dict:
    """Run the themed-challenge job. For external schedulers such as GitHub Actions."""
    if not settings.job_secret:
        raise HTTPException(404, "Not found.")
    if not x_aura_job_secret or not hmac.compare_digest(x_aura_job_secret, settings.job_secret):
        raise HTTPException(403, "Wrong job secret.")
    report = await run_tick(get_db(request), settings, get_gemini(request))
    return report.to_json()
