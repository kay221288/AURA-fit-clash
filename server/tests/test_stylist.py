"""C.L.O.S.E.T.'s lines and verdicts. Pure, no network."""

import json
import runpy
from pathlib import Path

import pytest

from aura import rules, stylist

ROOT = Path(__file__).resolve().parents[2]
LABEL = "x" * 28


def test_every_rack_code_has_three_lines():
    for code in (*rules.RACK_ISSUES, "ready"):
        assert len(stylist.RACK_LINES[code]) >= 3, code


def test_every_line_fits():
    banks = [*stylist.RACK_LINES.values(), *stylist.SCAN_LINES.values(), *stylist.PHOTO_LINES.values()]
    for bank in banks:
        for line in bank:
            assert len(line.format(piece=LABEL)) <= stylist.LINE_MAX, line


def test_photo_banks_cover_every_selfie_issue():
    assert set(stylist.PHOTO_LINES) == {"blur", "dark", "bright", "cropped"}
    assert all(len(bank) >= 3 for bank in stylist.PHOTO_LINES.values())
    assert stylist.photo_line("blur", "s") in stylist.PHOTO_LINES["blur"]
    assert stylist.photo_line("dark", "s") == stylist.photo_line("dark", "s")


def fail(**extra):
    return {
        "status": "fail",
        "pieces": [{"label": "white Tee (top)", "seen": True}, {"label": "blue Jeans (bottom)", "seen": False}],
        **extra,
    }


def test_fail_with_unlisted_names_the_piece_and_lists_unseen_slots():
    out = stylist.callout(fail(unlisted=["denim jacket (outerwear)"]), seed="a")
    assert out["verdict"] == "mismatch" and out["slots"] == [1]
    assert "denim jacket" in out["line"] and out["unlisted"] == ["denim jacket (outerwear)"]


def test_fail_without_unlisted_uses_the_unseen_bank():
    out = stylist.callout(fail(unlisted=[]), seed="a")
    assert out["line"] in stylist.SCAN_LINES["mismatch_unseen"] and out["slots"] == [1] and out["unlisted"] == []


@pytest.mark.parametrize("status", ["pass", "unsure"])
def test_pass_and_unsure_are_verified(status):
    out = stylist.callout({"status": status, "pieces": []}, seed="a")
    assert out["verdict"] == "verified" and out["line"] in stylist.SCAN_LINES["verified"] and out["slots"] == []


def test_skipped_is_busy():
    assert stylist.callout({"status": "skipped"}, seed="a")["verdict"] == "busy"


def test_same_input_same_line():
    assert stylist.callout(fail(unlisted=["hat"]), seed="s") == stylist.callout(fail(unlisted=["hat"]), seed="s")
    assert stylist.callout({"status": "pass"}) == stylist.callout({"status": "pass"})
    assert stylist.rack_line("empty") == stylist.rack_line("empty")


def test_client_lines_keys_in_call_out_order():
    assert list(stylist.client_lines()) == [*rules.RACK_ISSUES, "ready"]


def test_every_call_bank_has_short_lines():
    assert set(stylist.CALL_LINES) == {"learn", "wardrobe", "challenges", "battle", "other"}
    for bank in stylist.CALL_LINES.values():
        assert len(bank) >= 2 and all(len(line) <= stylist.LINE_MAX for line in bank)


def test_every_fixed_line_has_a_clip():
    """The browser asks for a clip for any fixed line, so a missing one is a 404."""
    voice = runpy.run_path(str(ROOT / "scripts" / "closet_voice.py"))
    missing = [line for line in voice["fixed_lines"]() if not (voice["OUT"] / voice["file_name"](line)).exists()]
    assert missing == []


def test_browser_json_is_current():
    path = ROOT / "src" / "lib" / "closetLines.json"
    assert json.loads(path.read_text(encoding="utf-8")) == stylist.client_payload(), (
        "run: cd server && .venv/bin/python -m aura.stylist > ../src/lib/closetLines.json"
    )


def test_tutorial_lines_are_present_and_pending_voice():
    payload = stylist.client_payload()
    expected = {
        "verify_plaque", "verify_rack", "verify_mirror", "verify_submit",
        "menu_stylist", "menu_atelier", "coins_pill", "coins_tidy",
        "school_exam", "school_practice", "clash_tags", "clash_mirror",
        "clash_invite", "lb_podium", "lb_standing",
        "profile_cabinet", "profile_stats", "profile_edit",
        "diary_call", "diary_btn", "diary_book",
    }
    assert set(payload["tutorial"]) == expected
    assert all(len(bank) >= 1 for bank in payload["tutorial"].values())
    for bank in payload["tutorial"].values():
        for line in bank:
            assert line in payload["pendingVoice"]
