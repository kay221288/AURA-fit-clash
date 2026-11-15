from __future__ import annotations

import pytest

from aura.weather import WeatherUnavailable, describe, forecast_from_json, place_from_json, rounded


def test_describe_maps_wmo_codes():
    assert describe(0) == ("Clear", "sun")
    assert describe(63) == ("Rain", "rain")
    assert describe(95) == ("Thunderstorm", "storm")
    assert describe(1234) == ("Weather", "cloud")


def test_rounded_keeps_about_a_kilometre():
    assert rounded(-6.208763, 106.845599) == (-6.21, 106.85)


def test_forecast_from_json_rejects_odd_replies():
    with pytest.raises(WeatherUnavailable):
        forecast_from_json({"current": {}})
    data = {"current": {"temperature_2m": 3.6, "weather_code": 71}, "daily": {"temperature_2m_max": [5], "temperature_2m_min": [-1.4]}}
    assert forecast_from_json(data) == {"temp": 4, "high": 5, "low": -1, "rain": None, "code": 71, "label": "Snow", "icon": "snow", "isDay": True}


def test_place_from_json_prefers_city_then_smaller_places():
    assert place_from_json({"address": {"town": "Bogor", "state": "West Java", "country_code": "id"}}) == "Bogor, ID"
    assert place_from_json({"address": {"state": "Bali"}}) == "Bali"
    assert place_from_json({"error": "Unable to geocode"}) == ""
