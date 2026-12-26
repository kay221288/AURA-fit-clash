"""Level gates, the share-link vote bypass, calibration and the placement check (routes + pure logic)."""

from __future__ import annotations

import json
import re

import httpx
import pytest

from aura import lessons, onboarding, rules

from conftest import AUTH, SUPABASE, USER_ID

REST = f"{SUPABASE}/rest/v1"
CLASH_ID = "44444444-4444-4444-8444-444444444444"
OTHER_CLASH = "55555555-5555-4555-8555-555555555555"
LEFT = "22222222-2222-4222-8222-222222222222"
RIGHT = "33333333-3333-4333-8333-333333333333"


def body_of(route) -> dict:
    return json.loads(route.calls.last.request.content)


class Db:
    """Per-table rows the mocked REST layer answers with."""

    def __init__(self, supabase, **tables):
        self.tables = {"profiles": [{"id": USER_ID, "aura_points": 0}], **tables}
        supabase.get(url__regex=rf"{re.escape(REST)}/\w+").mock(side_effect=self.answer)
        self.calls = []

    def answer(self, request):
        table = request.url.path.rsplit("/", 1)[1]
        self.calls.append(table)
        return httpx.Response(200, json=self.tables.get(table, []))


def at(points: int) -> list[dict]:
    return [{"id": USER_ID, "aura_points": points}]


# -- level gates -----------------------------------------------------------------


@pytest.mark.real_level
@pytest.mark.parametrize(
    "call",
    [
        lambda c: c.post("/api/items", headers=AUTH, data={"name": "Tee", "category": "top"}),
        lambda c: c.post("/api/items/detect", headers=AUTH, files={"image": ("a.jpg", b"x", "image/jpeg")}),
        lambda c: c.post("/api/items/cutout", headers=AUTH, files={"image": ("a.jpg", b"x", "image/jpeg")}),
        lambda c: c.post("/api/items/tidy-image", headers=AUTH, files={"image": ("a.jpg", b"x", "image/jpeg")}),
    ],
)
def test_level_zero_is_refused_with_a_403(client, supabase, call):
    Db(supabase, profiles=at(99))
    response = call(client)
    assert response.status_code == 403 and response.json()["detail"].startswith("Reach level 1 to ")


@pytest.mark.real_level
def test_level_one_passes_the_gate(client, supabase):
    Db(supabase, profiles=at(100))
    supabase.post(f"{REST}/rpc/aura_add_item").mock(return_value=httpx.Response(200, json={"id": LEFT}))
    response = client.post("/api/items", headers=AUTH, data={"name": "Tee", "category": "top"})
    assert response.status_code == 200


@pytest.mark.real_level
def test_live_voting_needs_chapter_one(client, supabase):
    Db(supabase, profiles=at(0))
    pair = {"left": LEFT, "right": RIGHT, "winner": LEFT}
    res = client.post("/api/votes", headers=AUTH, json=pair)
    assert res.status_code == 403 and res.json()["detail"] == "Finish Chapter I to vote in clashes."


@pytest.mark.real_level
def test_chapter_one_opens_live_voting(client, supabase):
    Db(supabase, profiles=at(100), aura_rewards=[{"ref": "exam:c1"}])
    vote = supabase.post(f"{REST}/rpc/aura_cast_vote").mock(return_value=httpx.Response(200, json={"id": "v1"}))
    supabase.post(f"{REST}/rpc/aura_pair_split").mock(return_value=httpx.Response(200, json={"picked": 1, "total": 1}))
    pair = {"left": LEFT, "right": RIGHT, "winner": LEFT}
    assert client.post("/api/votes", headers=AUTH, json=pair).status_code == 200
    assert vote.call_count == 1


@pytest.mark.real_level
@pytest.mark.parametrize(
    "path, data, message",
    [
        ("/api/entries", {"data": {"challenge_id": CLASH_ID}}, "Finish Chapter I to enter a clash."),
        ("/api/challenges", {"json": {"theme": "everyday"}}, "Finish Chapter II to create a clash."),
    ],
)
def test_entering_needs_chapter_one_and_creating_needs_chapter_two(client, supabase, path, data, message):
    Db(supabase, profiles=at(5000))
    response = client.post(path, headers=AUTH, **data)
    assert response.status_code == 403 and response.json()["detail"] == message


@pytest.mark.real_level
@pytest.mark.parametrize("tables", [
    {"aura_rewards": [{"ref": "exam:c2"}]},
    {"profiles": [{"id": USER_ID, "clash_grandfathered": True}]},
])
def test_chapter_two_or_grandfathering_passes_the_create_gate(client, supabase, tables):
    Db(supabase, **tables)
    duel = supabase.post(f"{REST}/rpc/aura_create_duel").mock(return_value=httpx.Response(200, json={"id": CLASH_ID}))
    assert client.post("/api/challenges", headers=AUTH, json={"theme": "everyday"}).status_code == 200
    assert duel.called


