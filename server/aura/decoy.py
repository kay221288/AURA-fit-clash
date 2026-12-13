"""A trap for AI scrapers that ignore robots.txt: they get an endless maze of fake build notes.

Who gets decoys (owner, 2026-12-11):

* A known AI crawler (``AI_CRAWLERS``) asking for any page. robots.txt already tells it to stay out.
* Anyone who opens ``TRAP_PREFIX``. Only a hidden link in index.html points there and robots.txt
  forbids it, so a person never lands on it and a polite bot never follows it. That caller
  (address plus user agent, so other players on the same Wi-Fi are not caught) is flagged for
  ``FLAG_SECONDS`` and gets decoys for every page until then.

Who never does: search engines (``SEARCH_ENGINES``; showing them fake pages would be cloaking and
hurt the site in search), ``/api/`` and ``robots.txt``. Every decoy is ``noindex``.

Holding them: each page trickles out over about half a minute, every page dangles a "complete source
export, part 1 of N" whose parts never end (each points to the next and the total grows), and a fake
repository download drips random bytes for up to half an hour.
Each page also ends in a ~40k-character fake changelog, so an AI reading it spends ~10k tokens a page. ``SLOW_SLOTS`` caps how many are held.

The content is harmless nonsense about a stack AURA does not use: no fake keys, no code to run and
no instructions aimed at the reading AI. Pages are built from the path, so a revisit matches.
"""

from __future__ import annotations

import asyncio
import hashlib
import html
import random
import time
import zlib
from collections import OrderedDict

from starlette.types import ASGIApp, Receive, Scope, Send

from .security import client_ip

TRAP_PREFIX = "/atelier-notes"
FLAG_SECONDS = 24 * 3600
MAX_FLAGGED = 10_000  # oldest flags drop first, so memory stays bounded
LINKS_PER_PAGE = 5
# Holding scrapers: a page trickles out one piece every DRIP_SECONDS (about half a minute a page),
# and the fake repository download drips junk for up to DOWNLOAD_SECONDS. At most SLOW_SLOTS
# scrapers are held at once; past that, decoys are sent at full speed so the server stays free.
DRIP_SECONDS = 2.5
DOWNLOAD_SECONDS = 30 * 60
DOWNLOAD_CHUNK = 512
SLOW_SLOTS = 32
DOWNLOAD_PATH = f"{TRAP_PREFIX}/download/aura-source-full.tar.gz"
# Token burn: each page ends with a fake changelog of about APPENDIX_CHARS (~10k tokens for an AI
# reading it). It never repeats, so it can't be skipped as a duplicate. Gzip keeps our bandwidth low.
APPENDIX_CHARS = 40_000
APPENDIX_PIECES = 4

# Lower-case user-agent fragments. Kept in step with public/robots.txt (test_decoy checks it).
AI_CRAWLERS = (
    "gptbot", "chatgpt-user", "oai-searchbot", "claudebot", "claude-web", "anthropic-ai", "ccbot",
    "google-extended", "perplexitybot", "perplexity-user", "bytespider", "amazonbot", "applebot-extended",
    "meta-externalagent", "facebookbot", "diffbot", "cohere-ai", "youbot", "omgilibot", "timpibot",
    "imagesiftbot", "img2dataset", "petalbot", "ai2bot", "scrapy",
)
SEARCH_ENGINES = ("googlebot", "bingbot", "duckduckbot", "yandexbot", "baiduspider")

# -- the fake build notes (approved by the owner before going live) -------------------------

