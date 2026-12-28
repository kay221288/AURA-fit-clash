"""shape_store is pure, so most of these tests need no database."""

from __future__ import annotations

import json
from datetime import date, datetime, timedelta, timezone

import httpx
import pytest
import respx

from aura import rules
from aura.state import (
    collect_image_paths,
    duration_hours,
    epoch_ms,
    load_store,
    shape_store,
    time_left,
    week_start,
)
from aura.supabase import Supabase

URL = "https://example.supabase.co"
NOW = datetime(2026, 11, 14, 12, 0, tzinfo=timezone.utc)
USER = {"id": "u1", "email": "ana@example.com", "user_metadata": {"display_name": "Meta Ana"}}


def iso(delta: timedelta) -> str:
    return (NOW + delta).isoformat()


def shape(raw=None, user=USER, signed=None):
    return shape_store(raw or {}, user, signed or {}, NOW)


# -- wardrobe ------------------------------------------------------------------


def test_wardrobe_counts_use_in_outfits_and_title_cases_category():
    raw = {
        "items": [
            {"id": "i1", "name": "Tee", "category": "top", "color": "white", "image_url": "/catalog/tee.png"},
            {"id": "i2", "name": "Jeans", "category": "bottom", "image_url": None},
        ],
        "outfits": [
            {"id": "o1", "name": "A", "item_ids": ["i1", "i2"], "created_at": iso(-timedelta(hours=1))},
            {"id": "o2", "name": "B", "item_ids": ["i1"]},
        ],
    }
    store = shape(raw)
    tee, jeans = store["wardrobe"]
    assert (tee["count"], jeans["count"]) == (2, 1)
    assert tee["category"] == "Top" and tee["icon"] == "tee" and jeans["icon"] == "skirt"
    assert jeans["image_url"] == "" and jeans["color"] == ""
    assert store["outfits"][0]["pieces"] == ["i1", "i2"]
    assert store["outfits"][1]["savedAt"] == 0
    assert tee["ai_tidy"] is False and jeans["ai_tidy"] is False


def test_ai_tidy_piece_is_flagged_and_its_real_photo_stays_private():
    raw = {"items": [{"id": "i1", "name": "Tee", "category": "top", "image_url": "/catalog/tee.png", "photo_url": "u/wardrobe/real.webp"}]}
    piece = shape(raw)["wardrobe"][0]
    assert piece["ai_tidy"] is True
    assert "photo_url" not in piece  # the real photo is for checks only, never sent to the browser


def test_erased_looks_leave_saved_list_and_counts_but_entries_keep_their_name():
    raw = {
        "items": [{"id": "i1", "name": "Tee", "category": "top"}],
        "outfits": [
            {"id": "o1", "name": "Kept", "item_ids": ["i1"]},
            {"id": "o2", "name": "Gone", "item_ids": ["i1"], "removed_at": iso(-timedelta(minutes=5))},
        ],
        "clashes": [{"id": "c1", "status": "voting", "theme": "denim", "title": "Denim Day", "ends_at": iso(timedelta(hours=5))}],
        "submissions": [{"id": "e1", "user_id": "u1", "clash_id": "c1", "outfit_id": "o2"}],
    }
    store = shape(raw)
    assert [outfit["id"] for outfit in store["outfits"]] == ["o1"]
    assert store["wardrobe"][0]["count"] == 1
    (entry,) = store["entries"]
    assert entry["outfit"] == "Gone"


def test_catalog_urls_pass_through_and_private_paths_are_signed():
    raw = {
        "items": [
            {"id": "i1", "category": "top", "image_url": "/catalog/tee.png"},
            {"id": "i2", "category": "top", "image_url": "u1/wardrobe/a.jpg"},
            {"id": "i3", "category": "top", "image_url": "u1/wardrobe/unsigned.jpg"},
        ]
    }
    store = shape(raw, signed={"u1/wardrobe/a.jpg": "https://signed/a"})
    assert [item["image_url"] for item in store["wardrobe"]] == ["/catalog/tee.png", "https://signed/a", ""]


