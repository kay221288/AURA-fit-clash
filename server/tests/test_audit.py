"""Audit tests: the pure checks run on fake rows, no network."""

from aura import audit, rules


def build():
    """Two entries in one settled challenge with one honest vote."""
    subs = [
        {"id": "a", "clash_id": "c1", "user_id": "ua", "elo_rating": 1016, "match_count": 1, "created_at": "2026-01-01"},
        {"id": "b", "clash_id": "c1", "user_id": "ub", "elo_rating": 984, "match_count": 1, "created_at": "2026-01-02"},
    ]
    votes = [{
        "id": "v1", "voter_id": "voter", "clash_id": "c1", "submission_a": "a", "submission_b": "b",
        "winner_submission_id": "a", "loser_submission_id": "b", "pair_key": "a:b", "created_at": "2026-01-03",
    }]
    clashes = [{"id": "c1", "status": "settled", "winner_submission_id": "a"}]
    profiles = [{"id": "ua", "aura_points": 47}, {"id": "voter", "aura_points": 0}]
    rewards = [{"user_id": "ua", "amount": 7}, {"user_id": "ua", "amount": 40}]
    return {"clashes": clashes, "submissions": subs, "aura_duel_votes": votes, "profiles": profiles, "aura_rewards": rewards}


def test_clean_data_has_no_findings():
    data = build()
    data["clashes"][0]["winner_submission_id"] = None  # one vote is below the 2-vote minimum
    report = audit.audit(data)
    assert report["ok"] and report["findings"] == []
    assert report["counts"]["votes"] == 1


def test_replay_matches_rules():
    data = build()
    assert audit.replay_votes(data["submissions"], data["aura_duel_votes"]) == {"a": (1016, 1), "b": (984, 1)}


def test_tampered_elo_is_found_and_breaks_zero_sum():
    data = build()
    data["submissions"][0]["elo_rating"] = 1500
    report = audit.audit(data)
    checks = {f["check"] for f in report["findings"]}
    assert {"elo_mismatch", "not_zero_sum"} <= checks
    assert not report["ok"]


def test_wrong_match_count_is_found():
    data = build()
    data["submissions"][1]["match_count"] = 5
    assert [f["id"] for f in audit.check_elo(data["submissions"], data["aura_duel_votes"])] == ["b"]


def test_wrong_winner_is_found():
    data = build()
    data["clashes"][0]["winner_submission_id"] = "b"
    findings = audit.check_winners(data["clashes"], data["submissions"], data["aura_duel_votes"])
    assert findings[0]["check"] == "winner_mismatch" and findings[0]["severity"] == "error"


def test_single_entry_settled_challenge_is_legacy():
    data = build()
    data["submissions"] = data["submissions"][:1]
    findings = audit.check_winners(data["clashes"], data["submissions"], [])
    assert findings[0]["severity"] == "legacy"
    data["clashes"][0]["winner_submission_id"] = None
    assert audit.check_winners(data["clashes"], data["submissions"], []) == []


def test_self_vote_is_found():
    data = build()
    data["aura_duel_votes"][0]["voter_id"] = "ua"
    assert [f["check"] for f in audit.check_votes(data["aura_duel_votes"], data["submissions"])] == ["self_vote"]


def test_bad_pair_key_is_found():
    data = build()
    data["aura_duel_votes"][0]["pair_key"] = "b:a"
    assert [f["check"] for f in audit.check_votes(data["aura_duel_votes"], data["submissions"])] == ["bad_pair_key"]


def test_aura_points_must_match_the_ledger():
    profiles = [{"id": "x", "aura_points": 125}, {"id": "y", "aura_points": 100}, {"id": "z", "aura_points": None}]
    rewards = [{"user_id": "x", "amount": 100}, {"user_id": "y", "amount": 60}, {"user_id": "y", "amount": 40}]
    findings = audit.check_aura_points(profiles, rewards)
    assert [f["id"] for f in findings] == ["x"] and findings[0]["check"] == "aura_ledger_mismatch"


def test_one_vote_winner_is_legacy_under_the_three_vote_rule():
    findings = audit.audit(build())["findings"]
    assert [(f["check"], f["severity"]) for f in findings] == [("winner_mismatch", "legacy")]


def test_votes_replayed_in_created_at_order():
    data = build()
    data["aura_duel_votes"].append({
        "id": "v2", "voter_id": "v2", "clash_id": "c1", "submission_a": "a", "submission_b": "b",
        "winner_submission_id": "b", "loser_submission_id": "a", "pair_key": "a:b", "created_at": "2026-01-04",
    })
    expected = audit.replay_votes(data["submissions"], data["aura_duel_votes"])
    # a +16 (1016/984) then b beats a: delta for 984 vs 1016 is 17 -> 1001 / 999
    assert expected["b"][0] == 984 + rules.elo_delta(984, 1016)
    assert sum(e for e, _ in expected.values()) == 2000


async def test_fetch_table_paginates():
    class FakeDb:
        def __init__(self):
            self.calls = []

        async def select(self, table, token, columns="*", filters=None, order=None, extra=None):
            self.calls.append(dict(extra))
            start = int(extra["offset"])
            return [{"id": i} for i in range(start, min(start + int(extra["limit"]), 2500))]

    db = FakeDb()
    rows = await audit.fetch_table(db, "profiles", "key")
    assert len(rows) == 2500 and [c["offset"] for c in db.calls] == ["0", "1000", "2000"]


def test_main_exits_2_without_service_key(monkeypatch, capsys):
    from aura.config import Settings

    monkeypatch.setattr(audit, "get_settings", lambda: Settings(supabase_url="https://x", anon_key="k"))
    assert audit.main([]) == 2
    assert "SERVICE_ROLE" in capsys.readouterr().err
