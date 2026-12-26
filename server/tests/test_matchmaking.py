"""Matchmaking, leaderboard and lobby rules."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from aura.matchmaking import add_rankings, build_matchups, challenge_order, leaderboard_order, lobby_state, pair_key

NOW = datetime(2026, 11, 14, 12, 0, tzinfo=timezone.utc)
FUTURE = (NOW + timedelta(days=1)).isoformat()
PAST = (NOW - timedelta(hours=1)).isoformat()


def entry(entry_id, user="other", challenge="c1", status="voting", elo=1000, matches=0, ends=FUTURE, theme="denim"):
    return {
        "id": entry_id, "user_id": user, "challenge_id": challenge, "challenge_status": status,
        "challenge_ends_at": ends, "elo": elo, "matches": matches, "theme": theme,
    }


def keys(matchups):
    return [m["pairKey"] for m in matchups]


def test_pair_key_is_sorted_and_symmetric():
    assert pair_key("b", "a") == pair_key("a", "b") == "a:b"


def test_pairs_only_within_the_same_challenge():
    entries = [entry("a", challenge="c1"), entry("b", challenge="c1"), entry("c", challenge="c2")]
    assert keys(build_matchups(entries, "me", [], NOW)) == ["a:b"]


def test_excludes_own_entries():
    entries = [entry("a", user="me"), entry("b"), entry("c")]
    assert keys(build_matchups(entries, "me", [], NOW)) == ["b:c"]


def test_excludes_already_voted_pairs():
    entries = [entry("a"), entry("b"), entry("c")]
    assert sorted(keys(build_matchups(entries, "me", ["a:b"], NOW))) == ["a:c", "b:c"]


def test_excludes_ended_and_settled_challenges():
    entries = [
        entry("a", ends=PAST), entry("b", ends=PAST),
        entry("e", status="settled"), entry("f", status="settled"),
    ]
    assert build_matchups(entries, "me", [], NOW) == []


def test_open_challenge_is_votable_once_it_has_two_looks():
    """Voting starts with the second look; the challenge keeps taking entries meanwhile."""
    assert keys(build_matchups([entry("c", status="open"), entry("d", status="open")], "me", [], NOW)) == ["c:d"]
    assert build_matchups([entry("c", status="open")], "me", [], NOW) == []


def test_entry_without_end_date_is_votable():
    assert len(build_matchups([entry("a", ends=None), entry("b", ends=None)], "me", [], NOW)) == 1


def test_least_exposed_pairs_come_first_then_closest_elo():
    entries = [
        entry("a", matches=10, elo=1000),
        entry("b", matches=10, elo=1000),
        entry("c", matches=0, elo=1400),
        entry("d", matches=0, elo=1000),
        entry("e", matches=0, elo=1050),
    ]
    order = keys(build_matchups(entries, "me", [], NOW))
    # The three fresh looks pair up first, closest ratings first: d:e (50), c:e (350), c:d (400).
    assert order[:3] == ["d:e", "c:e", "c:d"]
    assert order[-1] == "a:b"  # the most-seen pair is last


def test_ties_break_on_pair_key_for_stable_output():
    entries = [entry(name) for name in "dcba"]
    first = keys(build_matchups(entries, "me", [], NOW))
    assert first == sorted(first)
    assert first == keys(build_matchups(list(reversed(entries)), "me", [], NOW))


def test_limit_caps_the_list():
    entries = [entry(str(i)) for i in range(6)]
    assert len(build_matchups(entries, "me", [], NOW, limit=4)) == 4


def test_matchup_shape():
    (matchup,) = build_matchups([entry("a"), entry("b")], "me", [], NOW)
    assert matchup == {"left": "a", "right": "b", "pairKey": "a:b"}


def test_leaderboard_order_ties_go_to_more_matches_then_id():
    entries = [
        {"id": "b", "elo": 1000, "matches": 2},
        {"id": "a", "elo": 1000, "matches": 2},
        {"id": "c", "elo": 1000, "matches": 9},
        {"id": "d", "elo": 1200, "matches": 0},
        {"id": "e"},  # defaults to 1000 Elo, 0 matches
    ]
    assert leaderboard_order(entries) == ["c", "d", "a", "b", "e"]  # c is the only ranked look


def test_leaderboard_ranked_looks_come_before_unranked():
    entries = [
        {"id": "hot", "elo": 1500, "matches": 1},
        {"id": "ranked", "elo": 1100, "matches": 5},
        {"id": "fresh", "elo": 1000, "matches": 9},
    ]
    assert leaderboard_order(entries) == ["ranked", "fresh", "hot"]


# -- lobby -------------------------------------------------------------------


def challenge(cid="c1", status="open", count=1, cap=24, closes=FUTURE):
    return {"id": cid, "status": status, "entry_count": count, "max_entries": cap, "entries_close_at": closes}


def lobby(ch, entries=(), matchups=()):
    return lobby_state([ch], list(entries), "me", NOW, list(matchups))[ch["id"]]


LOOKS = [{"id": "a", "user_id": "x", "challenge_id": "c1"}, {"id": "b", "user_id": "y", "challenge_id": "c1"}]
PAIR = [{"left": "a", "right": "b", "pairKey": "a:b"}]


def test_lobby_open_challenge_can_be_entered():
    assert lobby(challenge()) == {
        "entered": False, "full": False, "canEnter": True, "genderScope": "all", "genderLocked": False,
        "watch": False, "stalled": False, "label": "Enter a look", "looks": 1, "needed": 1,
    }


def test_lobby_gender_division_blocks_wrong_gender_but_allows_all():
    male_only = {**challenge(), "gender_scope": "male"}
    open_all = {**challenge(cid="c2"), "gender_scope": "all"}
    # Female player cannot enter male-only clash, can enter all-gender clash
    m_for_female = lobby_state([male_only], [], "me", NOW, [], player_gender="female")["c1"]
    assert not m_for_female["canEnter"] and m_for_female["genderLocked"] and m_for_female["label"] == "Male looks only"
    a_for_female = lobby_state([open_all], [], "me", NOW, [], player_gender="female")["c2"]
    assert a_for_female["canEnter"] and not a_for_female["genderLocked"]
    # Male player can enter male-only clash
    m_for_male = lobby_state([male_only], [], "me", NOW, [], player_gender="male")["c1"]
    assert m_for_male["canEnter"] and not m_for_male["genderLocked"]
    # Unspecified player can enter all-gender clash, cannot enter male-only clash
    m_for_unspec = lobby_state([male_only], [], "me", NOW, [], player_gender="unspecified")["c1"]
    assert not m_for_unspec["canEnter"] and m_for_unspec["genderLocked"]
    a_for_unspec = lobby_state([open_all], [], "me", NOW, [], player_gender="unspecified")["c2"]
    assert a_for_unspec["canEnter"]


def test_lobby_entered():
    state = lobby(challenge(), [{"user_id": "me", "challenge_id": "c1"}])
    assert state["entered"] and not state["canEnter"] and state["label"] == "Your look is in"


def test_lobby_other_players_entry_does_not_count_as_mine():
    assert not lobby(challenge(), [{"user_id": "other", "challenge_id": "c1"}])["entered"]


def test_lobby_full_challenge_is_live():
    state = lobby(challenge(count=2, cap=2), LOOKS, PAIR)
    assert state["full"] and not state["canEnter"] and state["watch"] and state["label"] == "Vote in this battle"


def test_lobby_voting_challenge_leads_to_its_duel():
    state = lobby(challenge(status="voting", count=2), LOOKS, PAIR)
    assert state["label"] == "Vote in this battle" and state["watch"] and not state["canEnter"]


def test_lobby_live_challenge_already_judged_is_not_a_dead_end():
    state = lobby(challenge(status="voting", count=2), LOOKS)  # no pair left for this player
    assert not state["watch"] and state["label"] == "You judged every duel"


def test_lobby_closed_open_challenge_with_under_two_looks_is_stalled():
    assert lobby(challenge(count=1, closes=PAST))["stalled"]


def test_lobby_voting_challenge_whose_looks_were_deleted_is_stalled():
    state = lobby(challenge(status="voting", count=0, cap=2))
    assert state["stalled"] and not state["watch"] and not state["canEnter"] and state["label"] == "No looks left"


def test_lobby_open_challenge_with_two_looks_can_be_entered_and_watched():
    state = lobby(challenge(count=2), LOOKS, PAIR)
    assert state["canEnter"] and state["watch"] and not state["stalled"]


def test_lobby_closed_entries():
    state = lobby(challenge(closes=PAST))
    assert state["label"] == "Entries closed" and not state["canEnter"]


def test_lobby_settled_full_challenge_is_not_live():
    assert lobby(challenge(status="settled", count=2, cap=2))["label"] == "Enter a look"


def test_add_rankings_keys():
    store = {
        "userId": "me",
        "votes": ["a:b"],
        "challenges": [challenge()],
        "entries": [entry("a", elo=1100, theme="denim"), entry("b", theme="denim"), entry("c", theme="night"), entry("d", elo=900)],
    }
    result = add_rankings(store, NOW)
    assert result is store
    assert {"matchups", "leaderboard", "leaderboardThemes", "topPicks", "lobby"} <= set(result)
    assert result["leaderboard"][0] == "a"
    assert result["topPicks"] == result["leaderboard"][:3]
    assert result["leaderboardThemes"] == ["denim", "night"]
    assert "a:b" not in keys(result["matchups"])
    assert "c1" in result["lobby"]


def test_lobby_rows_carry_looks_and_needed():
    assert lobby(challenge(count=0))["needed"] == 2
    assert lobby(challenge(count=0))["looks"] == 0
    assert lobby(challenge(count=2))["needed"] == 0


def test_challenge_order_puts_one_look_open_challenge_first_and_keeps_all():
    chs = [
        challenge("none", count=0),
        challenge("two", count=2),
        challenge("one", count=1),
        challenge("closed", status="settled", count=2),
        challenge("one-b", count=1),
    ]
    rows = lobby_state(chs, [], "me", NOW)
    out = [c["id"] for c in challenge_order(chs, rows)]
    assert out == ["one", "one-b", "two", "none", "closed"]
    assert sorted(out) == sorted(c["id"] for c in chs)


def test_challenge_order_watchable_duel_beats_plain_open():
    chs = [challenge("open", count=3), challenge("duel", status="voting", count=2)]
    rows = {"open": {"canEnter": True, "looks": 3, "needed": 0}, "duel": {"watch": True}}
    assert [c["id"] for c in challenge_order(chs, rows)] == ["duel", "open"]


def test_challenge_order_featured_beats_a_waiting_look():
    chs = [challenge("waiting", count=1), {**challenge("hero", count=0), "featured": True}]
    rows = lobby_state(chs, [], "me", NOW)
    assert [c["id"] for c in challenge_order(chs, rows)] == ["hero", "waiting"]


def test_challenge_order_featured_that_cannot_be_entered_gets_no_boost():
    chs = [challenge("open", count=1), {**challenge("hero", status="settled", count=2), "featured": True}]
    rows = lobby_state(chs, [], "me", NOW)
    assert [c["id"] for c in challenge_order(chs, rows)] == ["open", "hero"]


def _brute_force_matchups(entries, user_id, voted, now, limit=200):
    from itertools import combinations
    from aura.matchmaking import _pair_order, _votable

    if limit <= 0:
        return []
    now_ms = int(now.timestamp() * 1000)
    already = set(voted)
    by_challenge = {}
    for entry in entries:
        if _votable(entry, user_id, now_ms):
            by_challenge.setdefault(entry.get("challenge_id"), []).append(entry)
    ranked = []
    for group in by_challenge.values():
        for left, right in combinations(group, 2):
            key = pair_key(left["id"], right["id"])
            if key in already:
                continue
            ranked.append((_pair_order(left, right), key, {"left": left["id"], "right": right["id"], "pairKey": key}))
    ranked.sort(key=lambda row: (row[0], row[1]))
    return [row[2] for row in ranked[:limit]]


def test_build_matchups_zero_or_negative_limit_returns_empty():
    entries = [entry("a"), entry("b"), entry("c")]
    assert build_matchups(entries, "me", [], NOW, limit=0) == []
    assert build_matchups(entries, "me", [], NOW, limit=-5) == []


def test_build_matchups_matches_unpruned_brute_force_across_ties_and_random_cases():
    import random

    rng = random.Random(20261226)
    for trial in range(15):
        n = rng.randint(2, 45)
        entries = [
            {
                "id": f"e-{rng.randint(100, 999)}-{i}",
                "user_id": "me" if i % 11 == 0 else f"u-{i}",
                "challenge_id": f"c-{rng.randint(0, 2)}",
                "challenge_status": rng.choice(["open", "voting", "voting", "settled"]),
                "challenge_ends_at": PAST if i % 13 == 0 else FUTURE,
                "elo": None if i % 9 == 0 else rng.choice([950, 1000, 1000, 1050, 1200]),
                "matches": None if i % 7 == 0 else rng.choice([0, 0, 1, 2, 2, 5, 10]),
            }
            for i in range(n)
        ]
        # Build some already-voted pairs (including pairs right at the cutoff exposure)
        all_pairs = _brute_force_matchups(entries, "me", [], NOW, limit=10_000)
        voted = [p["pairKey"] for p in all_pairs if rng.random() < 0.2]
        for lim in (1, 2, 5, 12, 200):
            assert build_matchups(entries, "me", voted, NOW, limit=lim) == _brute_force_matchups(
                entries, "me", voted, NOW, limit=lim
            ), f"mismatch on trial={trial}, limit={lim}"