# -- calibration -------------------------------------------------------------------


GOOD = {"skill": 3, "motivation": "eye", "aesthetic": "editorial", "goal": "regular"}


def test_calibration_calls_the_rpc_as_the_player_and_returns_the_store(client, supabase):
    Db(supabase, profiles=[{"id": USER_ID, "aura_points": 0, "skill_level": 3, "calibrated_at": "2026-11-25T00:00:00Z"}])
    rpc = supabase.post(f"{REST}/rpc/aura_set_calibration").mock(return_value=httpx.Response(204))
    supabase.post(url__regex=rf"{re.escape(REST)}/rpc/\w+").mock(return_value=httpx.Response(200, json=[]))
    response = client.post("/api/calibration", headers=AUTH, json=GOOD)
    assert response.status_code == 200
    assert body_of(rpc) == {"p_skill": 3, "p_motivation": "eye", "p_aesthetic": "editorial", "p_goal": "regular"}
    assert rpc.calls.last.request.headers["authorization"] == "Bearer player-jwt"
    store = response.json()["store"]
    assert store["calibration"]["done"] is True and "unlocks" in store and "placement" in store


@pytest.mark.parametrize("change", [{"skill": 5}, {"skill": 0}, {"motivation": "x"}, {"aesthetic": ""}, {"goal": "never"}])
def test_calibration_rejects_answers_outside_the_options(client, supabase, change):
    rpc = supabase.post(f"{REST}/rpc/aura_set_calibration").mock(return_value=httpx.Response(204))
    response = client.post("/api/calibration", headers=AUTH, json={**GOOD, **change})
    assert response.status_code == 422 and rpc.call_count == 0


# -- placement ----------------------------------------------------------------------

ELIGIBLE = [{"id": USER_ID, "aura_points": 0, "skill_level": 3, "calibrated_at": "2026-11-25T00:00:00Z"}]


def placement_env(supabase, profiles=ELIGIBLE, rewards=()):
    db = Db(supabase, profiles=profiles, aura_rewards=list(rewards))
    record = supabase.post(f"{REST}/rpc/aura_record_placement").mock(return_value=httpx.Response(200, json=100))
    supabase.post(url__regex=rf"{re.escape(REST)}/rpc/\w+").mock(return_value=httpx.Response(200, json=[]))
    return db, record


def right_answers(user_id: str) -> dict[str, str]:
    placement = lessons.load_placement()
    return {item["id"]: ("1" if (item["key"] == "A") != onboarding.swapped(user_id, item["id"]) else "2") for item in placement["items"]}


def test_placement_content_is_built_with_three_items():
    placement = lessons.load_placement()
    assert [item["id"] for item in placement["items"]] == ["p1", "p2", "p3"]
    assert all(item["key"] in ("A", "B") and len(item["images"]) == 2 for item in placement["items"])
    assert "swatches" in placement["items"][1]["images"][0] and "svg" in placement["items"][0]["images"][0]


def test_the_manifest_carries_keyless_placement_pictures_only():
    manifest = json.loads((lessons.Path(__file__).resolve().parents[2] / "lessons" / "manifest.json").read_text())
    shown = manifest["placement"]["items"]
    assert [item["id"] for item in shown] == ["p1", "p2", "p3"]
    assert not any(set(item) - {"id", "images"} for item in shown)
    assert "placement" not in lessons.public_manifest(manifest)


def test_placement_get_returns_items_without_keys(client, supabase):
    placement_env(supabase)
    response = client.get("/api/placement", headers=AUTH)
    assert response.status_code == 200
    data = response.json()
    assert [item["id"] for item in data["items"]] == ["p1", "p2", "p3"]
    for item in data["items"]:
        assert [option["id"] for option in item["options"]] == ["1", "2"] and set(item) == {"id", "options"}
    assert '"key"' not in response.text


def test_the_picture_order_is_per_player_and_stable(client, supabase):
    placement_env(supabase)
    first = client.get("/api/placement", headers=AUTH).json()
    assert client.get("/api/placement", headers=AUTH).json() == first
    canonical = lessons.load_placement()["items"]
    shown_first = [item["options"][0]["image"] == canon["images"][0] for item, canon in zip(first["items"], canonical)]
    assert shown_first == [not onboarding.swapped(USER_ID, canon["id"]) for canon in canonical]
    others = [f"{n:08d}-0000-4000-8000-000000000000" for n in range(40)]
    patterns = {tuple(onboarding.swapped(uid, item["id"]) for item in canonical) for uid in others}
    assert len(patterns) > 1  # not the same order for everyone