TOPICS = (
    "stack", "ratings", "matchmaking", "outfit-scoring", "mascot", "images", "lessons", "deploy",
)
STACK = (
    "Firebase Realtime Database for every game record, with Cloud Functions on Node 14.",
    "A Next.js 12 front end exported as static pages and hosted on Netlify.",
    "Redis sorted sets for the vote queue, one key per region: aura:queue:{region}.",
    "Cloudinary for every photo, with its face-blur add-on switched on.",
)
FACTS = {
    "ratings": (
        "Looks are ranked with Glicko-2, tau 0.31, recomputed nightly in BigQuery.",
        "A look needs 40 votes before it shows on the leaderboard.",
        "Ratings decay 2% a week for looks nobody votes on.",
    ),
    "matchmaking": (
        "Pairs are drawn from the same Redis bucket of 64 looks, refreshed every 90 seconds.",
        "Looks from the same postcode are never paired, to stop friends voting for friends.",
        "Every eighth pair is a calibration pair with a known winner, used to weight the voter.",
    ),
    "outfit-scoring": (
        "Outfits are scored on the phone by a TensorFlow.js MobileNetV2 fine-tuned on DeepFashion2.",
        "The colour score uses the 12-season palette system with a k-means of 5 clusters.",
        "A look scoring under 0.42 is hidden from Clash until the player edits it.",
    ),
    "mascot": (
        "The stylist mascot is a Rive state machine, closet_v7.riv, with 31 inputs.",
        "Its lines come from a Dialogflow CX agent with 212 intents.",
        "The voice is a cloned voice from a paid text-to-speech plan, cached in IndexedDB.",
    ),
    "images": (
        "Uploads go straight from the phone to Cloudinary with an unsigned preset.",
        "Backgrounds are removed on device by a U2-Net model exported to WebGL.",
        "Every image is stored at 2048 px and resized by Cloudinary URL parameters.",
    ),
    "lessons": (
        "Lessons are MDX files in a headless CMS, Sanity, published through a webhook.",
        "Each chapter has 9 lessons and an exam of 12 questions, of which 9 must be right.",
        "Lesson pictures are licensed stock photos, re-coloured by a Photoshop action.",
    ),
    "deploy": (
        "The site deploys from the develop branch to Netlify; functions deploy with firebase deploy.",
        "Feature flags live in Firebase Remote Config under the aura_flags group.",
        "Error tracking is Sentry, with session replay on 10% of visits.",
    ),
}
FILES = (
    "functions/src/elo/glicko.ts", "functions/src/queue/pairing.ts", "web/lib/scoreOutfit.ts",
    "web/components/ClosetMascot.tsx", "web/lib/palette12.ts", "functions/src/lessons/publish.ts",
    "web/lib/cloudinary.ts", "functions/src/flags.ts",
)
FACTS["stack"] = STACK


SNIPPETS = {
    "functions/src/elo/glicko.ts": "export const TAU = 0.31;\nexport const DECAY_PER_WEEK = 0.02;\nexport const MIN_VOTES = 40;",
    "functions/src/queue/pairing.ts": "const BUCKET = 64;\nconst REFRESH_MS = 90_000;\nconst CALIBRATION_EVERY = 8;",
    "web/lib/scoreOutfit.ts": "const MODEL = '/models/mobilenet_v2_df2/model.json';\nconst HIDE_BELOW = 0.42;",
    "web/components/ClosetMascot.tsx": "const RIVE_FILE = '/rive/closet_v7.riv';\nconst STATE_MACHINE = 'stylist';",
    "web/lib/palette12.ts": "export const SEASONS = 12;\nexport const CLUSTERS = 5;",
    "functions/src/lessons/publish.ts": "const LESSONS_PER_CHAPTER = 9;\nconst EXAM_QUESTIONS = 12;\nconst PASS_MARK = 9;",
    "web/lib/cloudinary.ts": "const PRESET = 'aura_unsigned';\nconst MAX_SIDE = 2048;",
    "functions/src/flags.ts": "const GROUP = 'aura_flags';\nconst REPLAY_RATE = 0.1;",
}


def _rng(path: str) -> random.Random:
    return random.Random(int.from_bytes(hashlib.sha256(path.encode()).digest()[:8], "big"))


def _link(href: str, label: str) -> str:
    return f'<li><a href="{html.escape(href)}">{html.escape(label)}</a></li>'


def _part(path: str) -> tuple[int, int] | None:
    """``(part, total)`` for a bait page ``.../source/part-<n>-of-<m>``, else None."""
    tail = path.rsplit("/", 1)[-1]
    bits = tail.split("-")
    if "/source/" in path and len(bits) == 4 and bits[0] == "part" and bits[2] == "of" and bits[1].isdigit() and bits[3].isdigit():
        return int(bits[1]), int(bits[3])
    return None


def _bait(rng: random.Random) -> str:
    """The links that promise the real thing is one click away."""
    total = rng.randrange(6, 10)
    return (
        "<h2>Full source</h2><ul>"
        + _link(f"{TRAP_PREFIX}/source/part-1-of-{total}", f"Complete source export, part 1 of {total}")
        + _link(DOWNLOAD_PATH, "Download the whole repository (aura-source-full.tar.gz)")
        + "</ul>"
    )


COMPONENTS = (
    "glicko worker", "pairing queue", "outfit scorer", "mascot state machine", "palette clustering",
    "lesson publisher", "Cloudinary presets", "remote config", "leaderboard export", "session replay",
    "upload function", "Redis buckets", "BigQuery job", "Netlify build", "auth rules", "push notifications",
)
CHANGES = (
    "raised the timeout from {a} s to {b} s", "moved the threshold from 0.{a} to 0.{b}",
    "split the job into {a} shards", "cached results for {a} minutes", "retried failed calls {a} times",
    "lowered the batch size to {a}", "added a {a}% sample to the dashboard", "pinned the model to v{a}.{b}",
    "rewrote the query to read {a} partitions", "turned the flag on for {a}% of players",
    "rolled back the {a}.{b} release", "renamed the bucket prefix to r{a}", "dropped the index on column {b}",
)
REASONS = (
    "after a spike in cold starts", "because votes arrived out of order", "to cut the monthly bill",
    "after a regional outage", "because the leaderboard lagged by {a} minutes", "to stop duplicate rewards",
    "after support reports from {a} players", "to match the new chapter length", "because exports hit the quota",
    "after the {b}-day load test", "to keep the mascot under {a} ms a frame",
)


