"""Rules tests: hand-checked values for the Python model of the SQL rules."""

from datetime import date

import pytest

from aura import rules


def test_equal_ratings_move_sixteen():
    assert rules.elo_delta(1000, 1000) == 16


def test_hand_checked_deltas():
    # expected = 1/(1+10^(-200/400)) = 0.7597; 32*(1-0.7597) = 7.69 -> 8
    assert rules.elo_delta(1200, 1000) == 8
    # underdog: expected = 0.2403; 32*0.7597 = 24.3 -> 24
    assert rules.elo_delta(1000, 1200) == 24


def test_minimum_delta_is_one():
    assert rules.elo_delta(3000, 1000) == 1


def test_rounding_is_half_to_even_like_postgres_double():
    # k=1 at equal ratings gives exactly 0.5 -> round-half-even 0 -> clamped to 1;
    # k=3 gives 1.5 -> 2 (even); k=5 gives 2.5 -> 2 (even, not 3).
    assert rules.elo_delta(1000, 1000, k=5) == 2
    assert rules.elo_delta(1000, 1000, k=3) == 2


def test_apply_vote_is_zero_sum_and_pure():
    ratings, matches = {"a": 1000, "b": 1000}, {}
    new_r, new_m = rules.apply_vote(ratings, matches, "a", "b")
    assert new_r == {"a": 1016, "b": 984}
    assert new_m == {"a": 1, "b": 1}
    assert sum(new_r.values()) == 2000
    assert ratings == {"a": 1000, "b": 1000} and matches == {}


def test_apply_vote_many_votes_conserves_elo():
    r, m = {"a": 1000, "b": 1000, "c": 1000}, {}
    for w, l in [("a", "b"), ("b", "c"), ("c", "a"), ("a", "c"), ("a", "b")]:
        r, m = rules.apply_vote(r, m, w, l)
    assert sum(r.values()) == 3000
    assert sum(m.values()) == 10


def test_win_reward_grows_with_the_field():
    assert rules.win_reward(2) == 40  # a 1v1 duel
    assert rules.win_reward(8) == 70
    assert rules.win_reward(10) == rules.win_reward(24) == 80


def test_streak_reward_climbs_for_a_week_then_holds():
    assert [rules.streak_reward(day) for day in (0, 1, 2, 7, 30)] == [5, 5, 10, 35, 35]


@pytest.mark.parametrize(
    "total,level,rank",
    [(0, 0, "Observer"), (99, 0, "Observer"), (100, 1, "Stylist"), (499, 1, "Stylist"), (500, 2, "Curator"),
     (1299, 2, "Curator"), (1300, 3, "Contender"), (2499, 3, "Contender"), (2500, 4, "Editorialist"),
     (4499, 4, "Editorialist"), (4500, 5, "Style Icon"), (99999, 5, "Style Icon"), (None, 0, "Observer"), (-5, 0, "Observer")],
)
def test_level_curve(total, level, rank):
    got = rules.level_for(total)
    assert (got["level"], got["rank"]) == (level, rank)
    assert got["floor"] == rules.LEVELS[level][0] and got["into"] == max(0, total or 0) - got["floor"]


def test_level_progress_and_the_top_level():
    assert rules.level_for(250) == {"level": 1, "rank": "Stylist", "floor": 100, "next": 500, "into": 150, "cost": 400}
    top = rules.level_for(5000)
    assert top["next"] is None and top["cost"] is None and top["into"] == 500


def test_ranks():
    assert [rules.rank_for(n) for n in (0, 1, 2, 3, 4, 5, 9)] == [
        "Observer", "Stylist", "Curator", "Contender", "Editorialist", "Style Icon", "Style Icon",
    ]


def test_gates_and_placement_constants():
    assert (rules.CLOSET_MIN_LEVEL, rules.DUEL_MIN_LEVEL, rules.LAYERED_MIN_LEVEL) == (1, 2, 3)
    assert (rules.PLACEMENT_REWARD, rules.PLACEMENT_MIN_SKILL) == (100, 3)
    assert rules.CALIBRATION["skill"] == (1, 2, 3, 4)


