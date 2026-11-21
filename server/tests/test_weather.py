from __future__ import annotations

import httpx
import pytest
import respx

from aura.weather import (
    CityNotFound,
    WeatherService,
    WeatherUnavailable,
    describe,
    forecast_from_json,
    forecast_from_met,
    place_from_json,
    rounded,
)

OPEN_METEO = "https://api.open-meteo.com/v1/forecast"
MET = "https://api.met.no/weatherapi/locationforecast/2.0/compact"
GEOCODE = "https://geocoding-api.open-meteo.com/v1/search"
SEARCH = "https://nominatim.openstreetmap.org/search"


def met_reply(symbol="rain_day", rain=None):
    hour = {"summary": {"symbol_code": symbol}, "details": {} if rain is None else {"probability_of_precipitation": rain}}
    series = [
        {"data": {"instant": {"details": {"air_temperature": 10.4 + i}}, "next_1_hours": hour if i == 0 else None}}
        for i in range(30)
    ]
    series[0]["data"]["next_1_hours"] = hour
    return {"properties": {"timeseries": series}}


def test_forecast_from_met_parses_compact_reply():
    assert forecast_from_met(met_reply("rain_day", 70)) == {
        "temp": 10, "high": 33, "low": 10, "rain": 70, "code": 61, "label": "Rain", "icon": "rain", "isDay": True,
    }
    night = forecast_from_met(met_reply("clearsky_night"))
    assert (night["code"], night["isDay"], night["rain"]) == (0, False, None)
    assert forecast_from_met(met_reply("lightrainandthunder_day"))["code"] == 95
    assert forecast_from_met(met_reply("lightrain"))["code"] == 51
    assert forecast_from_met(met_reply("heavysnowshowers_day"))["code"] == 71


def test_forecast_from_met_falls_back_to_six_hour_symbol():
    data = met_reply()
    first = data["properties"]["timeseries"][0]["data"]
    first["next_6_hours"] = {"summary": {"symbol_code": "fog"}}
    first["next_1_hours"] = None
    assert forecast_from_met(data)["code"] == 45


def test_forecast_from_met_rejects_bad_shape():
    for bad in (None, {}, {"properties": {"timeseries": []}}, {"properties": {"timeseries": [{"data": {}}]}}):
        with pytest.raises(WeatherUnavailable):
            forecast_from_met(bad)


@pytest.fixture
async def service():
    async with httpx.AsyncClient() as http:
        yield WeatherService(http, clock=lambda: 0.0)


@respx.mock
async def test_open_meteo_429_falls_back_to_met(service):
    respx.get(url__startswith=OPEN_METEO).mock(return_value=httpx.Response(429))
    met = respx.get(url__startswith=MET).mock(return_value=httpx.Response(200, json=met_reply()))
    result = await service._forecast(1.234567, 2.0)
    assert result["code"] == 61
    request = met.calls.last.request
    assert request.headers["user-agent"] == "AURA-weather/1.0"
    assert "lat=1.2346" in str(request.url)


@respx.mock
async def test_bad_open_meteo_json_falls_back_to_met(service):
    respx.get(url__startswith=OPEN_METEO).mock(return_value=httpx.Response(200, text="<html>"))
    respx.get(url__startswith=MET).mock(return_value=httpx.Response(200, json=met_reply()))
    assert (await service._forecast(1.0, 2.0))["code"] == 61


@respx.mock
async def test_both_forecasts_failing_reports_both_reasons(service):
    respx.get(url__startswith=OPEN_METEO).mock(return_value=httpx.Response(429))
    respx.get(url__startswith=MET).mock(side_effect=httpx.ConnectError("down"))
    with pytest.raises(WeatherUnavailable) as err:
        await service._forecast(1.0, 2.0)
    assert "429" in str(err.value) and "ConnectError" in str(err.value)


@respx.mock
async def test_geocode_uses_open_meteo_and_caches(service):
    route = respx.get(url__startswith=GEOCODE).mock(
        return_value=httpx.Response(200, json={"results": [{"latitude": 48.8534, "longitude": 2.3488}]})
    )
    assert await service.geocode(" Paris ") == (48.85, 2.35)
    assert await service.geocode("paris") == (48.85, 2.35)
    assert route.call_count == 1
    assert "name=Paris" in str(route.calls.last.request.url) and "count=1" in str(route.calls.last.request.url)


@respx.mock
async def test_geocode_falls_back_to_nominatim(service):
    respx.get(url__startswith=GEOCODE).mock(return_value=httpx.Response(429))
    nominatim = respx.get(url__startswith=SEARCH).mock(
        return_value=httpx.Response(200, json=[{"lat": "35.6768", "lon": "139.7595"}])
    )
    assert await service.geocode("Tokyo") == (35.68, 139.76)
    assert "q=Tokyo" in str(nominatim.calls.last.request.url)


@respx.mock
async def test_geocode_unknown_city_raises(service):
    respx.get(url__startswith=GEOCODE).mock(return_value=httpx.Response(200, json={}))
    respx.get(url__startswith=SEARCH).mock(return_value=httpx.Response(200, json=[]))
    with pytest.raises(CityNotFound):
        await service.geocode("Nowhereville")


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