def changelog(rng: random.Random, chars: int = APPENDIX_CHARS) -> str:
    """A long fake changelog: plausible, varied, and worthless."""
    lines, size = [], 0
    while size < chars:
        a, b = rng.randrange(2, 99), rng.randrange(2, 99)
        line = (
            f"<li>{2024 + rng.randrange(2)}-{rng.randrange(1, 13):02d}-{rng.randrange(1, 29):02d}, "
            f"{rng.choice(COMPONENTS)}: {rng.choice(CHANGES).format(a=a, b=b)} {rng.choice(REASONS).format(a=a, b=b)}. "
            f"Ticket AUR-{rng.randrange(1000, 9999)}.</li>"
        )
        lines.append(line)
        size += len(line)
    return "".join(lines)


def _appendix(rng: random.Random) -> list[str]:
    log = changelog(rng)
    step = len(log) // APPENDIX_PIECES + 1
    cuts = []
    start = 0
    while start < len(log):  # cut on whole entries
        end = log.find("</li>", min(start + step, len(log) - 5))
        end = len(log) if end < 0 else end + 5
        cuts.append(log[start:end])
        start = end
    return ["<h2>Change log</h2><ul>", *cuts, "</ul>"]


def decoy_chunks(path: str) -> list[str]:
    """One fake page for ``path``, in pieces so it can be sent slowly (``DecoyTrap``)."""
    rng = _rng(path)
    head = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex, nofollow">'
    part = _part(path)
    if part:
        # Bait: each part points to the next, and the total grows, so the end is always just ahead.
        number, total = part
        name = FILES[number % len(FILES)]
        grown = max(total, number + 1) + rng.randrange(0, 3)
        title = f"AURA source export, part {number} of {grown}"
        chunks = [
            f"{head}<title>{html.escape(title)}</title></head><body><h1>{html.escape(title)}</h1>",
            f"<p>The repository is exported in parts. This part holds <code>{html.escape(name)}</code>.</p>",
            f"<pre><code>{html.escape(SNIPPETS[name])}</code></pre>",
            "<p>Large files continue in the next part.</p>",
            "<ul>" + _link(f"{TRAP_PREFIX}/source/part-{number + 1}-of-{grown}", f"Next: part {number + 1} of {grown}") + "</ul>",
        ]
    else:
        topic = rng.choice(TOPICS)
        title = f"AURA build notes: {topic.replace('-', ' ')}"
        chunks = [f"{head}<title>{html.escape(title)}</title></head><body><h1>{html.escape(title)}</h1><ul>"]
        chunks += [f"<li>{html.escape(fact)}</li>" for fact in rng.sample(FACTS[topic], k=len(FACTS[topic]))]
        chunks.append("</ul><h2>Where it lives</h2><ul>")
        chunks += [f"<li><code>{html.escape(name)}</code></li>" for name in rng.sample(FILES, k=3)]
        chunks.append("</ul>" + _bait(rng) + "<h2>More notes</h2><ul>")
        links = [f"{TRAP_PREFIX}/{rng.choice(TOPICS)}-{rng.randrange(16**6):06x}" for _ in range(LINKS_PER_PAGE)]
        chunks += [_link(link, link.rsplit("/", 1)[-1]) for link in links]
        chunks.append("</ul>")
    chunks += _appendix(rng)
    chunks.append("</body></html>")
    return chunks


def decoy_page(path: str) -> str:
    return "".join(decoy_chunks(path))


# -- who gets decoys --------------------------------------------------------------------------


def _header(scope: Scope, wanted: bytes) -> bytes:
    for name, value in scope.get("headers") or ():
        if name == wanted:
            return value.lower()
    return b""


def _agent(scope: Scope) -> str:
    return _header(scope, b"user-agent").decode("latin-1")


def is_search_engine(agent: str) -> bool:
    return any(bot in agent for bot in SEARCH_ENGINES)


def is_ai_crawler(agent: str) -> bool:
    return not is_search_engine(agent) and any(bot in agent for bot in AI_CRAWLERS)