# -- entries -------------------------------------------------------------------


def entry_raw():
    return {
        "clashes": [{"id": "c1", "status": "voting", "theme": "denim", "title": "Denim Day", "ends_at": iso(timedelta(hours=5))}],
        "outfits": [{"id": "o1", "name": "Outfit Name", "item_ids": []}],
        "submissions": [
            {"id": "abcdef", "user_id": "u2", "clash_id": "c1", "outfit_id": "o1", "outfit_name": "Custom",
             "elo_rating": 1100, "match_count": 3,
             "entry_items": [{"name": "Tee", "image_path": "u2/wardrobe/t.jpg"}, "junk"]},
            {"id": "xyz", "user_id": "u1", "clash_id": "c1", "outfit_id": "o1"},
            {"id": "orphan", "user_id": "u9", "clash_id": "missing"},
        ],
        "vote_totals": [{"submission_id": "abcdef", "vote_count": 7}],
        "usernames": {"u2": "Bea"},
    }


def test_entry_names_and_fallbacks():
    entries = {e["id"]: e for e in shape(entry_raw(), signed={"u2/wardrobe/t.jpg": "https://s/t"})["entries"]}
    first = entries["abcdef"]
    assert first["name"] == "Bea" and first["outfit"] == "Custom" and first["theme"] == "denim"
    assert first["number"] == "#ABC" and first["elo"] == 1100 and first["matches"] == 3
    assert first["votes"] == 7
    assert first["pieces"] == [{"name": "Tee", "image_path": "u2/wardrobe/t.jpg", "image_url": "https://s/t"}]
    # No username -> "AURA member"; no outfit_name -> the outfit's name.
    second = entries["xyz"]
    assert second["name"] == "AURA member" and second["outfit"] == "Outfit Name"
    assert second["elo"] == 1000 and second["votes"] == 0
    # An entry whose challenge is unknown still renders.
    assert entries["orphan"]["theme"] == "Community" and entries["orphan"]["outfit"] == "Community look"


# -- history & critiques -----------------------------------------------------


def test_history_hides_expired_votes_and_sorts_newest_first():
    raw = entry_raw()
    raw["votes"] = [
        {"id": "v-old", "pair_key": "a:b", "winner_submission_id": "abcdef", "loser_submission_id": "xyz",
         "history_visible_until": iso(timedelta(hours=1)), "created_at": iso(-timedelta(days=2))},
        {"id": "v-expired", "pair_key": "c:d", "winner_submission_id": "abcdef", "loser_submission_id": "xyz",
         "history_visible_until": iso(-timedelta(hours=1)), "created_at": iso(-timedelta(days=3))},
        {"id": "v-new", "pair_key": "e:f", "winner_submission_id": "xyz", "loser_submission_id": "abcdef",
         "history_visible_until": iso(timedelta(days=1)), "created_at": iso(-timedelta(hours=1))},
    ]
    store = shape(raw)
    assert [h["id"] for h in store["voteHistory"]] == ["v-new", "v-old"]
    # Every own vote key is listed even if its history has expired.
    assert store["votes"] == ["a:b", "c:d", "e:f"]
    assert store["voteHistory"][0]["winner"] == "AURA member"
    assert store["voteHistory"][1]["winner"] == "Bea" and store["voteHistory"][1]["loser"] == "AURA member"
    # Both sides carry their pieces, so the profile feed can show the look you passed on.
    assert store["voteHistory"][1]["loserPieces"] == store["voteHistory"][0]["winnerPieces"]


