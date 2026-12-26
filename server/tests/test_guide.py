"""The starter quests, the next move and the crowd split (aura/guide.py)."""

from __future__ import annotations

import pytest

from aura import guide, rules


def quests(paid=(), voted=False, piece=False, look=False):
    return guide.starter_quests(paid, has_voted=voted, has_piece=piece, has_look=look)


SCHOOL = {
    "units": [{"id": "u1", "lessons": [{"id": "u1-l1"}, {"id": "u1-l2"}], "exam": {"id": "u1-exam"}}],
    "current": "u1-l1", "judge": False, "lessonsDone": 0,
}


def store(**over):
    base = {
        "starter": quests(),
        "matchups": [],
        "wardrobe": [],
        "challenges": [],
        "lobby": {},
        "today": {"votes": 0, "voteCap": 15, "entries": 0, "entryCap": 3},
        "level": {"level": 1},
        "unlocks": {"closet": True, "clash": True, "duel": False, "layered": False},
        "calibration": {"done": True},
        "streak": 0,
        "mirrorToday": True,
    }
    return {**base, **over}


DUEL_OPEN = {"closet": True, "clash": True, "createClash": True, "duel": True, "layered": False}
LOCKED = {"closet": False, "clash": False, "duel": False, "layered": False}
TWO = [{"id": "w1"}, {"id": "w2"}]
OPEN = {"challenges": [{"id": "c1", "title": "Denim after dark", "prize": "+40 AURA"}], "lobby": {"c1": {"canEnter": True}}}
ALL_DONE = quests(paid=["starter:vote", "starter:piece", "starter:look"])


# -- starter quests ------------------------------------------------------------


def test_starter_quests_are_in_loop_order_with_the_rule_amounts():
    rows = quests()
    assert [row["key"] for row in rows] == ["vote", "piece", "look"]
    assert [row["reward"] for row in rows] == [rules.STARTER_REWARDS[key] for key in ("vote", "piece", "look")]
    assert not any(row["done"] for row in rows)


def test_a_quest_is_done_when_paid_or_already_done_before_the_bonus_existed():
    assert [row["done"] for row in quests(paid=["starter:piece"])] == [False, True, False]
    assert [row["done"] for row in quests(voted=True, look=True)] == [True, False, True]


def test_vote_and_piece_alone_reach_level_one_but_not_the_duel_level():
    first_two = rules.STARTER_REWARDS["vote"] + rules.VOTE_REWARD + rules.STARTER_REWARDS["piece"]
    assert rules.level_for(first_two)["level"] == 0  # 27 AURA: lessons and an entry carry on to 100


# -- next move -----------------------------------------------------------------


def test_new_player_judges_first_when_a_duel_is_open():
    move = guide.next_move(store(matchups=[{"pairKey": "a:b"}]))
    assert (move["key"], move["view"], move["reward"]) == ("first-vote", "Battle", "+10 AURA")


def test_new_player_with_no_duel_adds_a_piece():
    move = guide.next_move(store())
    assert (move["key"], move["modal"], move["reward"]) == ("first-piece", "add-item", "+15 AURA")


def test_first_lesson_comes_before_the_first_vote():
    move = guide.next_move(store(school=SCHOOL, matchups=[{"pairKey": "a:b"}]))
    assert (move["key"], move["view"]) == ("lesson", "Learn")
    assert "streak" in move["body"]
    after = guide.next_move(store(school={**SCHOOL, "lessonsDone": 1}, matchups=[{"pairKey": "a:b"}]))
    assert after["key"] == "first-vote"


def test_lesson_move_needs_a_lesson_not_an_exam():
    exam_next = {**SCHOOL, "current": "u1-exam", "lessonsDone": 2}
    assert guide.next_move(store(school=exam_next, matchups=[{}]))["key"] == "first-vote"
    assert guide.next_move(store(starter=ALL_DONE, school=exam_next))["key"] == "return"


def test_lesson_move_is_the_fallback_when_nothing_else_pays():
    quiet = store(starter=ALL_DONE, school={**SCHOOL, "lessonsDone": 1, "current": "u1-l2"})
    assert guide.next_move(quiet)["key"] == "lesson"


def test_first_look_needs_only_an_open_challenge():
    done_two = quests(paid=["starter:vote", "starter:piece"])
    move = guide.next_move(store(starter=done_two, **OPEN))
    assert (move["key"], move["enter"], move["reward"]) == ("first-look", "c1", "+25 AURA")
    assert "Denim after dark" in move["body"]
    # nothing to enter: fall through to what is possible instead of a dead button
    assert guide.next_move(store(starter=done_two, wardrobe=TWO))["key"] == "return"


