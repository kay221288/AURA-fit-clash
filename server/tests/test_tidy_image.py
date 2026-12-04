"""The AI tidy prompt keeps the fixes from the owner's 2026-12-03 Higgsfield test."""

from aura.ai.tidy_image import PROMPT


def test_prompt_pins_the_design_and_only_cleans_temporary_mess():
    text = PROMPT.lower()
    # v1-style prompts invented an exposed button fly on jeans
    assert "never invent visible buttons" in text and "do not add, remove or move any design detail" in text
    # ... and kept the mud on muddy boots
    assert "temporary mess only" in text and "mud" in text
    # framing matches the 3:4 wardrobe cards and the rack hangers
    assert "3:4" in text
