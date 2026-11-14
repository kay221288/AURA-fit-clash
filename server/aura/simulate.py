"""Seeded Monte Carlo simulation of a season of AURA challenges.

Run ``python -m aura.simulate`` (add ``--help`` for options).

Players have a hidden "true style" score. Each challenge picks some players as
entries. Voters then see pairs in the server's own matchmaking order
(``aura.matchmaking.build_matchups``) and choose with a logistic
(Bradley-Terry) model: the larger the style gap, the more likely the better
look wins, but there is always noise. Ratings move by ``aura.rules``.

The report answers: do final Elo ratings agree with true style (Spearman), how
many votes until the ranking stops changing, how evenly matches are spread
(compared with random pairing), whether Elo is conserved, and how often the
settlement winner is the truly best entry. Nothing here touches a database.
"""

from __future__ import annotations

import argparse
import json
import math
import random
import statistics
import sys
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

from . import rules
from .matchmaking import build_matchups

NOW = datetime(2026, 1, 1, tzinfo=timezone.utc)


@dataclass(frozen=True)
class Config:
    players: int = 40
    entries: int = 8
    voters: int = 40
    votes: int = 12
    challenges: int = 5
    seed: int = 1
    noise: float = 1.0  # logistic scale; smaller means voters are more decisive


def _ranks(values: Sequence[float]) -> list[float]:
    """Ranks starting at 1, with ties given the average rank."""
    order = sorted(range(len(values)), key=lambda i: values[i])
    ranks = [0.0] * len(values)
    i = 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and values[order[j + 1]] == values[order[i]]:
            j += 1
        for position in range(i, j + 1):
            ranks[order[position]] = (i + j) / 2 + 1
        i = j + 1
    return ranks


def spearman(xs: Sequence[float], ys: Sequence[float]) -> float:
    """Spearman rank correlation (Pearson on ranks). 0.0 if undefined."""
    if len(xs) != len(ys) or len(xs) < 2:
        return 0.0
    rx, ry = _ranks(xs), _ranks(ys)
    mx, my = statistics.fmean(rx), statistics.fmean(ry)
    cov = sum((a - mx) * (b - my) for a, b in zip(rx, ry))
    var = math.sqrt(sum((a - mx) ** 2 for a in rx) * sum((b - my) ** 2 for b in ry))
    return cov / var if var else 0.0


TOP_N = 3


def _ranking(ratings: dict[str, int]) -> tuple[str, ...]:
    """The top ``TOP_N`` entries in order; "stable" means this stops changing."""
    return tuple(sorted(ratings, key=lambda eid: (-ratings[eid], eid)))[:TOP_N]


def run_challenge(
    rng: random.Random, config: Config, k: int, strategy: str, challenge_index: int
) -> dict[str, Any]:
    """Play one challenge and return its measurements."""
    styles = {f"c{challenge_index}-e{i}": rng.gauss(0, 1) for i in range(config.entries)}
    ids = list(styles)
    ratings = {eid: rules.BASE_ELO for eid in ids}
    matches = {eid: 0 for eid in ids}
    votes: list[dict[str, str]] = []
    last_change = 0
    previous = _ranking(ratings)
    total = 0

    for v in range(config.voters):
        voter = f"voter-{v}"
        voted: set[str] = set()
        for _ in range(config.votes):
            rows = [
                {
                    "id": eid,
                    "user_id": f"owner-{eid}",
                    "challenge_id": f"c{challenge_index}",
                    "challenge_status": "voting",
                    "elo": ratings[eid],
                    "matches": matches[eid],
                }
                for eid in ids
            ]
            if strategy == "matchmaking":
                pairs = build_matchups(rows, voter, voted, NOW, limit=1)
            else:  # random baseline: any pair this voter has not seen
                pairs = []
                options = [(a, b) for i, a in enumerate(ids) for b in ids[i + 1 :] if ":".join(sorted((a, b))) not in voted]
                if options:
                    a, b = rng.choice(options)
                    pairs = [{"left": a, "right": b, "pairKey": ":".join(sorted((a, b)))}]
            if not pairs:
                break
            pair = pairs[0]
            left, right = pair["left"], pair["right"]
            p_left = 1.0 / (1.0 + math.exp(-(styles[left] - styles[right]) / config.noise))
            winner, loser = (left, right) if rng.random() < p_left else (right, left)
            ratings, matches = rules.apply_vote(ratings, matches, winner, loser, k)
            voted.add(pair["pairKey"])
            votes.append({"winner_submission_id": winner})
            total += 1
            current = _ranking(ratings)
            if current != previous:
                last_change = total
                previous = current

    entry_rows = [{"id": eid, "elo": ratings[eid], "created_at": f"{i:04d}"} for i, eid in enumerate(ids)]
    winner_id = rules.settle_winner(entry_rows, votes)
    best = max(styles, key=styles.get)
    return {
        "spearman": spearman([ratings[e] for e in ids], [styles[e] for e in ids]),
        "stabilised_at": last_change,
        "votes": total,
        "matches": [matches[e] for e in ids],
        "elo_sum": sum(ratings.values()),
        "elo_expected_sum": rules.BASE_ELO * len(ids),
        "winner_is_best": winner_id == best,
    }


