"""C.L.O.S.E.T.'s wardrobe rules (closet.py): pure functions, no database."""

from datetime import date, timedelta
from pathlib import Path

from aura import closet, rules, stylist

ROOT = Path(__file__).resolve().parents[2]

TODAY = date(2026, 12, 4)


def piece(item_id, category, age=60, name=None):
    return {"id": item_id, "category": category, "name": name or item_id, "created_at": f"{TODAY - timedelta(days=age)}T00:00:00Z"}


def wear(ago, *ids):
    return {"worn_on": str(TODAY - timedelta(days=ago)), "item_ids": list(ids)}


BASE = [piece("t1", "top"), piece("t2", "top"), piece("b1", "bottom"), piece("s1", "shoes"), piece("c1", "outerwear")]


def test_every_suggestion_is_a_rack_he_would_accept():
    for turn in range(6):
        look = closet.today_look(BASE, [], TODAY, turn=turn)
        cats = [next(p["category"] for p in BASE if p["id"] == i) for i in look["itemIds"]]
        assert rules.rack_issues(cats) == []


def test_another_changes_the_outfit():
    assert closet.today_look(BASE, [], TODAY, turn=0)["itemIds"] != closet.today_look(BASE, [], TODAY, turn=1)["itemIds"]


def test_a_dress_alone_is_an_outfit_and_no_base_is_not():
    assert closet.today_look([piece("d", "dress")], [], TODAY)["itemIds"] == ["d"]
    empty = closet.today_look([piece("s", "shoes")], [], TODAY)
    assert empty["itemIds"] == [] and empty["reason"] == "no_outfit"
    assert closet.today_look([], [], TODAY)["gap"] is None


def test_cold_adds_a_coat_and_rain_is_mentioned():
    cold = closet.today_look(BASE, [], TODAY, temp=9)
    assert "c1" in cold["itemIds"] and cold["reason"] == "cold"
    hot = closet.today_look(BASE, [], TODAY, temp=30)
    assert "c1" not in hot["itemIds"] and hot["reason"] == "hot"
    rain = closet.today_look(BASE, [], TODAY, rain=80)
    assert rain["reason"] == "rain" and "c1" in rain["itemIds"]


def test_weather_missing_clothes_dialogue():
    no_coat = [piece("t1", "top"), piece("b1", "bottom"), piece("s1", "shoes")]
    cold_miss = closet.today_look(no_coat, [], TODAY, temp=8)
    assert cold_miss["reason"] == "cold_missing" and cold_miss["line"] in stylist.DAY_LINES["cold_missing"]
    rain_miss = closet.today_look(no_coat, [], TODAY, rain=80)
    assert rain_miss["reason"] == "rain_missing" and rain_miss["line"] in stylist.DAY_LINES["rain_missing"]
    empty_weather = closet.today_look([piece("s1", "shoes")], [], TODAY, temp=10)
    assert empty_weather["itemIds"] == [] and empty_weather["reason"] == "weather_missing"


def test_no_neglect_talk_without_three_weeks_of_history():
    assert closet.forgotten(BASE, [], TODAY) == set()
    assert closet.forgotten(BASE, [wear(1, "t1")], TODAY) == set()


def test_forgotten_pieces_lead_todays_outfit():
    wears = [wear(40, "t2"), wear(2, "t1", "b1", "s1", "c1")]
    assert closet.forgotten(BASE, wears, TODAY) == {"t2"}
    look = closet.today_look(BASE, wears, TODAY)
    assert "t2" in look["itemIds"] and look["reason"] == "forgotten" and "t2" in look["line"]


def test_a_new_piece_is_never_forgotten():
    assert "new" not in closet.forgotten([*BASE, piece("new", "top", age=2)], [wear(40, "t1")], TODAY)


def test_memory_needs_three_wears_in_a_week():
    assert closet.memory(BASE, [wear(1, "t1"), wear(2, "t1")], TODAY) is None
    assert "t1" in closet.memory(BASE, [wear(1, "t1"), wear(2, "t1"), wear(3, "t1")], TODAY)
    assert closet.memory(BASE, [wear(1, "t1"), wear(2, "t1"), wear(9, "t1")], TODAY) is None


def test_gap_names_the_piece_that_unlocks_most():
    found = closet.gap([piece("t1", "top"), piece("t2", "top"), piece("t3", "top"), piece("b", "bottom"), piece("s", "shoes"), piece("s2", "shoes")])
    assert found["category"] == "bottom" and found["count"] == 6
    assert closet.gap([piece("t", "top"), piece("b", "bottom")])["category"] == "shoes"
    assert "1 outfit " not in found["line"]


def test_mood():
    assert closet.mood(5, TODAY, TODAY)["mood"] == "smug"
    assert closet.mood(0, TODAY - timedelta(days=4), TODAY)["mood"] == "dramatic"
    assert closet.mood(1, TODAY, TODAY) is None
    assert closet.mood(0, None, TODAY) is None