def test_critique_feedback_uses_first_tag():
    raw = entry_raw()
    raw["votes"] = [
        {"id": "v1", "pair_key": "a:b", "winner_submission_id": "abcdef", "loser_submission_id": "xyz",
         "history_visible_until": iso(timedelta(days=1)), "created_at": iso(-timedelta(hours=1))},
        {"id": "v2", "pair_key": "c:d", "winner_submission_id": "abcdef", "loser_submission_id": "xyz",
         "history_visible_until": iso(timedelta(days=1)), "created_at": iso(-timedelta(hours=2))},
    ]
    raw["critiques"] = [{"vote_id": "v1", "tags": ["fit", "color"]}, {"vote_id": "v2", "tags": []}]
    feedback = {h["id"]: h["feedback"] for h in shape(raw)["voteHistory"]}
    assert feedback == {"v1": "fit", "v2": None}


# -- challenges ---------------------------------------------------------------


def test_challenge_prize_labels_and_counts():
    raw = {
        "clashes": [
            {"id": "d", "challenge_type": "duel", "title": "Duel", "status": "open"},
            {"id": "t", "challenge_type": "theme", "theme": "denim", "status": "voting", "max_entries": 10,
             "ends_at": iso(timedelta(hours=5))},
            {"id": "p", "challenge_type": "theme", "prize": "A trophy"},
        ],
        "submissions": [{"id": "s1", "clash_id": "t"}, {"id": "s2", "clash_id": "t"}],
    }
    by_id = {c["id"]: c for c in shape(raw)["challenges"]}
    assert by_id["d"]["prize"] == "+40 AURA" and by_id["d"]["entries"] == "0 of 24 looks" and by_id["d"]["time"] == "Ongoing"
    assert by_id["t"]["prize"] == "+40 AURA" and by_id["t"]["entries"] == "2 of 10 looks"
    assert by_id["t"]["live"] is True and by_id["t"]["title"] == "denim"
    assert by_id["p"]["prize"] == "A trophy"


def test_settled_results_need_a_winner():
    raw = entry_raw()
    raw["clashes"] = [
        {"id": "c1", "status": "settled", "title": "Done", "winner_submission_id": "abcdef"},
        {"id": "c2", "status": "settled", "title": "No winner"},
        {"id": "c3", "status": "voting", "title": "Live", "winner_submission_id": "abcdef"},
    ]
    assert shape(raw)["settledResults"] == [
        {"id": "c1", "challenge": "Done", "winner": "Bea", "winnerImage": "", "winnerOutfit": "Custom",
         "winnerPieces": [{"name": "Tee", "image_path": "u2/wardrobe/t.jpg", "image_url": ""}],
         "mine": False, "reward": 40}
    ]


def test_settled_result_marks_the_players_own_win():
    raw = entry_raw()
    raw["clashes"] = [{"id": "c1", "status": "settled", "title": "Mine", "winner_submission_id": "xyz"}]
    (result,) = shape(raw)["settledResults"]
    assert result["mine"] is True and result["reward"] == 40  # a 1v1: 30 + 5 per look


def test_entry_image_is_the_signed_display_photo():
    raw = entry_raw()
    raw["submissions"][0]["display_photo_path"] = "u2/worn/w.webp"
    assert "u2/worn/w.webp" in collect_image_paths(raw)
    entries = {e["id"]: e for e in shape(raw, signed={"u2/worn/w.webp": "https://s/w"})["entries"]}
    assert entries["abcdef"]["image"] == "https://s/w" and entries["xyz"]["image"] == ""


@pytest.mark.parametrize(
    ("delta", "expected"),
    [
        (timedelta(days=4, hours=17), "Ends in 4 days"),
        (timedelta(hours=47), "Ends in 47 h"),
        (timedelta(hours=5, minutes=30), "Ends in 5 h"),
        (timedelta(minutes=30), "Ends in 30 min"),
        (timedelta(seconds=30), "Ending soon"),
        (timedelta(seconds=-5), "Ended"),
    ],
)
def test_time_left(delta, expected):
    assert time_left(iso(delta), NOW) == expected


def test_time_left_without_end_is_ongoing():
    assert time_left(None, NOW) == "Ongoing"
    assert time_left("garbage", NOW) == "Ongoing"


