from __future__ import annotations

import json

from aura import landing
from aura.landing import Assets, LOOKS, load_assets, render_page

UUID = "c1d2e3f4-0000-4000-8000-000000000001"


def page(**kw) -> str:
    kw.setdefault("origin", "https://aura.example")
    kw.setdefault("assets", Assets())
    kw.setdefault("challenge", None)
    return render_page(**kw)


def test_page_has_one_h1_and_landmarks():
    html = page()
    assert html.count("<h1") == 1
    for needle in ('<main id="main"', "<header", "<footer", 'lang="en"'):
        assert needle in html


def test_sample_looks_and_alt_text():
    html = page()
    for n in range(1, 7):
        assert f"/tutorial/look-{n}.webp" in html
    assert html.count('alt="Sample look:') == 2
    assert 'class="pick-tag">Sample<' in html
    assert len(LOOKS) == 6


def test_no_invented_reward():
    assert "+1 AURA" not in page()


def test_og_urls_are_absolute():
    html = page()
    assert 'content="https://aura.example/media/og-landing.jpg"' in html
    assert 'content="https://aura.example/about"' in html


def test_challenge_title_is_escaped():
    html = page(challenge={"id": UUID, "title": "<img src=x onerror=alert(1)>"})
    assert "<img src=x" not in html
    assert "&lt;img src=x" in html
    assert f'data-challenge="{UUID}"' in html
    assert 'property="og:title" content="&lt;img src=x' in html
    assert "lp-shared" in html


def test_generic_page_has_no_challenge_hooks():
    html = page()
    assert "data-challenge" not in html
    assert "lp-shared" not in html


def test_dev_assets(tmp_path):
    assert load_assets(tmp_path, dev=True).scripts == ("/@vite/client", "/src/landing/landing.js")


def test_manifest_assets(tmp_path):
    (tmp_path / ".vite").mkdir()
    (tmp_path / ".vite" / "manifest.json").write_text(
        json.dumps({"src/landing/landing.js": {"file": "assets/landing-abc.js", "css": ["assets/landing-def.css"]}})
    )
    assets = load_assets(tmp_path, False)
    assert assets.scripts == ("/assets/landing-abc.js",)
    assert assets.styles == ("/assets/landing-def.css",)
    html = page(assets=assets)
    assert '<script type="module" src="/assets/landing-abc.js"></script>' in html
    assert '<link rel="stylesheet" href="/assets/landing-def.css">' in html


def test_missing_manifest_renders_plain_page(tmp_path):
    assert load_assets(tmp_path, False) == Assets()
    html = page()
    assert "<script" not in html
    assert 'rel="stylesheet" href="/' not in html


def test_shared_label_follows_heading_and_hint():
    html = page(challenge={"id": UUID, "title": "Denim Day"})
    assert html.index("<h1") < html.index("lp-hint") < html.index('class="lp-shared"')


def test_ticker_uses_svg_stars_and_accessible_text():
    html = page()
    assert "☆" not in html
    assert html.count('class="star"') == 3 * 2 * landing.TICKER_REPEATS
    assert html.count('class="rep"') == 2 * landing.TICKER_REPEATS
    assert ">style it, clash it, crown it<" in html
    assert '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 17.5' in html


def test_font_stylesheet_is_linked_from_head():
    html = page()
    head = html[: html.index("</head>")]
    assert 'rel="preconnect" href="https://fonts.gstatic.com" crossorigin' in head
    assert "family=DM+Sans" in head