def test_weather_stylist_classification_and_matching():
    rain_ok = closet.weather_stylist(BASE, temp=22, precipitation=1.2)
    assert rain_ok["state"] == "rain" and rain_ok["ok"] and rain_ok["mood"] == "verified"
    assert rain_ok["audio"] == "/audio/closet/weather/weather_rain_ok.mp3"
    assert {"c1", "s1"}.issubset(rain_ok["itemIds"])

    cold_ok = closet.weather_stylist(BASE, temp=15, wind=10)
    assert cold_ok["state"] == "cold" and cold_ok["ok"] and cold_ok["audio"].endswith("weather_cold_ok.mp3")
    assert {"c1", "t1", "b1"}.issubset(cold_ok["itemIds"])

    windy_cold = closet.weather_stylist(BASE, temp=23, wind=30)
    assert windy_cold["state"] == "cold" and windy_cold["ok"]

    hot_ok = closet.weather_stylist([piece("d1", "dress")], temp=32)
    assert hot_ok["state"] == "hot" and hot_ok["ok"] and hot_ok["itemIds"] == ["d1"]
    assert hot_ok["audio"] == "/audio/closet/weather/weather_hot_ok.mp3"

    no_coat = closet.weather_stylist([piece("t1", "top"), piece("b1", "bottom"), piece("s1", "shoes")], temp=14)
    assert not no_coat["ok"] and no_coat["mood"] == "judging"
    assert no_coat["audio"].endswith("weather_missing_coat.mp3") and "Jack" in no_coat["line"]

    no_shoes = closet.weather_stylist([piece("c1", "outerwear"), piece("t1", "top")], temp=20, code=61)
    assert not no_shoes["ok"] and no_shoes["mood"] == "judging"
    assert no_shoes["audio"].endswith("weather_missing_shoes.mp3") and "Kansas" in no_shoes["line"]

    no_general = closet.weather_stylist([piece("c1", "outerwear")], temp=29)
    assert not no_general["ok"] and no_general["mood"] == "judging"
    assert no_general["audio"].endswith("weather_missing_general.mp3") and "Groundbreaking" in no_general["line"]


def test_menu_reactions_cover_menu_clips():
    menu_dir = ROOT / "public" / "audio" / "closet" / "menu"
    for removed in ("dark_mode_on", "dark_mode_off", "dark_already_on", "dark_already_off"):
        assert removed not in closet.MENU_COPY
    for kind, (clip, _) in closet.MENU_COPY.items():
        out = closet.menu_reaction(kind)
        assert out["line"] and out["audio"] == f"/audio/closet/menu/{clip}"
        assert (menu_dir / clip).exists(), f"missing menu clip: {clip}"


def test_every_weather_clip_exists():
    weather_dir = ROOT / "public" / "audio" / "closet" / "weather"
    for kind, (clip, _) in closet.WEATHER_COPY.items():
        assert (weather_dir / clip).exists(), f"missing weather clip for {kind}: {clip}"


def test_parse_voice_command_handles_natural_phrasing_and_color():
    assert closet.parse_voice_command("Hey closet")["intent"] == "wake"
    pink = closet.parse_voice_command("Hey closet dress me in pink today")
    assert pink == {"intent": "dress", "color": "pink", "category": None}
    clothes = closet.parse_voice_command("hey closet give me some clothes")
    assert clothes["intent"] == "dress"
    coat = closet.parse_voice_command("hey closet find me a black jacket")
    assert coat == {"intent": "dress", "color": "black", "category": "outerwear"}
    assert closet.parse_voice_command("hey closet is it raining outside")["intent"] == "weather"
    assert closet.parse_voice_command("hey closet dim the lights")["intent"] == "unknown"
    assert closet.parse_voice_command("hey closet dark mode")["intent"] == "unknown"
    assert closet.parse_voice_command("hey closet switch the song") == {"intent": "music"}
    assert closet.parse_voice_command("hey closet stop music") == {"intent": "music", "action": "stop"}
    assert closet.parse_voice_command("hey closest turn off the music") == {"intent": "music", "action": "stop"}
    assert closet.parse_voice_command("hey c.l.o.s.e.t. play music") == {"intent": "music"}
    assert closet.parse_voice_command("hey closet go to wardrobe") == {"intent": "navigate", "view": "Wardrobe"}
    assert closet.parse_voice_command("hey closet go away")["intent"] == "dismiss"


def test_mood_starts_at_exactly_three_days():
    assert closet.mood(2, TODAY, TODAY) is None
    assert closet.mood(3, TODAY, TODAY)["mood"] == "smug"
    assert closet.mood(0, TODAY - timedelta(days=2), TODAY) is None
    assert closet.mood(0, TODAY - timedelta(days=3), TODAY)["mood"] == "dramatic"


def test_day_lines_fit_the_bubble():
    for bank in stylist.DAY_LINES:
        for index in range(12):
            line = stylist.day_line(bank, str(index), piece="x" * 40, count=999)
            assert len(line) <= stylist.LINE_MAX + 8, line