# -- profile -------------------------------------------------------------------


def test_aura_is_lifetime_xp_with_a_level_ring():
    store = shape({"profile": {"aura_points": 340, "daily_streak": 4, "last_mirror_on": "2026-11-14"}})
    # Stylist from 100, Curator from 500: 240 into a 400 AURA level
    assert store["level"] == {"level": 1, "rank": "Stylist", "floor": 100, "next": 500, "into": 240, "cost": 400}
    assert (store["aura"], store["auraPoints"], store["streak"]) == (60, 340, 4)
    top = shape({"profile": {"aura_points": 9000}})
    assert top["level"]["cost"] is None and top["level"]["next"] is None and top["aura"] == 100
    assert shape({})["level"]["level"] == 0 and shape({})["aura"] == 0


def test_today_progress_counts_daily_caps():
    rewards = [
        {"kind": "streak", "amount": 10, "ref": "streak:d", "created_at": "2026-01-01T08:00:00Z"},
        *({"kind": "vote", "amount": 2, "ref": f"vote:{i}", "created_at": f"2026-01-01T09:0{i}:00Z"} for i in range(3)),
        {"kind": "entry", "amount": 10, "ref": "entry:e", "created_at": "2026-01-01T10:00:00Z"},
    ]
    store = shape({"profile": {"aura_points": 26}, "rewards": rewards})
    today = store["today"]
    assert (today["earned"], today["votes"], today["entries"], today["streakPaid"]) == (26, 3, 1, True)
    assert today["voteCap"] == 15 and today["entryCap"] == 3
    assert (today["critiqueReward"], today["streakReward"]) == (1, 10)
    assert store["ranks"][0] == {"level": 0, "name": "Observer", "floor": 0} and len(store["ranks"]) == 6
    assert store["ranks"][5] == {"level": 5, "name": "Style Icon", "floor": 4500}
    assert store["rankedMatches"] == 5
    assert store["recentRewards"][0] == {"kind": "entry", "amount": 10, "ref": "entry:e"}


def test_name_fallback_order():
    assert shape({"profile": {"username": "Prof"}})["name"] == "Prof"
    assert shape({})["name"] == "Meta Ana"
    assert shape({}, user={"id": "u1", "email": "ana@example.com"})["name"] == "ana"


def test_streak_is_lost_after_a_day_without_a_mirror_photo():
    yesterday = shape({"profile": {"daily_streak": 3, "last_mirror_on": "2026-11-13"}})
    assert yesterday["streak"] == 3 and not yesterday["mirrorToday"]
    assert shape({"profile": {"daily_streak": 3, "last_mirror_on": "2026-11-12"}})["streak"] == 0
    assert shape({"profile": {"daily_streak": 3}})["streak"] == 0
    # A lesson moves last_mirror_on too, so "posted a photo today" is read from the photos.
    lesson_day = shape({"profile": {"daily_streak": 1, "last_mirror_on": "2026-11-14"}})
    assert lesson_day["streak"] == 1 and not lesson_day["mirrorToday"]
    photo_today = shape({"profile": {"daily_streak": 1, "last_mirror_on": "2026-11-14"}, "mirrors": [{"taken_on": "2026-11-14"}]})
    assert photo_today["mirrorToday"]
    assert not shape({"mirrors": [{"taken_on": "2026-11-13"}]})["mirrorToday"]


