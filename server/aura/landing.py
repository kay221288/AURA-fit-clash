"""Public /about landing page: renders the marketing page as an HTML string.

The CSS and JS (src/landing/) hook onto the class names, ids and data
attributes below, so treat the markup as a contract.
"""
from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from functools import lru_cache
from html import escape
from pathlib import Path
from uuid import UUID

from .config import Settings
from .state import challenge_title
from .supabase import Supabase

log = logging.getLogger(__name__)
CHALLENGE_TABLE = "clashes"
ENTRY = "src/landing/landing.js"
# Linked from the head (not @import in CSS) so the font request starts with the page.
FONT_CSS = "https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&display=swap"
THEME_COLOR = "#5e0b24"
SITE = "AURA Fit & Clash"
DESCRIPTION = "Two looks, one vote. Snap your clothes, build a look, win the vote."


@dataclass(frozen=True)
class Look:
    src: str
    alt: str


LOOKS: tuple[Look, ...] = tuple(
    Look(f"/tutorial/look-{n}.webp", f"Sample look: {alt}")
    for n, alt in enumerate(
        (
            "black cardigan over a white collar, wide black trousers, black shoulder bag",
            "red peplum top, wide dark jeans, pointed black heels",
            "burgundy sweater over a striped shirt, cream pleated trousers",
            "navy knit over a blue shirt, wide grey trousers, striped tote",
            "burgundy leather jacket, black pleated mini skirt, buckled knee boots",
            "navy pinstripe tie-side top, wide cream trousers, white bag",
        ),
        start=1,
    )
)
PAIRS = ((0, 1), (2, 3), (4, 5))

# One 2x2 lead tile plus eight squares fills whole rows at both 3 and 6 columns.
# It opens on images the duel never shows; the opening pair's looks sit last or not at all.
MOSAIC = (
    "/media/hero.webp",
    "/media/hero-inset.webp",
    *(look.src for look in LOOKS[2:]),
    "/media/bolt.webp",
    LOOKS[1].src,
    "/media/hat.webp",
)
TICKER_WORDS = ("style it", "clash it", "crown it")
TICKER_TEXT = ", ".join(TICKER_WORDS)
STAR = (
    '<svg class="star" viewBox="0 0 24 24" aria-hidden="true">'
    '<path d="M12 0 14.6 9.4 24 12l-9.4 2.6L12 24l-2.6-9.4L0 12l9.4-2.6L12 0Z"/></svg>'
)
CROWN = (
    '<svg viewBox="0 0 24 24" aria-hidden="true">'
    '<path d="M3.5 17.5 2.5 7l5.3 4.4L12 4.5l4.2 6.9L21.5 7l-1 10.5h-17Z"/>'
    '<path d="M3.5 20.5h17"/></svg>'
)


@dataclass(frozen=True)
class Assets:
    scripts: tuple[str, ...] = ()
    styles: tuple[str, ...] = ()


def load_assets(static_dir: Path, dev: bool) -> Assets:
    """Vite dev-server URLs, or the built files named in the manifest."""
    if dev:
        return Assets(scripts=("/@vite/client", "/" + ENTRY))
    manifest = static_dir / ".vite" / "manifest.json"
    try:
        return _read_manifest(manifest, manifest.stat().st_mtime_ns)
    except OSError:
        return Assets()


@lru_cache(maxsize=8)
def _read_manifest(manifest: Path, mtime_ns: int) -> Assets:
    """Cached per file version, so a rebuild is picked up without re-reading on every request."""
    try:
        entry = json.loads(manifest.read_text())[ENTRY]
        return Assets(
            scripts=("/" + entry["file"],),
            styles=tuple("/" + css for css in entry.get("css", ())),
        )
    except (OSError, ValueError, KeyError, TypeError):
        return Assets()


async def find_challenge(db: Supabase | None, settings: Settings, raw_id: str | None) -> dict | None:
    """The shared challenge's id and title, or None; a lookup never breaks the page."""
    if db is None or not settings.has_service_role or not raw_id:
        return None
    try:
        challenge_id = str(UUID(raw_id))
        rows = await db.select(
            CHALLENGE_TABLE, settings.service_role_key, "id,title,theme,challenge_type", {"id": challenge_id}
        )
        title = challenge_title(rows[0]) if rows else None
        if isinstance(title, str) and title.strip():
            return {"id": challenge_id, "title": title}
    except Exception as error:
        log.warning("Shared challenge lookup failed: %s", error)
    return None


def _e(value: object) -> str:
    return escape(str(value), quote=True)


