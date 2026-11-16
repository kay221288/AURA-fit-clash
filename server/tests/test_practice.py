"""Practice duels: manifest, pairing and the build CLI (aura/practice.py)."""

from __future__ import annotations

import json

from PIL import Image

from aura import practice
from aura.matchmaking import add_practice, pair_key

LOOKS = [
    {"id": "met-01", "file": "met-01.webp", "title": "Crimson armour", "event": "Met Gala"},
    {"id": "met-02", "file": "met-02.webp", "title": "Gold", "event": "Met Gala"},
    {"id": "met-03", "file": "met-03.webp", "title": "Lace", "event": "Met Gala"},
    {"id": "oscar-01", "file": "oscar-01.webp", "title": "Velvet", "event": "Oscars"},
    {"id": "oscar-02", "file": "oscar-02.webp", "title": "Silk", "event": "Oscars"},
]
EVENT = {look["id"]: look["event"] for look in LOOKS}


def test_pairs_same_event_first_interleaved_then_cross_event():
    pairs = practice.practice_pairs(LOOKS, limit=50)
    events = [(EVENT[p["left"]], EVENT[p["right"]]) for p in pairs]
    same = [e for e in events if e[0] == e[1]]
    assert events[: len(same)] == same and all(e[0] != e[1] for e in events[len(same):])
    assert len(pairs) == 10 and len({p["pairKey"] for p in pairs}) == 10
    # consecutive same-event pairs differ in event while both events have pairs left
    assert [e[0] for e in same[:2]] != [same[0][0]] * 2
    assert pairs == practice.practice_pairs(LOOKS, limit=50)  # deterministic


def test_voted_pairs_are_skipped_and_limit_applies():
    first = practice.practice_pairs(LOOKS)[0]
    rest = practice.practice_pairs(LOOKS, [first["pairKey"]], limit=3)
    assert first["pairKey"] not in {p["pairKey"] for p in rest} and len(rest) == 3
    assert first["pairKey"] == pair_key(first["left"], first["right"])


def test_early_pairs_do_not_repeat_a_look():
    pairs = practice.practice_pairs(LOOKS)[: len(LOOKS) // 2]
    seen = [side for p in pairs for side in (p["left"], p["right"])]
    assert len(seen) == len(set(seen))


def test_manifest_loader(tmp_path):
    path = tmp_path / "manifest.json"
    assert practice.load_manifest(path) == []  # missing
    path.write_text("not json")
    assert practice.load_manifest(path) == []
    other = tmp_path / "m2.json"
    other.write_text(json.dumps({"looks": [LOOKS[0], {"id": "BAD", "file": "x", "title": "t", "event": "e"}, 5]}))
    assert practice.load_manifest(other) == [LOOKS[0]]


def test_add_practice_only_below_two_real_duels():
    store = {"matchups": [], "practiceVotes": []}
    add_practice(store, LOOKS)
    assert store["practice"] and set(store["practiceLooks"]) <= set(EVENT)
    assert store["practiceLooks"]["met-01"] == {"image": "/practice/met-01.webp", "title": "Crimson armour", "event": "Met Gala"}
    busy = {"matchups": [{}, {}], "practiceVotes": []}
    add_practice(busy, LOOKS)
    assert busy["practice"] == [] and busy["practiceLooks"] == {}


def test_build_converts_and_writes_manifest(tmp_path):
    src, out = tmp_path / "src", tmp_path / "out"
    src.mkdir()
    Image.new("RGB", (400, 300), "red").save(src / "met-01__Crimson_armour__Met Gala.png")
    Image.new("RGB", (300, 500), "blue").save(src / "oscar-02__Blue velvet__Oscars.jpg")
    Image.new("RGB", (50, 50)).save(src / "badname.png")
    assert practice.main(["build", str(src), "--out", str(out)]) == 0
    manifest = json.loads((out / "manifest.json").read_text())
    assert manifest["looks"] == [
        {"id": "met-01", "file": "met-01.webp", "title": "Crimson armour", "event": "Met Gala"},
        {"id": "oscar-02", "file": "oscar-02.webp", "title": "Blue velvet", "event": "Oscars"},
    ]
    for look in manifest["looks"]:
        path = out / "images" / look["file"]
        assert path.stat().st_size < 220 * 1024
        with Image.open(path) as image:
            assert image.size == (900, 1200) and image.format == "WEBP"
