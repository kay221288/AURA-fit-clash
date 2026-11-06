"""Current temperature for the city typed on the Today screen."""

import json
import time
from urllib.parse import quote
from urllib.request import urlopen

_CACHE: dict[str, tuple[float, dict]] = {}


def current_weather(city: str) -> dict | None:
    city = city.strip()
    if not city:
        return None
    cached = _CACHE.get(city.lower())
    if cached and time.time() - cached[0] < 1800:
        return cached[1]
    try:
        place = _json(
            "https://geocoding-api.open-meteo.com/v1/search"
            f"?name={quote(city)}&count=1&language=en&format=json"
        )
        results = place.get("results") or []
        if not results:
            return None
        found = results[0]
        forecast = _json(
            "https://api.open-meteo.com/v1/forecast"
            f"?latitude={found['latitude']}&longitude={found['longitude']}"
            "&current=temperature_2m"
            "&daily=temperature_2m_max,temperature_2m_min"
            "&timezone=auto&forecast_days=1"
        )
        report = {
            "city": found.get("name") or city,
            "temp": round(forecast["current"]["temperature_2m"]),
            "high": round(forecast["daily"]["temperature_2m_max"][0]),
            "low": round(forecast["daily"]["temperature_2m_min"][0]),
        }
    except (OSError, KeyError, ValueError, IndexError):
        return None
    _CACHE[city.lower()] = (time.time(), report)
    return report


def _json(url: str) -> dict:
    with urlopen(url, timeout=4) as response:
        return json.load(response)