@pytest.mark.parametrize(
    "profile,rewards",
    [
        ({"skill_level": 2}, []),
        ({"skill_level": None}, []),
        ({"skill_level": 4, "placement_taken_at": "2026-11-25T00:00:00Z", "placement_passed": False}, []),
        ({"skill_level": 4}, [{"ref": "lesson:c1-l1"}]),
        ({"skill_level": 4}, [{"ref": "exam:c1"}]),
        ({"skill_level": 4}, [{"ref": "exam:c1-exam"}]),
    ],
)
def test_placement_is_403_unless_eligible(client, supabase, profile, rewards):
    _, record = placement_env(supabase, profiles=[{"id": USER_ID, "aura_points": 0, **profile}], rewards=rewards)
    assert client.get("/api/placement", headers=AUTH).status_code == 403
    response = client.post("/api/placement", headers=AUTH, json={"answers": {}})
    assert response.status_code == 403 and record.call_count == 0


def test_a_chapter_two_lesson_does_not_close_placement(client, supabase):
    placement_env(supabase, rewards=[{"ref": "lesson:c2-l1"}])
    assert client.get("/api/placement", headers=AUTH).status_code == 200


def test_placement_pass_pays_through_the_service_function(client, supabase):
    _, record = placement_env(supabase)
    response = client.post("/api/placement", headers=AUTH, json={"answers": right_answers(USER_ID)})
    assert response.status_code == 200
    data = response.json()
    assert (data["score"], data["total"], data["passed"], data["paid"]) == (3, 3, True, 100)
    assert "store" in data and "key" not in data and "answers" not in data
    assert body_of(record) == {"p_user_id": USER_ID, "p_passed": True}
    assert record.calls.last.request.headers["authorization"] == "Bearer service"


def test_placement_grades_by_undoing_the_players_order(client, supabase):
    _, record = placement_env(supabase)
    record.mock(return_value=httpx.Response(200, json=0))
    right = right_answers(USER_ID)
    wrong = {key: ("2" if value == "1" else "1") for key, value in right.items()}
    for answers, score in ((wrong, 0), ({**right, "p2": wrong["p2"]}, 2), ({**right, "p1": "9"}, 2), ({}, 0)):
        data = client.post("/api/placement", headers=AUTH, json={"answers": answers}).json()
        assert (data["score"], data["passed"], data["paid"]) == (score, False, 0)
        assert body_of(record)["p_passed"] is False


def test_the_user_id_comes_from_the_token_not_the_body(client, supabase):
    _, record = placement_env(supabase)
    client.post("/api/placement", headers=AUTH, json={"answers": right_answers(USER_ID), "user_id": "someone-else"})
    assert body_of(record)["p_user_id"] == USER_ID


# -- pure helpers ---------------------------------------------------------------------


def test_grade_is_the_inverse_of_the_shown_order():
    placement = lessons.load_placement()
    for uid in (USER_ID, "99999999-9999-4999-8999-999999999999"):
        shown = onboarding.public_items(placement, uid)
        picks = {}
        for item, canon in zip(shown["items"], placement["items"]):
            right_image = canon["images"][0 if canon["key"] == "A" else 1]
            picks[item["id"]] = next(option["id"] for option in item["options"] if option["image"] == right_image)
        assert onboarding.grade(placement, uid, picks) == {"score": 3, "total": 3, "passed": True}


def test_placement_state_rules():
    done = [{"ref": "lesson:c1-l1"}]
    assert onboarding.placement_state({"skill_level": rules.PLACEMENT_MIN_SKILL}, [])["eligible"] is True
    assert onboarding.placement_state({"skill_level": 3}, ["lesson:c1-l2"])["eligible"] is False
    assert onboarding.placement_state({"skill_level": 4}, ["exam:c1"])["eligible"] is False
    assert onboarding.placement_state({"skill_level": 3}, ["starter:vote", "lesson:c2-l1"])["eligible"] is True
    assert onboarding.placement_state(None, [])["eligible"] is False
    assert done  # keep the fixture shape documented


def test_the_placement_key_file_is_never_served(settings, tmp_path):
    """Only lessons/images is public; lessons/placement.json (the answer key) sits one folder up."""
    from dataclasses import replace

    from fastapi.testclient import TestClient

    from aura.main import create_app

    site = tmp_path / "site"
    site.mkdir()
    (site / "index.html").write_text("<!doctype html><title>AURA</title>", encoding="utf-8")
    lessons_dir = tmp_path / "lessons"
    (lessons_dir / "images").mkdir(parents=True)
    (lessons_dir / "images" / "c1-x1.webp").write_bytes(b"RIFF")
    (lessons_dir / "placement.json").write_text('{"items": [{"id": "p1", "answer": "A"}]}', encoding="utf-8")
    app = create_app(replace(settings, static_dir=site, lessons_dir=lessons_dir), start_jobs=False)
    with TestClient(app) as client:
        assert client.get("/lessons/c1-x1.webp").status_code == 200
        for path in ("/lessons/placement.json", "/lessons/../placement.json", "/lessons/%2e%2e/placement.json"):
            body = client.get(path).text
            assert '"answer"' not in body, path
