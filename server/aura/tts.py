"""Live dynamic voice synthesis for C.L.O.S.E.T. via edge-tts, with silent text fallback.

Caches synthesized MP3 bytes in memory + /tmp so repeated garment/temperature lines
play instantaneously without hitting Microsoft TTS again. If edge-tts is unavailable
or offline, returns None so the UI falls back silently to text.
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
from collections import OrderedDict
from pathlib import Path

log = logging.getLogger(__name__)

VOICE = "en-GB-RyanNeural"
RATE = "+6%"
MAX_CHARS = 260
TTS_TIMEOUT_S = 10.0
_CACHE_DIR = Path("/tmp/aura_tts_cache")
_MEM_CACHE: OrderedDict[str, bytes] = OrderedDict()
_MEM_MAX = 80
_DISK_MAX = 200


def _cache_key(text: str) -> str:
    return hashlib.sha256(f"{VOICE}|{RATE}|{text}".encode("utf-8")).hexdigest()[:24]


def _remember_mem(key: str, data: bytes) -> None:
    _MEM_CACHE[key] = data
    _MEM_CACHE.move_to_end(key)
    while len(_MEM_CACHE) > _MEM_MAX:
        _MEM_CACHE.popitem(last=False)


def _prune_disk_cache() -> None:
    try:
        files = sorted(_CACHE_DIR.glob("*.mp3"), key=lambda p: p.stat().st_mtime)
        for stale in files[: max(0, len(files) - _DISK_MAX)]:
            stale.unlink(missing_ok=True)
    except OSError:
        pass


async def _collect_audio(communicate) -> bytes:
    chunks: list[bytes] = []
    async for chunk in communicate.stream():
        if chunk.get("type") == "audio" and chunk.get("data"):
            chunks.append(chunk["data"])
    return b"".join(chunks)


async def synthesize_speech(text: str) -> bytes | None:
    """Synthesize C.L.O.S.E.T.'s line to MP3 bytes, or None if offline/unavailable."""
    clean = " ".join(str(text or "").split())[:MAX_CHARS].strip()
    if not clean:
        return None

    key = _cache_key(clean)
    if key in _MEM_CACHE:
        _MEM_CACHE.move_to_end(key)
        return _MEM_CACHE[key]

    disk_path = _CACHE_DIR / f"{key}.mp3"
    if disk_path.is_file():
        data = disk_path.read_bytes()
        if data:
            _remember_mem(key, data)
            return data

    try:
        import edge_tts  # type: ignore[import-untyped]
    except ImportError:
        log.debug("edge_tts not installed; falling back to text-only")
        return None

    try:
        communicate = edge_tts.Communicate(clean, voice=VOICE, rate=RATE)
        audio = await asyncio.wait_for(_collect_audio(communicate), timeout=TTS_TIMEOUT_S)
        if not audio:
            return None
        _remember_mem(key, audio)
        try:
            _CACHE_DIR.mkdir(parents=True, exist_ok=True)
            disk_path.write_bytes(audio)
            _prune_disk_cache()
        except OSError:
            pass
        return audio
    except Exception as exc:
        log.debug("edge-tts synthesis failed (%s); falling back to text", exc)
        return None