def test_after_the_starters_paid_votes_come_first():
    move = guide.next_move(store(starter=ALL_DONE, matchups=[{}, {}], wardrobe=TWO, **OPEN))
    assert move["key"] == "judge" and "2 clashes are" in move["body"] and "15 of your votes" in move["body"]
    one = guide.next_move(store(starter=ALL_DONE, matchups=[{}]))
    assert "1 clash is" in one["body"]


def test_then_entering_then_free_judging():
    capped = {"votes": 15, "voteCap": 15, "entries": 0, "entryCap": 3}
    enter = guide.next_move(store(starter=ALL_DONE, matchups=[{}], wardrobe=TWO, today=capped, **OPEN))
    assert (enter["key"], enter["enter"]) == ("enter", "c1") and "+40 AURA" in enter["body"]
    spent = {"votes": 15, "voteCap": 15, "entries": 3, "entryCap": 3}
    free = guide.next_move(store(starter=ALL_DONE, matchups=[{}], wardrobe=TWO, today=spent, **OPEN))
    assert free["key"] == "judge-free" and free["reward"] == ""


def test_quiet_game_offers_a_duel_only_from_level_two():
    quiet = store(starter=ALL_DONE, wardrobe=TWO)
    assert guide.next_move(quiet)["key"] == "return"
    assert guide.next_move({**quiet, "judge": True})["key"] == "return"  # the badge no longer opens it
    create = guide.next_move({**quiet, "unlocks": {"closet": True, "clash": True, "duel": True}})
    assert (create["key"], create["modal"]) == ("create", "new-challenge")


def test_return_move_names_tomorrows_streak_bonus():
    move = guide.next_move(store(starter=ALL_DONE, wardrobe=TWO, streak=2, mirrorToday=True))
    assert "day 3" in move["body"] and f"+{rules.streak_reward(3)} AURA" in move["body"]
    owed = guide.next_move(store(starter=ALL_DONE, wardrobe=TWO, streak=2, mirrorToday=False))
    assert owed["key"] == "mirror" and owed["modal"] == "daily-fit"


def test_every_move_has_exactly_one_target():
    stores = [
        store(matchups=[{}]), store(), store(starter=ALL_DONE, matchups=[{}]),
        store(starter=ALL_DONE, wardrobe=TWO, **OPEN), store(starter=ALL_DONE, wardrobe=TWO),
        store(starter=ALL_DONE), store(starter=ALL_DONE, wardrobe=TWO, unlocks=DUEL_OPEN),
        store(school=SCHOOL), store(starter=ALL_DONE, school=SCHOOL),
    ]
    for case in stores:
        move = guide.next_move(case)
        assert sum(key in move for key in ("view", "modal", "enter")) == 1, move
        assert move["title"] and move["body"] and move["cta"]


def test_attach_adds_next_move():
    assert guide.attach(store())["nextMove"]["key"] == "first-piece"
    assert guide.attach(store(school=SCHOOL))["nextMove"]["key"] == "lesson"


# -- crowd split -----------------------------------------------------------------


@pytest.mark.parametrize(
    "raw, percent, verdict",
    [
        ({"picked": 1, "total": 1}, 100, "first"),
        ({"picked": 7, "total": 10}, 70, "with"),
        ({"picked": 2, "total": 4}, 50, "split"),
        ({"picked": 1, "total": 3}, 33, "against"),
    ],
)
def test_crowd_split_verdicts(raw, percent, verdict):
    split = guide.crowd_split(raw)
    assert (split["percent"], split["verdict"]) == (percent, verdict)


@pytest.mark.parametrize("raw", [None, [], {}, {"picked": 0, "total": 3}, {"picked": 4, "total": 3}, {"picked": "x", "total": 2}])
def test_crowd_split_rejects_malformed_replies(raw):
    assert guide.crowd_split(raw) is None


def test_first_look_goes_to_the_challenge_with_a_look_waiting_for_a_rival():
    from datetime import datetime, timezone

    from aura.matchmaking import add_rankings

    empty = {"id": "empty", "title": "Empty room", "status": "open", "entry_count": 0, "max_entries": 8}
    waiting = {"id": "waiting", "title": "One look in", "status": "open", "entry_count": 1, "max_entries": 8}
    shaped = store(
        starter=quests(paid=["starter:vote", "starter:piece"]),
        wardrobe=TWO,
        userId="me",
        votes=[],
        entries=[{"id": "e1", "user_id": "rival", "challenge_id": "waiting", "challenge_status": "open"}],
        challenges=[empty, waiting],
    )
    move = guide.next_move(add_rankings(shaped, datetime(2026, 11, 17, tzinfo=timezone.utc)))
    assert (move["key"], move["enter"]) == ("first-look", "waiting")


