"""Local weather for the Home page: Open-Meteo forecast plus an OpenStreetMap place name.

Both are free and keyless. Open-Meteo's free API is for non-commercial use
(switch to its paid plan if AURA ever earns money); its data is CC BY 4.0 and
OpenStreetMap's is ODbL, so the page credits both. Calls go through this server
so players' own addresses never reach either service, coordinates are rounded
to about 1 km, and answers are cached so nearby players share one lookup.
Nominatim allows at most one request a second, which ``_place`` enforces.
"""

from __future__ import annotations

import asyncio
import time
from collections import OrderedDict
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

import httpx

FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
REVERSE_URL = "https://nominatim.openstreetmap.org/reverse"
USER_AGENT = "AURA-weather/1.0"  # Nominatim asks every app to identify itself
CACHE_SECONDS = 15 * 60
MAX_CACHED = 2000

# WMO weather codes (https://open-meteo.com/en/docs) -> (label, icon)
_CODES: list[tuple[tuple[int, ...], str, str]] = [
    ((0,), "Clear", "sun"),
    ((1,), "Mostly clear", "sun"),
    ((2,), "Partly cloudy", "partly"),
    ((3,), "Overcast", "cloud"),
    ((45, 48), "Fog", "fog"),
    ((51, 53, 55, 56, 57), "Drizzle", "rain"),
    ((61, 63, 65, 66, 67, 80, 81, 82), "Rain", "rain"),
    ((71, 73, 75, 77, 85, 86), "Snow", "snow"),
    ((95, 96, 99), "Thunderstorm", "storm"),
]


class WeatherUnavailable(Exception):
    """The forecast service failed or replied with something unexpected."""


def describe(code: int) -> tuple[str, str]:
    for codes, label, icon in _CODES:
        if code in codes:
            return label, icon
    return "Weather", "cloud"


def rounded(lat: float, lon: float) -> tuple[float, float]:
    return round(lat, 2), round(lon, 2)  # about 1 km: enough for weather, vague enough for privacy


def forecast_from_json(data: Any) -> dict[str, Any]:
    try:
        current, daily = data["current"], data["daily"]
        code = int(current["weather_code"])
        label, icon = describe(code)
        rain = daily.get("precipitation_probability_max", [None])[0]
        return {
            "temp": round(float(current["temperature_2m"])),
            "high": round(float(daily["temperature_2m_max"][0])),
            "low": round(float(daily["temperature_2m_min"][0])),
            "rain": None if rain is None else int(rain),
            "code": code,
            "label": label,
            "icon": icon,
            "isDay": bool(current.get("is_day", 1)),
        }
    except (KeyError, IndexError, TypeError, ValueError) as exc:
        raise WeatherUnavailable("Unexpected forecast reply.") from exc


def place_from_json(data: Any) -> str:
    address = data.get("address") if isinstance(data, dict) else None
    if not isinstance(address, dict):
        return ""
    for key in ("city", "town", "village", "suburb", "municipality", "county", "state"):
        if address.get(key):
            name = str(address[key])[:60]
            country = str(address.get("country_code") or "").upper()[:2]
            return f"{name}, {country}" if country else name
    return ""


@dataclass
class WeatherService:
    http: httpx.AsyncClient
    clock: Callable[[], float] = time.monotonic
    _cache: OrderedDict = field(default_factory=OrderedDict, repr=False)
    _place_lock: asyncio.Lock = field(default_factory=asyncio.Lock, repr=False)
    _last_place_call: float = field(default=-1.0, repr=False)

    async def lookup(self, lat: float, lon: float) -> dict[str, Any]:
        key = rounded(lat, lon)
        hit = self._cache.get(key)
        if hit and hit[0] > self.clock():
            self._cache.move_to_end(key)
            return hit[1]
        forecast, place = await asyncio.gather(self._forecast(*key), self._place(*key))
        result = {**forecast, "place": place}
        self._cache[key] = (self.clock() + CACHE_SECONDS, result)
        while len(self._cache) > MAX_CACHED:
            self._cache.popitem(last=False)
        return result

    async def _forecast(self, lat: float, lon: float) -> dict[str, Any]:
        params = {
            "latitude": lat,
            "longitude": lon,
            "current": "temperature_2m,weather_code,is_day",
            "daily": "temperature_2m_max,temperature_2m_min,precipitation_probability_max",
            "timezone": "auto",
            "forecast_days": 1,
        }
        try:
            response = await self.http.get(FORECAST_URL, params=params, timeout=8.0)
        except httpx.HTTPError as exc:
            raise WeatherUnavailable(f"Forecast request failed: {type(exc).__name__}") from exc
        if response.status_code != 200:
            raise WeatherUnavailable(f"Forecast returned {response.status_code}.")
        return forecast_from_json(response.json())

    async def _place(self, lat: float, lon: float) -> str:
        """City name, or "" when the lookup fails: the weather still shows without it."""
        async with self._place_lock:
            wait = self._last_place_call + 1.0 - self.clock()
            if self._last_place_call >= 0 and wait > 0:
                await asyncio.sleep(wait)
            self._last_place_call = self.clock()
            try:
                response = await self.http.get(
                    REVERSE_URL,
                    params={"lat": lat, "lon": lon, "format": "jsonv2", "zoom": 10, "accept-language": "en"},
                    headers={"User-Agent": USER_AGENT},
                    timeout=6.0,
                )
                return place_from_json(response.json()) if response.status_code == 200 else ""
            except (httpx.HTTPError, ValueError):
                return ""