def test_school_progress_and_judge_come_from_the_ledger(tmp_path, monkeypatch):
    from aura import lessons

    manifest = {"units": [{"id": "u1", "title": "Color", "lessons": [{"id": "u1-l1", "title": "A", "ready": True}],
                           "exam": {"id": "u1-exam", "title": "E", "issues": [], "items": [], "ready": True}}]}
    monkeypatch.setattr(lessons, "load_manifest", lambda path=None: manifest)
    fresh = shape()
    assert fresh["judge"] is False and fresh["school"]["current"] == "u1-l1"
    done = shape({"school": [{"ref": "lesson:u1-l1"}, {"ref": "exam:u1"}]})
    assert done["judge"] is True and done["school"]["lessonsDone"] == 1
    assert fresh["canCreate"] is False and done["canCreate"] is False  # level 2 opens it, not the badge
    assert shape({"profile": {"aura_points": 500}})["canCreate"] is False  # not before Chapter II
    assert shape({"profile": {"aura_points": 500}, "school": [{"ref": "exam:c1"}]})["canCreate"] is False  # Chapter I opens entering, not creating
    assert shape({"profile": {"aura_points": 500}, "school": [{"ref": "exam:c2"}]})["canCreate"] is True
    assert done["school"]["units"][0]["exam"]["passed"] is True


def test_avatar_mirror_gallery_and_week_strip_are_signed():
    raw = {
        "profile": {"avatar_path": "u1/avatar/a.jpg"},
        "mirrors": [  # newest first, as fetched
            {"id": "m3", "image_path": "u1/worn/c.jpg", "taken_on": "2026-11-12"},
            {"id": "m2", "image_path": "u1/worn/b.jpg", "taken_on": "2026-11-12"},
            {"id": "m1", "image_path": "u1/worn/a.jpg", "taken_on": "2026-11-02"},
            {"id": "m0", "image_path": "u1/worn/gone.jpg", "taken_on": "2026-11-01"},
        ],
    }
    signed = {"u1/avatar/a.jpg": "https://s/a", "u1/worn/a.jpg": "https://s/1", "u1/worn/b.jpg": "https://s/2", "u1/worn/c.jpg": "https://s/3"}
    store = shape(raw, signed=signed)
    assert store["avatarPath"] == "https://s/a"
    assert [photo["image"] for photo in store["mirrors"]] == ["https://s/3", "https://s/2", "https://s/1"]  # unsigned ones drop
    assert store["weekActivity"] == [{"id": "m3", "date": "2026-11-12", "image": "https://s/3"}]  # this week, latest a day
    assert shape({})["tasteMatch"] == {"unlocked": False, "votes": 0, "match_percent": None}


# -- helpers -------------------------------------------------------------------


def test_collect_image_paths_only_private_paths():
    raw = {
        "profile": {"avatar_path": "u1/avatar/a.jpg", "avatar_url": "https://x/a.png"},
        "items": [{"image_url": "u1/wardrobe/i.jpg"}, {"image_url": "/catalog/c.png"}, {"image_url": None}],
        "outfits": [{"image_url": "u1/outfits/o.jpg"}],
        "submissions": [{"entry_items": [{"image_path": "u2/w/p.jpg"}, {"image_path": None}, "junk"]}, {}],
        "mirrors": [{"image_path": "u1/worn/w.jpg"}],
    }
    assert collect_image_paths(raw) == {
        "u1/avatar/a.jpg", "u1/wardrobe/i.jpg", "u1/outfits/o.jpg", "u2/w/p.jpg", "u1/worn/w.jpg",
    }


def test_week_start_is_monday():
    assert week_start(date(2026, 11, 14)) == date(2026, 11, 9)  # a Saturday
    assert week_start(date(2026, 11, 9)) == date(2026, 11, 9)
    assert week_start(date(2026, 11, 15)) == date(2026, 11, 9)  # Sunday belongs to the week before


def test_epoch_ms_handles_z_and_naive_times():
    assert epoch_ms("2026-01-01T00:00:00Z") == epoch_ms("2026-01-01T00:00:00") == 1767225600000
    assert epoch_ms(None) == 0


# -- load_store ----------------------------------------------------------------