def test_the_first_tutorial_reaches_level_one_and_a_chapter_reaches_level_two():
    """A piece, a vote, an entry and its mirror shot, then lessons: level 1 early, duels at 500."""
    tutorial = (rules.STARTER_REWARDS["piece"] + rules.STARTER_REWARDS["vote"] + rules.VOTE_REWARD
                + rules.STARTER_REWARDS["look"] + rules.ENTRY_REWARD + rules.streak_reward(1))
    assert rules.level_for(tutorial)["level"] == 0 < rules.DUEL_MIN_LEVEL
    assert rules.level_for(tutorial + rules.PLACEMENT_REWARD)["level"] == 1


def entries():
    return [
        {"id": "a", "elo": 1000, "created_at": "2026-01-03"},
        {"id": "b", "elo": 1010, "created_at": "2026-01-02"},
        {"id": "c", "elo": 1010, "created_at": "2026-01-01"},
    ]


def test_settle_most_wins_first():
    votes = [{"winner_submission_id": "a"}, {"winner_submission_id": "a"}, {"winner_submission_id": "b"}]
    assert rules.settle_winner(entries(), votes) == "a"


def test_settle_ties_go_to_elo_then_earliest():
    votes = [{"winner_submission_id": "a"}, {"winner_submission_id": "b"}, {"winner_submission_id": "c"}]
    assert rules.settle_winner(entries(), votes) == "c"  # b and c tie on elo, c is earlier
    votes = [{"winner_submission_id": "a"}, {"winner_submission_id": "b"}] * 2
    assert rules.settle_winner(entries(), votes) == "b"  # a and b tie on wins, b has higher elo


def test_settle_needs_two_votes():
    votes = [{"winner_submission_id": "a"}]
    assert rules.settle_winner(entries(), votes) is None
    assert rules.settle_winner(entries(), votes, min_votes=0) == "a"
    # votes for looks outside the challenge do not count
    assert rules.settle_winner(entries(), votes + [{"winner_submission_id": "zz"}]) is None


def test_settle_needs_two_entries():
    assert rules.settle_winner(entries()[:1], [{"winner_submission_id": "a"}]) is None
    assert rules.settle_winner([], []) is None


def vote(voter, pair, winner):
    return {"voter_id": voter, "pair_key": pair, "winner_submission_id": winner}


def test_taste_locked_below_twenty():
    votes = [vote("me", f"p{i}", "x") for i in range(19)]
    assert rules.taste_match(votes, "me") == {"unlocked": False, "votes": 19}


def test_taste_unlocked_without_eligible_pairs():
    votes = [vote("me", f"p{i}", "x") for i in range(20)]
    result = rules.taste_match(votes, "me")
    assert result == {"unlocked": True, "votes": 20, "eligible_votes": 0, "match_percent": None}


def test_taste_needs_three_votes_per_pair_and_matches_crowd():
    votes = [vote("me", f"p{i}", "x") for i in range(19)]
    votes.append(vote("me", "shared", "w1"))
    # Pair "shared": 2 votes only -> not eligible yet.
    votes.append(vote("other", "shared", "w2"))
    assert rules.taste_match(votes, "me")["eligible_votes"] == 0
    # A third vote makes it eligible; crowd picks w2 (2 of 3), I picked w1.
    votes.append(vote("third", "shared", "w2"))
    result = rules.taste_match(votes, "me")
    assert result["eligible_votes"] == 1 and result["match_percent"] == 0


def test_taste_crowd_tie_goes_to_smallest_winner_id():
    votes = [vote("me", f"p{i}", "x") for i in range(19)]
    votes += [vote("me", "s", "b"), vote("u1", "s", "a"), vote("u2", "s", "a"), vote("u3", "s", "b")]
    # 2 vs 2: smallest id "a" is the crowd winner, I picked "b".
    assert rules.taste_match(votes, "me")["match_percent"] == 0
    votes[-4] = vote("me", "s", "a")
    assert rules.taste_match(votes, "me")["match_percent"] == 100


