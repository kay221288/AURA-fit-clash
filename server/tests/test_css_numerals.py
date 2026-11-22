"""Numbers in the app's display serif must use lining figures.

Playfair Display defaults to old-style figures: "0" reads as the letter O and
"1" sits low, which pushed the AURA level number 5.5px below the centre of its
ring. ``font-variant-numeric`` resets every value it does not name, so a rule
that asks only for ``tabular-nums`` silently brings old-style figures back.
"""

from __future__ import annotations

import re
from pathlib import Path

SRC = Path(__file__).resolve().parents[2] / "src"
DECL = re.compile(r"font-variant-numeric\s*:\s*([^;}]+)")
FIGURE_SPACING = {"tabular-nums", "proportional-nums"}


def offending_declarations() -> list[str]:
    found = []
    for path in sorted(SRC.rglob("*.css")):
        for value in DECL.findall(path.read_text(encoding="utf-8")):
            words = set(value.replace("!important", "").split())
            if words & FIGURE_SPACING and "lining-nums" not in words:
                found.append(f"{path.relative_to(SRC.parent)}: {value.strip()}")
    return found


def test_css_sources_are_found():
    assert any(SRC.rglob("*.css")), SRC


def test_figure_spacing_always_keeps_lining_figures():
    assert offending_declarations() == []


def test_every_element_is_forced_to_lining_figures():
    # The `font:` shorthand resets font-variant-numeric on each rule that uses it, so an
    # inherited lining-nums never reaches those elements; lnum must be forced on all of them.
    styles = (SRC / "styles.css").read_text(encoding="utf-8").replace(" ", "")
    assert '*{font-feature-settings:"lnum"1!important}' in styles


def test_nothing_else_sets_font_feature_settings():
    # The forced rule would silently override any other font-feature-settings declaration.
    rules = [
        f"{path.name}: {line.strip()}"
        for path in SRC.rglob("*.css")
        for line in path.read_text(encoding="utf-8").splitlines()
        if "font-feature-settings" in line and '"lnum"' not in line
    ]
    assert rules == []