def _head(origin: str, assets: Assets, title: str | None, url: str) -> str:
    og_title = f"{title} · {SITE}" if title else f"Which look wins? · {SITE}"
    first = [LOOKS[i] for i in PAIRS[0]]
    meta = {
        "description": DESCRIPTION,
        "theme-color": THEME_COLOR,
        "twitter:card": "summary_large_image",
    }
    og = {
        "og:type": "website",
        "og:title": og_title,
        "og:description": DESCRIPTION,
        "og:url": url,
        "og:image": f"{origin}/media/og-landing.jpg",
        "og:image:width": "1200",
        "og:image:height": "630",
    }
    lines = [
        '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        f"<title>{_e(SITE)}: Which look wins?</title>",
        *(f'<meta name="{k}" content="{_e(v)}">' for k, v in meta.items()),
        *(f'<meta property="{k}" content="{_e(v)}">' for k, v in og.items()),
        '<link rel="icon" href="/favicon.png" type="image/png" sizes="192x192">',
        '<link rel="apple-touch-icon" href="/apple-touch-icon.png">',
        '<link rel="preconnect" href="https://fonts.googleapis.com">',
        '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>',
        f'<link rel="stylesheet" href="{_e(FONT_CSS)}">',
        '<link rel="preload" href="/fonts/playfair-display.woff2" as="font" type="font/woff2" crossorigin>',
        *(f'<link rel="preload" href="{_e(look.src)}" as="image" fetchpriority="high">' for look in first),
        *(f'<link rel="stylesheet" href="{_e(href)}">' for href in assets.styles),
        *(f'<script type="module" src="{_e(src)}"></script>' for src in assets.scripts),
    ]
    return "<head>\n" + "\n".join(lines) + "\n</head>"


def _pick(side: str, look: Look) -> str:
    return (
        f'<button class="pick" type="button" aria-pressed="false" data-side="{side}">'
        f'<img src="{_e(look.src)}" alt="{_e(look.alt)}" width="600" height="800">'
        '<span class="pick-tag">Sample</span>'
        f'<span class="pick-crown" aria-hidden="true">{CROWN}</span></button>'
    )


def _hero(title: str | None) -> str:
    shared = f'<p class="lp-shared">Shared with you: {_e(title)}</p>' if title else ""
    pairs = json.dumps(PAIRS, separators=(",", ":"))
    looks = json.dumps([{"src": x.src, "alt": x.alt} for x in LOOKS], separators=(",", ":"))
    a, b = (LOOKS[i] for i in PAIRS[0])
    return (
        '<section class="lp-hero">'
        "<h1>Which look wins?</h1>"
        f'<p class="lp-hint">Tap your pick.</p>{shared}'
        f'<div class="lp-duel" data-pairs=\'{_e(pairs)}\'>{_pick("a", a)}{_pick("b", b)}</div>'
        f'<template id="lp-looks" data-looks="{_e(looks)}"></template>'
        '<p class="lp-result" aria-live="polite"></p>'
        '<a class="lp-cta" href="/home" hidden>Start playing</a>'
        '<button class="lp-again" type="button" hidden>Again</button>'
        "</section>"
    )


# Each half of the loop repeats the phrase so it outruns the widest screen.
TICKER_REPEATS = 3


def _ticker() -> str:
    phrase = '<span class="rep">' + "".join(f"{word}{STAR}" for word in TICKER_WORDS) + "</span>"
    copy = phrase * TICKER_REPEATS
    return (
        '<section class="lp-ticker">'
        '<button class="ticker-toggle" type="button" aria-pressed="false">Pause</button>'
        f'<div class="ticker-track"><span><span class="sr-only">{TICKER_TEXT}</span>'
        f'<span aria-hidden="true">{copy}</span></span><span aria-hidden="true">{copy}</span></div>'
        "</section>"
    )


def _body_sections() -> str:
    mosaic = "".join(f'<li><img src="{_e(src)}" alt="" loading="lazy"></li>' for src in MOSAIC)
    return (
        '<section class="lp-loop"><p>Snap your clothes. Build a look. Win the vote.</p>'
        '<p class="lp-trust">Your clothes only. You choose what\'s posted.</p></section>'
        f'<section class="lp-mosaic"><ul>{mosaic}</ul></section>'
        '<section class="lp-manifesto"><p>Your closet. Your call. Their vote.</p></section>'
        '<section class="lp-final"><a class="lp-cta" href="/home">Start playing</a>'
        '<a href="/home?auth=login">Sign in</a></section>'
    )


def render_page(*, origin: str, assets: Assets, challenge: dict | None) -> str:
    """The full HTML document; `challenge` ({id, title}) personalises a shared link."""
    title = challenge["title"] if challenge else None
    base = origin.rstrip("/")
    url = f"{base}/about?c={challenge['id']}" if challenge else f"{base}/about"
    attr = f' data-challenge="{_e(challenge["id"])}"' if challenge else ""
    return (
        '<!doctype html>\n<html lang="en">\n'
        f"{_head(base, assets, title, url)}\n"
        f'<body class="landing"{attr}>\n'
        '<a class="skip" href="#main">Skip to content</a>\n'
        '<header class="lp-header"><span class="lp-wordmark">[ AURA <span class="lp-long">FIT &amp; CLASH </span>]</span>'
        '<a href="/home?auth=login">Sign in</a>'
        '<a class="lp-pill" href="/home">Start playing</a></header>\n'
        f'<main id="main">{_hero(title)}{_ticker()}{_body_sections()}</main>\n'
        '<footer>Photos: <a href="/media/CREDITS.md">Pexels</a></footer>\n'
        '<div class="lp-sticky" hidden><a href="/home">Start playing</a></div>\n'
        "</body>\n</html>\n"
    )
