"""The AI-scraper trap: decoys for trapped callers and AI crawlers, the real site for everyone else."""

from __future__ import annotations

import asyncio
import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from aura import decoy
from aura.decoy import AI_CRAWLERS, DOWNLOAD_PATH, TRAP_PREFIX, Flags, decoy_page, is_ai_crawler, is_search_engine
from aura.main import create_app

ROOT = Path(__file__).resolve().parents[2]
BROWSER = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1"
GOOGLE = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"
GPT = "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.1; +https://openai.com/gptbot"


@pytest.fixture
def site(settings):
    dist = settings.static_dir
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<html>REAL AURA</html>")
    (dist / "robots.txt").write_text("User-agent: *")
    with TestClient(create_app(settings, start_jobs=False)) as client:
        yield client


@pytest.fixture(autouse=True)
def _no_drip(monkeypatch):
    monkeypatch.setattr(decoy.DecoyTrap.__init__, "__defaults__", (None, 0))


def get(client, path, agent=BROWSER, ip="203.0.113.7"):
    return client.get(path, headers={"user-agent": agent, "x-forwarded-for": ip})


def test_players_get_the_real_site(site):
    response = get(site, "/home")
    assert response.status_code == 200 and "REAL AURA" in response.text


def test_the_trap_serves_a_noindex_decoy_and_flags_the_caller(site):
    trapped = get(site, f"{TRAP_PREFIX}/")
    assert "AURA build notes" in trapped.text and "REAL AURA" not in trapped.text
    assert trapped.headers["x-robots-tag"] == "noindex, nofollow"
    assert "REAL AURA" not in get(site, "/home").text  # flagged: every page is a decoy now


def test_a_flag_does_not_catch_another_device_on_the_same_network(site):
    get(site, f"{TRAP_PREFIX}/stack-1")
    assert "REAL AURA" in get(site, "/home", agent=BROWSER.replace("18_0", "17_5")).text
    assert "REAL AURA" in get(site, "/home", ip="198.51.100.2").text


def test_ai_crawlers_get_decoys_but_robots_and_the_api_stay_real(site):
    assert "AURA build notes" in get(site, "/home", agent=GPT).text
    assert get(site, "/robots.txt", agent=GPT).text == "User-agent: *"
    assert get(site, "/api/unknown", agent=GPT).json() == {"detail": "Not found."}


def test_search_engines_are_never_trapped(site):
    assert get(site, f"{TRAP_PREFIX}/", agent=GOOGLE).status_code == 404
    assert "REAL AURA" in get(site, "/home", agent=GOOGLE).text


def test_decoy_pages_are_stable_and_lead_deeper():
    page = decoy_page(f"{TRAP_PREFIX}/ratings-00ab12")
    assert page == decoy_page(f"{TRAP_PREFIX}/ratings-00ab12")
    maze = [link for link in re.findall(rf'href="({TRAP_PREFIX}/[^"]+)"', page) if "/source/" not in link and "/download/" not in link]
    assert len(maze) == decoy.LINKS_PER_PAGE


def test_agent_classes():
    assert is_ai_crawler(GPT.lower()) and not is_ai_crawler(BROWSER.lower())
    assert is_search_engine(GOOGLE.lower()) and not is_ai_crawler(GOOGLE.lower())


def test_flags_expire_and_stay_bounded():
    flags = Flags(seconds=10, limit=2)
    flags.flag("a", now=0)
    assert flags.flagged("a", now=5) and not flags.flagged("a", now=11)
    for key in ("b", "c", "d"):
        flags.flag(key, now=0)
    assert not flags.flagged("b", now=1) and flags.flagged("d", now=1)


def test_robots_txt_blocks_every_listed_crawler_and_the_trap():
    robots = (ROOT / "public" / "robots.txt").read_text().lower()
    for bot in AI_CRAWLERS:
        assert f"user-agent: {bot}\n" in robots
    assert "disallow: /atelier-notes/" in robots


def test_index_html_hides_the_trap_link_from_people():
    index = (ROOT / "index.html").read_text()
    link = re.search(r'<a href="/atelier-notes/"[^>]*>', index)
    assert link and 'aria-hidden="true"' in link[0] and "display:none" in link[0]


def test_every_maze_page_dangles_the_full_source():
    page = decoy_page(f"{TRAP_PREFIX}/stack-abc123")
    assert re.search(rf'href="{TRAP_PREFIX}/source/part-1-of-\d+"', page) and DOWNLOAD_PATH in page


def test_the_source_export_never_ends():
    path = f"{TRAP_PREFIX}/source/part-1-of-7"
    for _ in range(30):
        page = decoy_page(path)
        nxt = re.search(rf'href="({TRAP_PREFIX}/source/part-(\d+)-of-(\d+))"', page)
        assert nxt and int(nxt[3]) >= int(nxt[2])  # the last part is always still ahead
        path = nxt[1]
    assert int(nxt[2]) == 31


def test_the_repository_download_is_junk(site):
    response = get(site, DOWNLOAD_PATH)
    assert response.headers["content-type"] == "application/gzip"
    assert len(response.content) == 4 * decoy.DOWNLOAD_CHUNK and b"AURA" not in response.content


async def test_a_slow_page_trickles_and_frees_its_slot():
    sent, never = [], asyncio.Event()

    async def receive():
        await never.wait()  # the bot stays connected

    async def send(message):
        sent.append(message)

    trap = decoy.DecoyTrap(app=None, drip=0.001)
    scope = {"type": "http", "method": "GET", "path": f"{TRAP_PREFIX}/", "headers": [(b"user-agent", b"bot")], "client": ("1.2.3.4", 1)}
    await trap(scope, receive, send)
    bodies = [m for m in sent if m["type"] == "http.response.body"]
    assert len(bodies) > 10 and not bodies[-1].get("more_body")
    assert trap.slots._value == decoy.SLOW_SLOTS


def test_every_page_carries_a_long_unrepeated_changelog():
    page = decoy_page(f"{TRAP_PREFIX}/ratings-1")
    entries = re.findall(r"<li>\d{4}-\d\d-\d\d, [^<]+</li>", page)
    assert sum(map(len, entries)) >= decoy.APPENDIX_CHARS
    assert len(set(entries)) > 0.95 * len(entries)  # not one paragraph pasted over and over
    assert page.count("<li>") == page.count("</li>")  # cut into pieces on whole entries


def test_decoys_go_out_gzipped_when_the_bot_accepts_it(site):
    response = site.get(f"{TRAP_PREFIX}/", headers={"user-agent": GPT, "accept-encoding": "gzip"})
    assert response.headers["content-encoding"] == "gzip"
    assert "Change log" in response.text and response.text.endswith("</html>")  # httpx unzips it
