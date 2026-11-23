"""The starter quests, the next move and the crowd split (aura/guide.py)."""

from __future__ import annotations

import pytest

from aura import guide, rules


def quests(paid=(), voted=False, piece=False, look=False):
    return guide.starter_quests(paid, has_voted=voted, has_piece=piece, has_look=look)


def store(**over):
    base = {
        "starter": quests(),
        "matchups": [],
        "wardrobe": [],
        "challenges": [],
        "lobby": {},
        "today": {"votes": 0, "voteCap": 15, "entries": 0, "entryCap": 3},
        "level": {"level": 1},
        "streak": 0,
        "mirrorToday": True,
    }
    return {**base, **over}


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


def test_vote_and_piece_alone_stop_short_of_level_two():
    # Only a mirror photo pays the streak bonus now, so the entry is what levels a new player up.
    first_two = rules.STARTER_REWARDS["vote"] + rules.VOTE_REWARD + rules.STARTER_REWARDS["piece"]
    assert rules.level_for(first_two)["level"] == 1


# -- next move -----------------------------------------------------------------


def test_new_player_judges_first_when_a_duel_is_open():
    move = guide.next_move(store(matchups=[{"pairKey": "a:b"}]))
    assert (move["key"], move["view"], move["reward"]) == ("first-vote", "Battle", "+10 AURA")


def test_new_player_with_no_duel_adds_a_piece():
    move = guide.next_move(store())
    assert (move["key"], move["modal"], move["reward"]) == ("first-piece", "add-item", "+15 AURA")


def test_first_look_needs_a_piece_and_an_open_challenge():
    done_two = quests(paid=["starter:vote", "starter:piece"])
    move = guide.next_move(store(starter=done_two, wardrobe=TWO, **OPEN))
    assert (move["key"], move["enter"], move["reward"]) == ("first-look", "c1", "+25 AURA")
    assert "Denim after dark" in move["body"]
    # nothing to enter: fall through to what is possible instead of a dead button
    assert guide.next_move(store(starter=done_two, wardrobe=TWO))["key"] == "return"


def test_after_the_starters_paid_votes_come_first():
    move = guide.next_move(store(starter=ALL_DONE, matchups=[{}, {}], wardrobe=TWO, **OPEN))
    assert move["key"] == "judge" and "2 duels are" in move["body"] and "15 of your votes" in move["body"]
    one = guide.next_move(store(starter=ALL_DONE, matchups=[{}]))
    assert "1 duel is" in one["body"]


def test_then_entering_then_free_judging():
    capped = {"votes": 15, "voteCap": 15, "entries": 0, "entryCap": 3}
    enter = guide.next_move(store(starter=ALL_DONE, matchups=[{}], wardrobe=TWO, today=capped, **OPEN))
    assert (enter["key"], enter["enter"]) == ("enter", "c1") and "+40 AURA" in enter["body"]
    spent = {"votes": 15, "voteCap": 15, "entries": 3, "entryCap": 3}
    free = guide.next_move(store(starter=ALL_DONE, matchups=[{}], wardrobe=TWO, today=spent, **OPEN))
    assert free["key"] == "judge-free" and free["reward"] == ""


def test_quiet_game_offers_a_duel_only_from_the_duel_level():
    quiet = store(starter=ALL_DONE, wardrobe=TWO)
    assert guide.next_move(quiet)["key"] == "return"
    create = guide.next_move({**quiet, "level": {"level": rules.DUEL_MIN_LEVEL}})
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
        store(starter=ALL_DONE), store(starter=ALL_DONE, wardrobe=TWO, level={"level": 5}),
    ]
    for case in stores:
        move = guide.next_move(case)
        assert sum(key in move for key in ("view", "modal", "enter")) == 1, move
        assert move["title"] and move["body"] and move["cta"]


def test_attach_adds_next_move():
    assert guide.attach(store())["nextMove"]["key"] == "first-piece"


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
    assert "3 duels are waiting" in guide.next_move(shaped)["body"]


def test_one_piece_is_not_enough_to_build_a_first_look():
    done_two = quests(paid=["starter:vote", "starter:piece"])
    move = guide.next_move(store(starter=done_two, wardrobe=[{"id": "w1"}], **OPEN))
    assert move["key"] != "first-look" and move.get("enter") != "c1"
    assert move["key"] == "build"