def test_first_look_goes_to_the_featured_challenge_over_an_empty_duel():
    from datetime import datetime, timezone

    from aura.matchmaking import add_rankings

    duel = {"id": "duel", "title": "Empty duel", "status": "open", "entry_count": 0, "max_entries": 2}
    hero = {"id": "hero", "title": "Weekly theme", "status": "open", "entry_count": 0, "max_entries": 8, "featured": True}
    shaped = store(
        starter=quests(paid=["starter:vote", "starter:piece"]),
        wardrobe=TWO,
        userId="me",
        votes=[],
        entries=[],
        challenges=[duel, hero],
    )
    move = guide.next_move(add_rankings(shaped, datetime(2026, 11, 17, tzinfo=timezone.utc)))
    assert (move["key"], move["enter"]) == ("first-look", "hero")


def test_practice_pairs_count_as_duels_for_the_first_vote_step():
    shaped = store(practice=[{"left": "met-01", "right": "met-02", "pairKey": "met-01:met-02"}])
    move = guide.next_move(shaped)
    assert (move["key"], move["view"]) == ("first-vote", "Battle")
    assert guide.next_move(store())["key"] != "first-vote"


def test_judge_message_counts_practice_pairs_with_real_duels():
    shaped = store(
        starter=ALL_DONE,
        matchups=[{}],
        practice=[{"pairKey": "a-01:a-02"}, {"pairKey": "a-01:a-03"}],
        today={"votes": 0, "voteCap": 15, "entries": 0, "entryCap": 3},
    )
    assert "3 clashes are waiting" in guide.next_move(shaped)["body"]


def test_a_player_with_no_pieces_can_still_enter_a_first_look():
    done_two = quests(paid=["starter:vote", "starter:piece"])
    move = guide.next_move(store(starter=done_two, **OPEN))
    assert (move["key"], move["enter"]) == ("first-look", "c1")


# -- tutorial -------------------------------------------------------------------


def test_tutorial_runs_calibrate_lesson_piece_vote_clash_in_order():
    fresh = guide.tutorial(store(**OPEN))
    assert [step["key"] for step in fresh["steps"]] == list(guide.TUTORIAL_STEPS) == ["calibrate", "lesson", "piece", "vote", "enter"]
    steps = {step["key"]: step for step in fresh["steps"]}
    assert fresh["current"] == "lesson" and steps["enter"]["enter"] == "c1" and steps["enter"]["create"] is False
    assert steps["vote"]["ready"] and "ready" not in steps["enter"] and "enter" not in steps["vote"]
    learned = {**OPEN, "school": {**SCHOOL, "lessonsDone": 1}}
    assert guide.tutorial(store(**learned))["current"] == "piece"
    assert guide.tutorial(store(**OPEN, calibration={"done": False}))["current"] == "calibrate"
    pieced = guide.tutorial(store(**learned, wardrobe=[{"id": "w1"}]))
    assert pieced["current"] == "vote" and pieced["steps"][2]["done"]
    voted = guide.tutorial(store(**learned, wardrobe=[{"id": "w1"}], practiceVotes=["p1"]))
    assert voted["current"] == "enter"
    quest = guide.tutorial(store(**learned, starter=quests(paid=["starter:piece"])))
    assert quest["steps"][2]["done"]


def test_tutorial_hides_the_locked_steps_below_level_one():
    locked = guide.tutorial(store(unlocks=LOCKED, **OPEN))
    assert [step["key"] for step in locked["steps"]] == ["calibrate", "lesson", "vote"] and locked["current"] == "lesson"
    after = guide.tutorial(store(unlocks=LOCKED, school={**SCHOOL, "lessonsDone": 1}))
    assert after["current"] == "vote"


def test_tutorial_holds_the_entry_step_until_chapter_one():
    closet_only = {"closet": True, "clash": False, "duel": True, "layered": False}
    steps = guide.tutorial(store(unlocks=closet_only, **OPEN))["steps"]
    assert [step["key"] for step in steps] == ["calibrate", "lesson", "piece", "vote"]


def test_next_move_below_level_one_judges_but_never_opens_the_wardrobe_or_an_entry():
    locked = dict(unlocks=LOCKED, matchups=[{}], **OPEN)
    assert guide.next_move(store(school={**SCHOOL, "newLeft": 2}, **locked))["view"] == "Learn"
    done_today = guide.next_move(store(school={**SCHOOL, "lessonsDone": 1, "newLeft": 0}, **locked))
    assert (done_today["key"], done_today["view"]) == ("judge", "Battle")
    quiet = guide.next_move(store(unlocks=LOCKED, mirrorToday=False))
    assert quiet["view"] == "Learn"