def test_streak_shows_zero_once_a_day_is_missed():
    today = date(2026, 5, 10)
    assert rules.streak_now(today, 4, today) == 4
    assert rules.streak_now(date(2026, 5, 9), 4, today) == 4  # today's photo is still to come
    assert rules.streak_now(date(2026, 5, 8), 4, today) == 0
    assert rules.streak_now(None, 4, today) == 0


def test_streaks():
    today = date(2026, 5, 10)
    assert rules.streak_after(None, 0, today) == 1
    assert rules.streak_after(date(2026, 5, 9), 4, today) == 5
    assert rules.streak_after(today, 4, today) == 4
    assert rules.streak_after(today, None, today) == 1
    assert rules.streak_after(date(2026, 5, 7), 9, today) == 1
    assert rules.streak_after(date(2026, 5, 9), None, today) == 1


@pytest.mark.parametrize("winner,loser", [(1000, 1000), (1300, 900), (800, 1500)])
def test_delta_is_positive_int(winner, loser):
    assert isinstance(rules.elo_delta(winner, loser), int) and rules.elo_delta(winner, loser) >= 1


@pytest.mark.parametrize("profile, paid, expected", [
    ({}, ["exam:c1"], True),
    ({"placement_passed": True}, [], True),
    ({"clash_grandfathered": True}, [], True),
    (None, [f"lesson:c1-l{n}" for n in range(1, 7)], False),  # lessons without the exam
    ({"aura_points": 5000}, ["exam:c10"], False),
])
def test_vote_opens_after_chapter_one(profile, paid, expected):
    assert rules.vote_open(profile, paid) is expected


@pytest.mark.parametrize("profile, paid, expected", [
    ({}, ["exam:c1"], True),
    ({"placement_passed": True}, [], True),
    ({"clash_grandfathered": True}, [], True),
    (None, [f"lesson:c1-l{n}" for n in range(1, 7)], False),
    ({"aura_points": 5000}, ["exam:c2"], False),
])
def test_clash_opens_after_chapter_one(profile, paid, expected):
    assert rules.clash_open(profile, paid) is expected


@pytest.mark.parametrize("profile, paid, expected", [
    ({}, ["exam:c2"], True),
    ({"clash_grandfathered": True}, [], True),
    ({}, ["exam:c1"], False),
    ({"placement_passed": True}, [], False),
    (None, [f"lesson:c2-l{n}" for n in range(1, 7)], False),
])
def test_create_clash_opens_after_chapter_two(profile, paid, expected):
    assert rules.create_clash_open(profile, paid) is expected


@pytest.mark.parametrize(
    "cats, expected",
    [
        ([], ["empty"]),
        (["dress"], ["no_shoes"]),
        (["top"], ["need_two", "no_base", "no_shoes"]),
        (["top", "bottom", "shoes"], []),
        (["dress", "bottom", "shoes"], ["dress_and_bottom"]),
        (["top", "bottom", "bottom", "shoes"], ["two_bottoms"]),
        (["top", "shoes"], ["no_base"]),
    ],
)
def test_rack_issues(cats, expected):
    assert rules.rack_issues(cats) == expected


def test_rack_full_is_reported_past_ten_pieces():
    ten = ["top", "bottom", "shoes", "outerwear", "hat", "bag", "belt", "scarf", "gloves", "ring"]
    assert "rack_full" in rules.rack_issues([*ten, "necklace"])
    assert "rack_full" not in rules.rack_issues(ten)


@pytest.mark.parametrize(
    "cats, blocked",
    [
        ([], "empty"),
        (["top"], "need_two"),
        (["top", "shoes"], "no_base"),
        (["top", "bottom", "shoes", "outerwear", "hat", "bag", "belt", "scarf", "gloves", "ring", "necklace"], "rack_full"),
        (["dress"], None),
        (["top", "bottom"], None),
        (["dress", "bottom", "shoes"], None),
    ],
)
def test_rack_blocked(cats, blocked):
    assert rules.rack_blocked(cats) == blocked