def test_voice_parser_moods_audit_history_and_dj():
    assert closet.parse_voice_command("hey closet date night") == {"intent": "dress", "mood": "date-night", "color": None, "category": None}
    assert closet.parse_voice_command("hey closet all black outfit") == {"intent": "dress", "mood": "all-black", "color": "black", "category": None}
    assert closet.parse_voice_command("hey closet audit my closet") == {"intent": "audit"}
    assert closet.parse_voice_command("hey closet next song") == {"intent": "music", "action": "next"}
    assert closet.parse_voice_command("hey closet previous track") == {"intent": "music", "action": "prev"}
    assert closet.parse_voice_command("hey closet close music") == {"intent": "music", "action": "stop"}
    assert closet.parse_voice_command("hey closet close the music") == {"intent": "music", "action": "stop"}
    assert closet.parse_voice_command("hey closet stop") == {"intent": "music", "action": "stop"}
    assert closet.parse_voice_command("stop") == {"intent": "music", "action": "stop"}
    assert closet.parse_voice_command("hey closet repeat offender") == {"intent": "history", "mode": "repeat"}
    assert closet.parse_voice_command("hey closet comeback look") == {"intent": "history", "mode": "comeback"}
    assert closet.parse_voice_command("hey closet critique my look") == {"intent": "critic"}
    assert closet.parse_voice_command("hey closet tell me about the clash") == {"intent": "navigate", "view": "Battle"}
    assert closet.parse_voice_command("hey closet i want to do a lesson") == {"intent": "navigate", "view": "Learn"}
    assert closet.parse_voice_command("hey closet check my wardrobe") == {"intent": "navigate", "view": "Wardrobe"}
    assert closet.parse_voice_command("hey closet what is my streak") == {"intent": "navigate", "view": "Profile"}
    assert closet.parse_voice_command("hey closet leaderboard") == {"intent": "navigate", "view": "Leaderboard"}


def test_style_for_mood_capsule_audit_and_history():
    wardrobe = [
        {"id": "t1", "category": "top", "name": "Black Tee", "color": "Black"},
        {"id": "t2", "category": "top", "name": "Red Blouse", "color": "Red"},
        {"id": "b1", "category": "bottom", "name": "Black Trousers", "color": "Black"},
        {"id": "s1", "category": "shoes", "name": "Black Loafers", "color": "Black"},
    ]
    look = closet.style_for_mood(wardrobe, mood="all-black")
    assert look["ok"] is True
    assert set(look["itemIds"]) == {"t1", "b1", "s1"}

    rainy = closet.style_for_mood(wardrobe, mood="rainy-day")
    assert rainy["ok"] is False
    assert "outerwear" in rainy["missing"]

    top_heavy = [{"id": f"t{i}", "category": "top", "name": f"Top {i}", "color": "Red"} for i in range(5)]
    audit = closet.capsule_audit(top_heavy)
    assert audit["status"] == "gap"
    assert "foundation" in audit["line"]

    wears = [wear(0, "t1"), wear(1, "t1"), wear(2, "t1")]
    rep = closet.wardrobe_history_callout(wardrobe, wears, TODAY, mode="repeat")
    assert rep["kind"] == "repeat"
    assert rep["pieceId"] == "t1"

    comeback = closet.wardrobe_history_callout(wardrobe, wears, TODAY, mode="comeback")
    assert comeback["kind"] == "comeback"
    assert comeback["pieceId"] != "t1"


async def test_tts_falls_back_gracefully_when_empty_or_unavailable(monkeypatch):
    from aura import tts

    assert await tts.synthesize_speech("") is None
    import builtins
    real_import = builtins.__import__
    def no_edge(name, *a, **kw):
        if name == "edge_tts":
            raise ImportError("no edge_tts")
        return real_import(name, *a, **kw)
    monkeypatch.setattr(builtins, "__import__", no_edge)
    assert await tts.synthesize_speech("Fresh unique line for test 999") is None


async def test_tts_disk_hit_bounds_mem_cache_and_stream_times_out(tmp_path, monkeypatch):
    import asyncio
    import sys
    import types
    from aura import tts

    monkeypatch.setattr(tts, "_CACHE_DIR", tmp_path)
    monkeypatch.setattr(tts, "_MEM_MAX", 2)
    tts._MEM_CACHE.clear()

    for idx in range(3):
        line = f"Cached line {idx}"
        (tmp_path / f"{tts._cache_key(line)}.mp3").write_bytes(f"mp3-{idx}".encode())
        assert await tts.synthesize_speech(line) == f"mp3-{idx}".encode()
    assert len(tts._MEM_CACHE) <= 2

    class HangingCommunicate:
        def __init__(self, *args, **kwargs):
            pass

        async def stream(self):
            await asyncio.Event().wait()
            yield {"type": "audio", "data": b"never"}

    fake_edge = types.SimpleNamespace(Communicate=HangingCommunicate)
    monkeypatch.setitem(sys.modules, "edge_tts", fake_edge)
    monkeypatch.setattr(tts, "TTS_TIMEOUT_S", 0.05)
    assert await tts.synthesize_speech("Line that hangs edge tts") is None
