"""C.L.O.S.E.T.'s wardrobe rules (closet.py): pure functions, no database."""

from datetime import date, timedelta

from aura import closet, rules, stylist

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
    assert "c1" not in closet.today_look(BASE, [], TODAY, temp=30)["itemIds"]
    assert closet.today_look(BASE, [], TODAY, rain=80)["reason"] == "rain"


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