async def test_load_store_end_to_end(settings):
    with respx.mock(assert_all_called=True, assert_all_mocked=True) as mock:
        def rows(table, data):
            return mock.get(f"{URL}/rest/v1/{table}").mock(return_value=httpx.Response(200, json=data))

        profiles = mock.get(f"{URL}/rest/v1/profiles").mock(
            side_effect=lambda request: httpx.Response(
                200,
                json=[{"id": "u1", "username": "Ana", "aura_points": 12}]
                if request.url.params["id"] == "eq.u1"
                else [{"id": "u2", "username": "Bea"}],
            )
        )
        rows("items", [{"id": "i1", "name": "Tee", "category": "top", "image_url": "u1/wardrobe/t.jpg"}])
        rows("outfits", [])
        rows("clashes", [{"id": "c1", "status": "voting", "theme": "denim", "title": "Denim"}])
        rows("submissions", [{"id": "s1", "user_id": "u2", "clash_id": "c1"}])
        votes = rows("aura_duel_votes", [])
        rows("aura_vote_critiques", [])
        mirrors = rows("aura_mirror_photos", [])
        rewards = rows("aura_rewards", [])
        rows("aura_practice_votes", [{"pair_key": "met-01:met-02"}])
        rows("aura_coin_wallets", [{"user_id": "u1", "paid_coins": 3, "last_free_used_on": None}])
        rows("aura_wears", [])
        mock.post(f"{URL}/rest/v1/rpc/aura_public_vote_totals").mock(
            return_value=httpx.Response(200, json=[{"submission_id": "s1", "vote_count": 2}])
        )
        mock.post(f"{URL}/rest/v1/rpc/aura_taste_match").mock(
            return_value=httpx.Response(200, json={"unlocked": True, "votes": 9, "match_percent": 80})
        )
        sign = mock.post(f"{URL}/storage/v1/object/sign/aura-media").mock(
            return_value=httpx.Response(200, json=[{"path": "u1/wardrobe/t.jpg", "signedURL": "/object/sign/aura-media/t?token=1"}])
        )
        async with httpx.AsyncClient() as http:
            store = await load_store(Supabase(settings, http), "tok", USER, NOW)

    assert store["name"] == "Ana"
    assert store["minPieces"] == rules.MIN_OUTFIT_PIECES
    # one piece in the wardrobe, no votes, no looks of their own
    assert [(quest["key"], quest["done"]) for quest in store["starter"]] == [("vote", False), ("piece", True), ("look", False)]
    assert store["wardrobe"][0]["image_url"] == f"{URL}/storage/v1/object/sign/aura-media/t?token=1"
    assert store["entries"][0]["name"] == "Bea" and store["entries"][0]["votes"] == 2
    assert store["tasteMatch"]["match_percent"] == 80
    assert sign.call_count == 1
    # Votes are read as this voter; the mirror gallery is the newest of their own photos.
    assert votes.calls.last.request.url.params["voter_id"] == "eq.u1"
    assert mirrors.calls.last.request.url.params["user_id"] == "eq.u1"
    assert mirrors.calls.last.request.url.params["order"] == "created_at.desc"
    assert profiles.call_count == 2  # own profile, then the authors
    # Lesson and exam refs come in one ledger query.
    assert any(call.request.url.params.get("kind") == 'in.("lesson","exam")' for call in rewards.calls)
    assert store["practiceVotes"] == ["met-01:met-02"]
    assert isinstance(store["closetToday"], dict) and "itemIds" in store["closetToday"]


def test_shape_store_precomputes_closet_today():
    store = shape({
        "items": [
            {"id": "t1", "name": "Silk blouse", "category": "top"},
            {"id": "b1", "name": "Wool trousers", "category": "bottom"},
            {"id": "s1", "name": "Loafers", "category": "shoes"},
        ],
        "wears": [],
    })
    assert sorted(store["closetToday"]["itemIds"]) == ["b1", "s1", "t1"]
    assert store["closetToday"]["reason"] == "today"