def run_season(config: Config, k: int = rules.K_FACTOR, strategy: str = "matchmaking") -> dict[str, Any]:
    """Simulate ``config.challenges`` challenges and summarise them."""
    rng = random.Random(config.seed)
    runs = [run_challenge(rng, config, k, strategy, i) for i in range(config.challenges)]
    matches = [m for run in runs for m in run["matches"]]
    return {
        "k": k,
        "strategy": strategy,
        "spearman_mean": round(statistics.fmean(r["spearman"] for r in runs), 4),
        "votes_to_stabilise_mean": round(statistics.fmean(r["stabilised_at"] for r in runs), 1),
        "votes_per_challenge": runs[0]["votes"] if runs else 0,
        "exposure": {
            "min": min(matches),
            "max": max(matches),
            "mean": round(statistics.fmean(matches), 2),
            "stdev": round(statistics.pstdev(matches), 2),
        },
        "elo_conserved": all(r["elo_sum"] == r["elo_expected_sum"] for r in runs),
        "elo_total": sum(r["elo_sum"] for r in runs),
        "winner_matches_best": round(sum(r["winner_is_best"] for r in runs) / len(runs), 3) if runs else 0.0,
    }


def simulate(config: Config, ks: Sequence[int]) -> dict[str, Any]:
    """Run every K factor with server matchmaking, plus a random-pairing baseline."""
    return {
        "config": config.__dict__,
        "results": [run_season(config, k) for k in ks],
        "random_baseline": run_season(config, ks[0], "random"),
    }


def render(report: dict[str, Any]) -> str:
    """Plain-text version of the report."""
    lines = ["AURA season simulation", f"config: {report['config']}", ""]
    for r in report["results"]:
        e = r["exposure"]
        lines += [
            f"K = {r['k']}",
            f"  Spearman(final Elo, true style): {r['spearman_mean']}",
            f"  votes until top 3 stabilised:   {r['votes_to_stabilise_mean']} of {r['votes_per_challenge']}",
            f"  matches per entry: min {e['min']} max {e['max']} mean {e['mean']} stdev {e['stdev']}",
            f"  Elo conserved (sum = entries*{rules.BASE_ELO}): {r['elo_conserved']}",
            f"  settlement winner is the true best: {r['winner_matches_best']:.0%}",
            "",
        ]
    base = report["random_baseline"]
    first = report["results"][0]["exposure"]
    lines.append(
        f"Exposure spread (stdev of matches per entry): matchmaking {first['stdev']} vs random pairing {base['exposure']['stdev']}"
    )
    return "\n".join(lines)


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m aura.simulate", description="Monte Carlo simulation of an AURA season.")
    defaults = Config()
    parser.add_argument("--players", type=int, default=defaults.players, help="players in the pool")
    parser.add_argument("--entries", type=int, default=defaults.entries, help="entries per challenge")
    parser.add_argument("--voters", type=int, default=defaults.voters, help="voters per challenge")
    parser.add_argument("--votes", type=int, default=defaults.votes, help="votes each voter casts")
    parser.add_argument("--challenges", type=int, default=defaults.challenges)
    parser.add_argument("--seed", type=int, default=defaults.seed)
    parser.add_argument("--k", type=int, nargs="+", default=[rules.K_FACTOR], help="one or more K factors to compare")
    parser.add_argument("--json", action="store_true", help="machine-readable output")
    args = parser.parse_args(argv)
    if args.entries < 2 or args.entries > args.players:
        parser.error("--entries must be between 2 and --players")
    config = Config(args.players, args.entries, args.voters, args.votes, args.challenges, args.seed)
    report = simulate(config, args.k)
    print(json.dumps(report, indent=2) if args.json else render(report))
    return 0


if __name__ == "__main__":
    sys.exit(main())
