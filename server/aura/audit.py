"""Read-only integrity audit of the live AURA database.

Run ``python -m aura.audit`` (``--json`` for machine output). This tool only
reads: it uses SELECT requests with the service-role key and **never writes
anything**. It exits 2 if no service-role key is configured, 1 if it found
real problems, 0 if the data is clean.

It replays every vote in ``created_at`` order per challenge using
``aura.rules.apply_vote`` from ``BASE_ELO`` and compares the result with each
submission's stored ``elo_rating`` and ``match_count``. It also checks that Elo
is zero-sum per challenge, that settled winners match ``rules.settle_winner``
(winners chosen by an older rule, before the 2-entry or 3-vote minimum, are
reported as "legacy"), that ``aura_points`` equals the ``aura_rewards`` ledger, that every
``pair_key`` is the two ids sorted, and that nobody voted on their own look.

Fetching (``fetch_all``) is kept apart from checking (the ``check_*`` functions
take plain lists of dict rows), so the checks are testable without a network.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from collections import defaultdict
from collections.abc import Mapping, Sequence
from typing import Any

import httpx

from . import rules
from .config import get_settings
from .supabase import Supabase

PAGE_SIZE = 1000
COLUMNS = {
    "clashes": "id,status,winner_submission_id",
    "submissions": "id,clash_id,user_id,elo_rating,match_count,created_at",
    "aura_duel_votes": "id,voter_id,clash_id,submission_a,submission_b,winner_submission_id,loser_submission_id,pair_key,created_at",
    "profiles": "id,aura_points",
    "aura_rewards": "user_id,amount",
}

Row = Mapping[str, Any]
Finding = dict[str, Any]


def _finding(check: str, subject: Any, detail: str, severity: str = "error") -> Finding:
    return {"check": check, "severity": severity, "id": str(subject), "detail": detail}


def _vote_order(vote: Row) -> tuple[str, str]:
    return (str(vote.get("created_at")), str(vote.get("id")))


# -- fetching ----------------------------------------------------------------


async def fetch_table(db: Supabase, table: str, token: str) -> list[dict[str, Any]]:
    """Read a whole table, ``PAGE_SIZE`` rows at a time, in a stable order."""
    rows: list[dict[str, Any]] = []
    while True:
        page = await db.select(
            table, token, COLUMNS[table], order="id",
            extra={"limit": str(PAGE_SIZE), "offset": str(len(rows))},
        )
        rows.extend(page)
        if len(page) < PAGE_SIZE:
            return rows


async def fetch_all(db: Supabase, token: str) -> dict[str, list[dict[str, Any]]]:
    return {table: await fetch_table(db, table, token) for table in COLUMNS}


# -- checks ------------------------------------------------------------------


def replay_votes(submissions: Sequence[Row], votes: Sequence[Row]) -> dict[str, tuple[int, int]]:
    """Replay votes per challenge; return ``{submission_id: (elo, matches)}``."""
    by_clash: dict[Any, list[Row]] = defaultdict(list)
    for vote in votes:
        by_clash[vote.get("clash_id")].append(vote)
    expected: dict[str, tuple[int, int]] = {}
    clash_of = {s["id"]: s.get("clash_id") for s in submissions}
    for clash_id in {s.get("clash_id") for s in submissions}:
        ids = [s["id"] for s in submissions if s.get("clash_id") == clash_id]
        ratings = {i: rules.BASE_ELO for i in ids}
        matches = {i: 0 for i in ids}
        for vote in sorted(by_clash.get(clash_id, []), key=_vote_order):
            win, lose = vote["winner_submission_id"], vote["loser_submission_id"]
            if win in clash_of and lose in clash_of:
                ratings, matches = rules.apply_vote(ratings, matches, win, lose)
        expected.update({i: (ratings[i], matches[i]) for i in ids})
    return expected


def check_elo(submissions: Sequence[Row], votes: Sequence[Row]) -> list[Finding]:
    """Stored ``elo_rating`` and ``match_count`` against the replayed votes."""
    findings = []
    for sub_id, (elo, count) in replay_votes(submissions, votes).items():
        row = next(s for s in submissions if s["id"] == sub_id)
        stored_elo = row.get("elo_rating") if row.get("elo_rating") is not None else rules.BASE_ELO
        stored_count = row.get("match_count") or 0
        if stored_elo != elo or stored_count != count:
            findings.append(_finding(
                "elo_mismatch", sub_id,
                f"stored elo {stored_elo} / matches {stored_count}, replay gives elo {elo} / matches {count}",
            ))
    return findings


def check_zero_sum(submissions: Sequence[Row]) -> list[Finding]:
    """The stored Elo of a challenge must sum to ``entries * BASE_ELO``."""
    totals: dict[Any, list[int]] = defaultdict(list)
    for s in submissions:
        totals[s.get("clash_id")].append(s.get("elo_rating") if s.get("elo_rating") is not None else rules.BASE_ELO)
    return [
        _finding("not_zero_sum", clash, f"Elo sums to {sum(elos)}, expected {rules.BASE_ELO * len(elos)}")
        for clash, elos in totals.items()
        if sum(elos) != rules.BASE_ELO * len(elos)
    ]


def check_winners(clashes: Sequence[Row], submissions: Sequence[Row], votes: Sequence[Row]) -> list[Finding]:
    """Settled challenges: stored winner against ``rules.settle_winner``."""
    findings = []
    for clash in clashes:
        if clash.get("status") != "settled":
            continue
        entries = [
            {"id": s["id"], "elo": s.get("elo_rating"), "created_at": s.get("created_at")}
            for s in submissions if s.get("clash_id") == clash["id"]
        ]
        clash_votes = [v for v in votes if v.get("clash_id") == clash["id"]]
        expected = rules.settle_winner(entries, clash_votes)
        stored = clash.get("winner_submission_id")
        if stored != expected:
            legacy = len(entries) < rules.MIN_ENTRIES_TO_WIN or stored == rules.settle_winner(entries, clash_votes, 0)
            findings.append(_finding(
                "winner_mismatch", clash["id"],
                f"stored winner {stored}, rules give {expected}"
                + (" (settled before the 2-entry or 3-vote rule)" if legacy else ""),
                "legacy" if legacy else "error",
            ))
    return findings


def check_aura_points(profiles: Sequence[Row], rewards: Sequence[Row] = ()) -> list[Finding]:
    """``aura_points`` is lifetime AURA, so it must equal the player's ledger total."""
    ledger: dict[str, int] = {}
    for row in rewards:
        ledger[row["user_id"]] = ledger.get(row["user_id"], 0) + (row.get("amount") or 0)
    return [
        _finding("aura_ledger_mismatch", p["id"], f"aura_points is {p.get('aura_points') or 0}, ledger sums to {ledger.get(p['id'], 0)}")
        for p in profiles
        if (p.get("aura_points") or 0) != ledger.get(p["id"], 0)
    ]