def test_starter_quests_come_from_the_ledger_and_the_earn_table_lists_them():
    store = shape({"starter": [{"ref": "starter:vote"}, {"ref": "starter:look"}]})
    assert [quest["done"] for quest in store["starter"]] == [True, False, True]
    row = next(row for row in store["earn"] if row["label"] == "Finish the starter quests")
    assert row["amount"] == "+50"


def test_featured_id_prefers_this_weeks_job_theme_then_newest_open_theme():
    from aura.state import featured_id

    now = datetime(2026, 11, 17, tzinfo=timezone.utc)  # 2026-W47
    slot = lambda n, status="open": {"id": f"s{n}", "auto_slot": f"2026-W47-{n}", "status": status, "challenge_type": "theme"}
    old = {"id": "old", "auto_slot": "2026-W46-1", "status": "open", "challenge_type": "theme"}
    assert featured_id([old, slot(2), slot(1, "settled"), slot(3, "voting")], now) == "s2"
    themes = [
        old,
        {"id": "a", "status": "open", "challenge_type": "theme", "created_at": "2026-11-01"},
        {"id": "b", "status": "open", "challenge_type": "theme", "created_at": "2026-11-05"},
        {"id": "d", "status": "open", "challenge_type": "duel", "created_at": "2026-11-10"},
    ]
    assert featured_id(themes, now) == "b"
    assert featured_id([{"id": "d", "status": "open", "challenge_type": "duel"}], now) is None



def test_featured_id_skips_a_challenge_that_can_no_longer_become_a_duel():
    from aura.state import featured_id

    now = datetime(2026, 11, 20, tzinfo=timezone.utc)  # Friday of 2026-W47
    shut = {"id": "s1", "auto_slot": "2026-W47-1", "status": "open", "challenge_type": "theme", "entries_close_at": "2026-11-19T00:00:00+00:00"}
    other = {"id": "s2", "auto_slot": "2026-W47-2", "status": "open", "challenge_type": "theme", "entries_close_at": "2026-11-21T00:00:00+00:00"}
    assert featured_id([shut, other], now, {"s1": 1}) == "s2"  # entries shut with one look: skipped
    assert featured_id([shut, other], now, {"s1": 2}) == "s1"  # two looks: still a duel to judge
    assert featured_id([shut], now, {}) is None  # Home shows the between-issues cover

async def test_missing_practice_table_gives_no_votes_instead_of_failing(settings):
    with respx.mock(assert_all_mocked=True) as mock:
        mock.get(f"{URL}/rest/v1/aura_practice_votes").mock(
            return_value=httpx.Response(404, json={"message": "relation does not exist", "code": "42P01"})
        )
        async with httpx.AsyncClient() as http:
            from aura.state import optional_select

            assert await optional_select(Supabase(settings, http), "aura_practice_votes", "tok", "pair_key") == []


@pytest.mark.parametrize(
    ("raw_value", "hours"),
    [("01:00:00", 1), ("24:00:00", 24), ("168:00:00", 168), ("3 days", 72), ("1 day 06:00:00", 30), (None, None), ("junk", None)],
)
def test_duration_hours_reads_postgres_intervals(raw_value, hours):
    assert duration_hours(raw_value) == hours


def test_a_waiting_duel_shows_its_clash_length():
    raw = {"clashes": [{"id": "d", "status": "open", "title": "Go", "challenge_type": "duel", "duration": "24:00:00", "max_entries": 2}]}
    (duel,) = shape(raw)["challenges"]
    assert duel["duration_hours"] == 24 and duel["time"] == "Runs 24h once full"


