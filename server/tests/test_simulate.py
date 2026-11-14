"""Simulation tests: determinism, conservation and sanity of the correlation."""

import json

from aura import simulate
from aura.simulate import Config, run_season, spearman


def test_spearman_known_values():
    assert spearman([1, 2, 3, 4], [10, 20, 30, 40]) == 1.0
    assert spearman([1, 2, 3, 4], [4, 3, 2, 1]) == -1.0
    assert spearman([1, 1, 1], [1, 2, 3]) == 0.0
    assert spearman([1], [1]) == 0.0


def test_seed_is_deterministic():
    assert run_season(Config(seed=7)) == run_season(Config(seed=7))
    assert run_season(Config(seed=7)) != run_season(Config(seed=8))


def test_elo_is_conserved_for_every_k():
    for k in (8, 32, 64):
        assert run_season(Config(challenges=2), k)["elo_conserved"]


def test_correlation_positive_on_defaults():
    assert run_season(Config())["spearman_mean"] > 0.5


def test_matchmaking_spreads_exposure_better_than_random():
    config = Config(challenges=2)
    fair = run_season(config)["exposure"]["stdev"]
    rand = run_season(config, strategy="random")["exposure"]["stdev"]
    assert fair < rand


def test_cli_json(capsys):
    assert simulate.main(["--challenges", "1", "--voters", "5", "--k", "16", "32", "--json"]) == 0
    report = json.loads(capsys.readouterr().out)
    assert [r["k"] for r in report["results"]] == [16, 32]