def check_votes(votes: Sequence[Row], submissions: Sequence[Row]) -> list[Finding]:
    """Pair keys must be the sorted pair, and nobody votes on their own look."""
    owner = {s["id"]: s.get("user_id") for s in submissions}
    findings = []
    for vote in votes:
        a, b = vote.get("submission_a"), vote.get("submission_b")
        expected_key = ":".join(sorted((str(a), str(b))))
        if vote.get("pair_key") != expected_key:
            findings.append(_finding("bad_pair_key", vote["id"], f"pair_key {vote.get('pair_key')!r}, expected {expected_key!r}"))
        if vote.get("voter_id") in (owner.get(a), owner.get(b)) and vote.get("voter_id") is not None:
            findings.append(_finding("self_vote", vote["id"], f"voter {vote['voter_id']} voted on their own submission"))
    return findings


def audit(data: Mapping[str, Sequence[Row]]) -> dict[str, Any]:
    """Run every check on fetched rows and summarise."""
    clashes, subs = data["clashes"], data["submissions"]
    votes, profiles = data["aura_duel_votes"], data["profiles"]
    findings = (
        check_elo(subs, votes) + check_zero_sum(subs) + check_winners(clashes, subs, votes)
        + check_aura_points(profiles, data.get("aura_rewards", [])) + check_votes(votes, subs)
    )
    errors = [f for f in findings if f["severity"] == "error"]
    return {
        "counts": {"clashes": len(clashes), "submissions": len(subs), "votes": len(votes), "profiles": len(profiles)},
        "errors": len(errors),
        "legacy": len(findings) - len(errors),
        "ok": not errors,
        "findings": findings,
    }


def render(report: dict[str, Any]) -> str:
    c = report["counts"]
    lines = [
        f"Audited {c['clashes']} challenges, {c['submissions']} entries, {c['votes']} votes, {c['profiles']} profiles.",
        f"{report['errors']} problems, {report['legacy']} legacy notes.",
    ]
    lines += [f"  [{f['severity']}] {f['check']} {f['id']}: {f['detail']}" for f in report["findings"]]
    return "\n".join(lines)


async def run(json_output: bool) -> int:
    settings = get_settings()
    if not settings.has_service_role or not settings.configured:
        print("SUPABASE_SERVICE_ROLE_KEY (and the Supabase URL) are required for the audit.", file=sys.stderr)
        return 2
    async with httpx.AsyncClient(timeout=30) as http:
        data = await fetch_all(Supabase(settings, http), settings.service_role_key)
    report = audit(data)
    print(json.dumps(report, indent=2) if json_output else render(report))
    return 0 if report["ok"] else 1


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m aura.audit", description="Read-only database integrity audit.")
    parser.add_argument("--json", action="store_true", help="machine-readable output")
    return asyncio.run(run(parser.parse_args(argv).json))


if __name__ == "__main__":
    sys.exit(main())
