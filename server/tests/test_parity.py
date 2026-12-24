"""The Python rules, the SQL migration and the demo store must agree on levels and ledger kinds."""

from __future__ import annotations

import re
from pathlib import Path

import pytest

from aura import rules

ROOT = Path(__file__).resolve().parents[2]
MIGRATIONS = sorted((ROOT / "supabase" / "migrations").glob("*.sql"))


def newest_defining(pattern: str) -> str:
    """The text of the newest migration that matches ``pattern``."""
    for path in reversed(MIGRATIONS):
        text = path.read_text()
        if re.search(pattern, text):
            return text
    raise AssertionError(f"no migration matches {pattern}")


def function_body(text: str, name: str) -> str:
    match = re.search(rf"function public\.{name}\(.*?\$(\w*)\$(.*?)\$\1\$", text, re.S | re.I)
    assert match, name
    return match.group(2)


def test_sql_aura_level_for_matches_levels():
    body = function_body(newest_defining(r"function public\.aura_level_for"), "aura_level_for")
    pairs = re.findall(r">=\s*(\d+)\s+then\s+(\d+)", body)
    levels = {int(level): int(floor) for floor, level in pairs}
    levels[0] = 0  # the else branch
    assert re.search(r"else\s+0", body)
    assert [levels[level] for level in sorted(levels)] == [floor for floor, _ in rules.LEVELS]
    assert sorted(levels) == list(range(len(rules.LEVELS)))


def test_sql_aura_rank_for_matches_levels():
    body = function_body(newest_defining(r"function public\.aura_rank_for"), "aura_rank_for")
    ranks = {int(level): name for level, name in re.findall(r">=\s*(\d+)\s+then\s+'([^']+)'", body)}
    ranks[0] = re.search(r"else\s+'([^']+)'", body).group(1)
    assert [ranks[level] for level in sorted(ranks)] == [name for _, name in rules.LEVELS]


def test_sql_ledger_kinds_match_reward_kinds():
    text = newest_defining(r"add constraint aura_rewards_kind_check")
    block = text[text.rindex("add constraint aura_rewards_kind_check"):]
    kinds = re.findall(r"'(\w+)'", block[: block.index(";")])
    assert tuple(kinds) == rules.REWARD_KINDS


def test_sql_placement_constants_match_rules():
    text = newest_defining(r"function public\.aura_record_placement")
    body = function_body(text, "aura_record_placement")
    assert f"< {rules.PLACEMENT_MIN_SKILL} then" in body
    assert f"'placement', 'placement', {rules.PLACEMENT_REWARD})" in body
    duel = function_body(newest_defining(r"function public\.aura_create_duel"), "aura_create_duel")
    assert f"< {rules.DUEL_MIN_LEVEL} then" in duel


def test_sql_calibration_checks_match_the_options():
    text = newest_defining(r"profiles_skill_level_check")
    assert f"between {rules.CALIBRATION['skill'][0]} and {rules.CALIBRATION['skill'][-1]}" in text
    for column, key in (("motivation", "motivation"), ("aesthetic", "aesthetic"), ("daily_goal", "goal")):
        match = re.search(rf"profiles_{column}_check\s+check \({column} in \(([^)]*)\)\)", text)
        assert match, column
        assert tuple(re.findall(r"'(\w+)'", match.group(1))) == rules.CALIBRATION[key]


def test_demo_store_levels_match_rules():
    path = ROOT / "src" / "lib" / "demoStore.js"
    match = re.search(r"DEMO_LEVELS\s*=\s*\[(.*?)\]\s*;?\s*\n", path.read_text(), re.S) if path.exists() else None
    if not match:
        pytest.skip("DEMO_LEVELS is not in src/lib/demoStore.js yet (the client change adds it)")
    pairs = re.findall(r"\[\s*(\d+)\s*,\s*'([^']+)'\s*\]", match.group(1))
    assert [(int(floor), name) for floor, name in pairs] == list(rules.LEVELS)


def test_sql_first_lesson_bonus_matches_rules_and_opens_level_one():
    body = function_body(newest_defining(r"function public\.aura_grant_lesson\("), "aura_grant_lesson")
    assert f"first_bonus constant integer := {rules.FIRST_LESSON_BONUS};" in body
    assert "'starter', 'starter:lesson', first_bonus" in body
    assert rules.LESSON_REWARD + rules.FIRST_LESSON_BONUS >= rules.LEVELS[rules.CLOSET_MIN_LEVEL][0]


def test_sql_daily_cap_is_one_chapter_a_day():
    body = function_body(newest_defining(r"function public\.aura_grant_lesson\("), "aura_grant_lesson")
    assert "One chapter a day. More tomorrow." in body


def test_sql_practice_vote_daily_cap_is_three():
    body = function_body(newest_defining(r"function public\.aura_cast_practice_vote\("), "aura_cast_practice_vote")
    assert f"daily_cap constant integer := {rules.PRACTICE_VOTE_DAILY_CAP};" in body


def test_sql_grandfathers_players_who_had_clash():
    sql = (ROOT / "supabase" / "migrations" / "20261206120000_clash_after_chapter_one.sql").read_text()
    floor = rules.LEVELS[1][0]
    assert f"set clash_grandfathered = true where coalesce(aura_points, 0) >= {floor};" in sql
    assert "grant update" not in sql.lower()


def test_sql_creating_a_clash_needs_chapter_two():
    body = function_body(newest_defining(r"function public\.aura_create_duel"), "aura_create_duel")
    assert "clash_grandfathered" in body and "ref = 'exam:c2'" in body
    assert "Finish Chapter II to create a clash." in body


def test_sql_tidy_coin_constants_and_ledger_kinds_match_rules():
    sql = newest_defining(r"function public\.aura_spend_tidy_coin")
    body = function_body(sql, "aura_spend_tidy_coin")
    assert f"daily_allowance constant integer := {rules.DAILY_FREE_TIDY_COINS};" in body
    assert f"cost constant integer := {rules.TIDY_COIN_COST};" in body
    block = sql[sql.index("aura_coin_ledger_kind_check") :]
    kinds = re.findall(r"'(\w+)'", block[: block.index(")") + 1])
    assert tuple(kinds) == rules.COIN_LEDGER_KINDS


def test_frontend_coin_packs_match_rules():
    expected = [(p["id"], p["coins"], p["price_cents"]) for p in rules.COIN_PACKS]
    for rel in ("src/lib/demoStore.js", "src/views/coins.js"):
        text = (ROOT / rel).read_text()
        found = [
            (m.group(1), int(m.group(2)), int(m.group(3)))
            for m in re.finditer(r"id:\s*'([^']+)',[^}]*?coins:\s*(\d+),[^}]*?priceCents:\s*(\d+)", text)
        ]
        assert found == expected, rel