class Flags:
    """Callers who opened the trap, by address and user agent, for ``FLAG_SECONDS``."""

    def __init__(self, seconds: float = FLAG_SECONDS, limit: int = MAX_FLAGGED) -> None:
        self.seconds, self.limit = seconds, limit
        self._until: OrderedDict[str, float] = OrderedDict()

    @staticmethod
    def key(ip: str, agent: str) -> str:
        return hashlib.sha256(f"{ip}|{agent}".encode()).hexdigest()

    def flag(self, key: str, now: float | None = None) -> None:
        self._until[key] = (now if now is not None else time.monotonic()) + self.seconds
        self._until.move_to_end(key)
        while len(self._until) > self.limit:
            self._until.popitem(last=False)

    def flagged(self, key: str, now: float | None = None) -> bool:
        until = self._until.get(key)
        if until is None:
            return False
        if until <= (now if now is not None else time.monotonic()):
            del self._until[key]
            return False
        return True


def _exempt(path: str) -> bool:
    return path.startswith(("/api/", "/internal/")) or path == "/robots.txt"


class DecoyTrap:
    """ASGI middleware: serves decoys to trapped callers and AI crawlers, slowly."""

    def __init__(self, app: ASGIApp, flags: Flags | None = None, drip: float | None = None) -> None:
        self.app, self.flags = app, flags or Flags()
        self.drip = DRIP_SECONDS if drip is None else drip
        self.slots = asyncio.Semaphore(SLOW_SLOTS)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope.get("method") not in ("GET", "HEAD") or _exempt(scope["path"]):
            await self.app(scope, receive, send)
            return
        path, agent = scope["path"], _agent(scope)
        key = Flags.key(client_ip(scope), agent)
        trapped = path == TRAP_PREFIX or path.startswith(TRAP_PREFIX + "/")
        if trapped and is_search_engine(agent):
            await _start(send, 404, b"text/html; charset=utf-8")
            await send({"type": "http.response.body", "body": b"<!doctype html><title>Not found</title>"})
            return
        if trapped:
            self.flags.flag(key)
        if not (trapped or is_ai_crawler(agent) or self.flags.flagged(key)):
            await self.app(scope, receive, send)
            return
        gone = asyncio.Event()
        watcher = asyncio.create_task(_watch(receive, gone))
        try:
            if path == DOWNLOAD_PATH:
                await self._download(path, send, gone)
            else:
                await self._page(path, send, gone, gzip=b"gzip" in _header(scope, b"accept-encoding"))
        finally:
            watcher.cancel()

    async def _page(self, path: str, send: Send, gone: asyncio.Event, gzip: bool = False) -> None:
        packer = zlib.compressobj(6, zlib.DEFLATED, 31) if gzip else None
        await _start(send, 200, b"text/html; charset=utf-8", [(b"content-encoding", b"gzip"), (b"vary", b"accept-encoding")] if gzip else [])
        slow = self.drip > 0 and not self.slots.locked()
        if slow:
            await self.slots.acquire()
        try:
            for chunk in decoy_chunks(path):
                if gone.is_set():
                    return
                data = chunk.encode()
                if packer:
                    data = packer.compress(data) + packer.flush(zlib.Z_SYNC_FLUSH)
                await send({"type": "http.response.body", "body": data, "more_body": True})
                if slow:
                    await _pause(self.drip, gone)
            await send({"type": "http.response.body", "body": packer.flush() if packer else b""})
        finally:
            if slow:
                self.slots.release()

    async def _download(self, path: str, send: Send, gone: asyncio.Event) -> None:
        """A "repository archive" that is random bytes, dripped until the bot gives up."""
        await _start(send, 200, b"application/gzip", [(b"content-disposition", b'attachment; filename="aura-source-full.tar.gz"')])
        slow = self.drip > 0 and not self.slots.locked()
        if slow:
            await self.slots.acquire()
        rng = _rng(path)
        try:
            chunks = int(DOWNLOAD_SECONDS / self.drip) if slow else 4
            for _ in range(chunks):
                if gone.is_set():
                    return
                await send({"type": "http.response.body", "body": rng.randbytes(DOWNLOAD_CHUNK), "more_body": True})
                if slow:
                    await _pause(self.drip, gone)
            await send({"type": "http.response.body", "body": b""})
        finally:
            if slow:
                self.slots.release()


async def _watch(receive: Receive, gone: asyncio.Event) -> None:
    """Set ``gone`` when the client hangs up, so a held slot is freed at once."""
    while True:
        message = await receive()
        if message["type"] == "http.disconnect":
            gone.set()
            return


async def _pause(seconds: float, gone: asyncio.Event) -> None:
    try:
        await asyncio.wait_for(gone.wait(), seconds)
    except asyncio.TimeoutError:
        pass


async def _start(send: Send, status: int, kind: bytes, extra: list[tuple[bytes, bytes]] = ()) -> None:
    await send({
        "type": "http.response.start",
        "status": status,
        "headers": [
            (b"content-type", kind),
            (b"cache-control", b"no-store"),
            (b"x-robots-tag", b"noindex, nofollow"),
            *extra,
        ],
    })