def test_next_move_never_offers_an_entry_before_chapter_one():
    closet_only = {"closet": True, "clash": False, "duel": True, "layered": False}
    move = guide.next_move(store(unlocks=closet_only, starter=ALL_DONE, wardrobe=TWO, **OPEN))
    assert not move.get("enter") and move["key"] not in ("enter", "first-look", "create")


def test_tutorial_steps_come_from_what_the_player_has():
    done = guide.tutorial(store(starter=ALL_DONE, school={**SCHOOL, "lessonsDone": 1}, practiceVotes=["p1"]))
    assert all(step["done"] for step in done["steps"]) and done["current"] is None
    practiced = guide.tutorial(store(practiceVotes=["p1"]))
    assert practiced["steps"][3]["done"]
    entered = guide.tutorial(store(entries=[{"id": "e1"}]))
    assert entered["steps"][4]["done"]


def test_tutorial_enter_ignores_other_players_entries():
    other_only = guide.tutorial(store(userId="me", entries=[{"id": "e1", "user_id": "rival"}]))
    assert other_only["steps"][4]["done"] is False
    own_entry = guide.tutorial(store(userId="me", entries=[{"id": "e1", "user_id": "rival"}, {"id": "e2", "user_id": "me"}]))
    assert own_entry["steps"][4]["done"] is True


def test_tutorial_enters_the_clash_with_a_look_waiting_first():
    lobby = {"c1": {"canEnter": True, "looks": 0}, "c2": {"canEnter": True, "looks": 1}}
    challenges = [{"id": "c1"}, {"id": "c2"}]
    assert guide.tutorial(store(challenges=challenges, lobby=lobby))["steps"][4]["enter"] == "c2"


def test_tutorial_offers_a_new_duel_only_from_level_two():
    ready = {"school": {**SCHOOL, "lessonsDone": 1}, "practiceVotes": ["p1"], "wardrobe": [{"id": "w1"}]}
    early = guide.tutorial(store(**ready, judge=True))
    assert early["current"] == "enter" and early["steps"][4]["enter"] is None and not early["steps"][4]["create"]
    assert guide.tutorial(store(**ready, unlocks=DUEL_OPEN))["steps"][4]["create"]


def test_duel_tutorial_unlocks_at_level_two_and_reads_the_players_duels():
    assert not guide.duel_tutorial(store(judge=True))["unlocked"]
    fresh = guide.duel_tutorial(store(unlocks=DUEL_OPEN))
    assert fresh["unlocked"] and fresh["current"] == "create"
    made = store(unlocks=DUEL_OPEN, challenges=[{"id": "d1", "mine": True}, {"id": "c1"}],
                 lobby={"d1": {"canEnter": True}, "c1": {"canEnter": True}})
    step = guide.duel_tutorial(made)
    assert step["current"] == "own" and step["steps"][1]["enter"] == "d1"
    made["lobby"]["d1"]["entered"] = True
    assert guide.duel_tutorial(made)["current"] is None


def test_attach_adds_tutorial():
    attached = guide.attach(store())
    assert attached["tutorial"]["current"] == "lesson"
    assert attached["tutorial"]["milestones"] == {
        "lessonDone": False,
        "examReady": False,
        "wardrobeReady": False,
        "clashSettled": False,
        "clashPending": False,
        "hasOwnWin": False,
    }


def test_tutorial_milestones_track_lesson_exam_wardrobe_and_settled_clash():
    school_exam = {
        "lessonsDone": 1,
        "units": [{"id": "c1", "lessons": [], "exam": {"id": "c1-exam", "unlocked": True, "ready": True, "passed": False}}],
    }
    shaped = store(
        userId="me",
        school=school_exam,
        wardrobe=[{"id": "w1"}],
        challenges=[{"id": "ch-live", "live": False}, {"id": "ch-old", "live": False}],
        entries=[
            {"id": "e-pending", "user_id": "me", "challenge_id": "ch-live", "challenge_status": "open"},
            {"id": "e-done", "user_id": "me", "challenge_id": "ch-old", "challenge_status": "settled"},
        ],
        settledResults=[{"id": "ch-old", "mine": False}],
    )
    m = guide.tutorial_milestones(shaped)
    assert m == {
        "lessonDone": True,
        "examReady": True,
        "wardrobeReady": True,
        "clashSettled": True,
        "clashPending": True,
        "hasOwnWin": False,
    }