# -- tutorial -------------------------------------------------------------------


def test_tutorial_runs_wardrobe_fit_vote_clash_in_order():
    fresh = guide.tutorial(store(**OPEN))
    assert [step["key"] for step in fresh["steps"]] == ["piece", "outfit", "vote", "enter"]
    assert fresh["current"] == "piece" and fresh["steps"][3]["enter"] == "c1"
    built = guide.tutorial(store(**OPEN, wardrobe=TWO))
    assert built["current"] == "outfit"
    fitted = guide.tutorial(store(**OPEN, wardrobe=TWO, outfits=[{"id": "o1", "pieces": ["w1", "w2"]}]))
    assert fitted["current"] == "vote"
    voted = guide.tutorial(store(**OPEN, wardrobe=TWO, outfits=[{"id": "o1", "pieces": ["w1", "w2"]}], practiceVotes=["p1"]))
    assert voted["current"] == "enter"


def test_tutorial_steps_come_from_what_the_player_has():
    done = guide.tutorial(store(starter=ALL_DONE, wardrobe=TWO, outfits=[{"id": "o1", "pieces": ["w1", "w2"]}]))
    assert all(step["done"] for step in done["steps"]) and done["current"] is None
    practiced = guide.tutorial(store(practiceVotes=["p1"]))
    assert practiced["steps"][2]["done"]


def test_tutorial_piece_step_needs_two_pieces():
    one = guide.tutorial(store(wardrobe=[{"id": "w1"}]))
    assert not one["steps"][0]["done"] and one["current"] == "piece"
    two = guide.tutorial(store(wardrobe=TWO))
    assert two["steps"][0]["done"] and two["current"] == "outfit"


def test_tutorial_fit_step_needs_a_look_with_two_pieces():
    # a one-piece look saved before the rule can't enter a clash, so it doesn't finish the step
    old = guide.tutorial(store(wardrobe=TWO, outfits=[{"id": "o0", "pieces": ["w1"]}]))
    assert not old["steps"][1]["done"] and old["current"] == "outfit"
    new = guide.tutorial(store(wardrobe=TWO, outfits=[{"id": "o0", "pieces": ["w1"]}, {"id": "o1", "pieces": ["w1", "w2"]}]))
    assert new["steps"][1]["done"]


def test_tutorial_enters_the_clash_with_a_look_waiting_first():
    lobby = {"c1": {"canEnter": True, "looks": 0}, "c2": {"canEnter": True, "looks": 1}}
    challenges = [{"id": "c1"}, {"id": "c2"}]
    assert guide.tutorial(store(challenges=challenges, lobby=lobby))["steps"][3]["enter"] == "c2"


def test_tutorial_offers_a_new_duel_only_from_the_duel_level():
    ready = {"wardrobe": TWO, "outfits": [{"id": "o1", "pieces": ["w1", "w2"]}], "practiceVotes": ["p1"]}
    early = guide.tutorial(store(**ready))
    assert early["current"] == "enter" and early["steps"][3]["enter"] is None and not early["steps"][3]["create"]
    leveled = guide.tutorial(store(**ready, level={"level": rules.DUEL_MIN_LEVEL}))
    assert leveled["steps"][3]["create"]


def test_duel_tutorial_unlocks_at_the_duel_level_and_reads_the_players_duels():
    assert not guide.duel_tutorial(store())["unlocked"]
    fresh = guide.duel_tutorial(store(level={"level": rules.DUEL_MIN_LEVEL}))
    assert fresh["unlocked"] and fresh["current"] == "create"
    made = store(level={"level": rules.DUEL_MIN_LEVEL}, challenges=[{"id": "d1", "mine": True}, {"id": "c1"}],
                 lobby={"d1": {"canEnter": True}, "c1": {"canEnter": True}})
    step = guide.duel_tutorial(made)
    assert step["current"] == "own" and step["steps"][1]["enter"] == "d1"
    made["lobby"]["d1"]["entered"] = True
    assert guide.duel_tutorial(made)["current"] is None


def test_attach_adds_tutorial():
    assert guide.attach(store())["tutorial"]["current"] == "piece"