def test_unlocks_follow_the_level():
    fresh = shape()
    assert fresh["unlocks"] == {"closet": False, "vote": False, "clash": False, "createClash": False, "duel": False, "layered": False}
    assert "clashMinLevel" not in fresh and fresh["duelMinLevel"] == 2 and fresh["clashUnlocked"] is False
    assert shape({"profile": {"aura_points": 99}})["unlocks"]["closet"] is False
    one = shape({"profile": {"aura_points": 100}})
    assert one["unlocks"] == {"closet": True, "vote": False, "clash": False, "createClash": False, "duel": False, "layered": False}
    # live voting and entering open with Chapter I, placement, or grandfathering
    for raw in ({"school": [{"ref": "exam:c1"}]}, {"profile": {"placement_passed": True}}, {"profile": {"clash_grandfathered": True}}):
        opened = shape(raw)
        assert opened["unlocks"]["vote"] is True
        assert opened["unlocks"]["clash"] is True and opened["clashUnlocked"] is True
    # creating opens with Chapter II or grandfathering, never with Chapter I alone
    assert shape({"school": [{"ref": "exam:c1"}]})["unlocks"]["createClash"] is False
    for raw in ({"school": [{"ref": "exam:c2"}]}, {"profile": {"clash_grandfathered": True}}):
        assert shape(raw)["unlocks"]["createClash"] is True
    assert shape({"profile": {"aura_points": 500}})["unlocks"]["duel"] is True
    assert shape({"profile": {"aura_points": 1300}})["unlocks"]["layered"] is True
    # no "already played" fallback: a vote below level 1 opens nothing
    assert shape({"votes": [{"pair_key": "a:b"}]})["unlocks"]["clash"] is False


def test_calibration_and_placement_come_from_the_profile():
    fresh = shape()
    assert fresh["calibration"] == {"done": False, "skill": None, "motivation": None, "aesthetic": None, "goal": None}
    assert fresh["placement"] == {"eligible": False, "taken": False, "passed": False}
    profile = {"skill_level": 3, "motivation": "eye", "aesthetic": "editorial", "daily_goal": "regular",
               "calibrated_at": "2026-11-25T10:00:00Z"}
    store = shape({"profile": profile})
    assert store["calibration"] == {"done": True, "skill": 3, "motivation": "eye", "aesthetic": "editorial", "goal": "regular"}
    assert store["placement"] == {"eligible": True, "taken": False, "passed": False}
    assert shape({"profile": {**profile, "skill_level": 2}})["placement"]["eligible"] is False
    assert shape({"profile": profile, "school": [{"ref": "lesson:c1-l1"}]})["placement"]["eligible"] is False
    assert shape({"profile": profile, "school": [{"ref": "lesson:c2-l1"}]})["placement"]["eligible"] is True
    taken = shape({"profile": {**profile, "placement_taken_at": "2026-11-25T11:00:00Z", "placement_passed": False}})
    assert taken["placement"] == {"eligible": False, "taken": True, "passed": False}


def test_a_passed_placement_counts_chapter_one_as_done(monkeypatch):
    from aura import lessons

    manifest = {"units": [
        {"id": "c1", "title": "One", "lessons": [{"id": "c1-l1", "title": "A", "ready": True}, {"id": "c1-l2", "title": "B", "ready": True}],
         "exam": {"id": "c1-exam", "title": "E", "issues": [], "items": [], "ready": True}},
        {"id": "c2", "title": "Two", "lessons": [{"id": "c2-l1", "title": "C", "ready": True}], "exam": None},
    ]}
    monkeypatch.setattr(lessons, "load_manifest", lambda path=None: manifest)
    passed = shape({"profile": {"skill_level": 4, "placement_taken_at": "2026-11-25T11:00:00Z", "placement_passed": True}})
    school = passed["school"]
    assert school["current"] == "c2-l1" and school["lessonsDone"] == 2 and school["judge"] is False
    c1 = school["units"][0]
    assert c1["skipped"] is True and all(row["done"] for row in c1["lessons"]) and c1["exam"]["passed"] is True
    assert not school["units"][1]["lessons"][0]["done"]
    failed = shape({"profile": {"skill_level": 4, "placement_taken_at": "2026-11-25T11:00:00Z", "placement_passed": False}})
    assert failed["school"]["current"] == "c1-l1" and "skipped" not in failed["school"]["units"][0]
