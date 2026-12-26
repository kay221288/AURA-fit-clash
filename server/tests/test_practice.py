"""Practice duels: manifest, pairing and the build CLI (aura/practice.py)."""

from __future__ import annotations

import json

from PIL import Image

from aura import practice
from aura.matchmaking import add_practice, pair_key

LOOKS = [
    {"id": "campus-001", "file": "campus-001.webp", "title": "Campus #1", "event": "Campus"},
    {"id": "campus-002", "file": "campus-002.webp", "title": "Campus #2", "event": "Campus"},
    {"id": "campus-003", "file": "campus-003.webp", "title": "Campus #3", "event": "Campus"},
    {"id": "campus-004", "file": "campus-004.webp", "title": "Campus #4", "event": "Campus"},
    {"id": "date-001", "file": "date-001.webp", "title": "Date #1", "event": "Date"},
    {"id": "date-002", "file": "date-002.webp", "title": "Date #2", "event": "Date"},
    {"id": "date-003", "file": "date-003.webp", "title": "Date #3", "event": "Date"},
    {"id": "date-004", "file": "date-004.webp", "title": "Date #4", "event": "Date"},
    {"id": "office-001", "file": "office-001.webp", "title": "Office #1", "event": "Office"},
    {"id": "office-002", "file": "office-002.webp", "title": "Office #2", "event": "Office"},
]
EVENT = {look["id"]: look["event"] for look in LOOKS}


def test_pairs_same_category_only_interleaved_and_non_repeating():
    pairs = practice.practice_pairs(LOOKS, limit=50)
    assert len(pairs) == 5
    # Same category only (no cross-category pairs)
    assert all(EVENT[p["left"]] == EVENT[p["right"]] for p in pairs)
    # Zero repeated outfits across all pairs
    seen = [side for p in pairs for side in (p["left"], p["right"])]
    assert len(seen) == len(set(seen))
    # Categories interleaved: first 3 pairs come from 3 distinct categories
    assert len({EVENT[p["left"]] for p in pairs[:3]}) == 3
    # Every pair carries a creative theme from its category pool
    for p in pairs:
        assert p["theme"] in practice.themes_for_event(EVENT[p["left"]])
    # Deterministic without user_id
    assert pairs == practice.practice_pairs(LOOKS, limit=50)


def test_pairs_shuffle_differently_per_user_and_stay_stable():
    # Build a larger pool so two users almost certainly get different orders
    big = [
        {"id": f"date-{i:03d}", "file": f"date-{i:03d}.webp", "title": f"Date #{i}", "event": "Date"}
        for i in range(1, 21)
    ] + [
        {"id": f"campus-{i:03d}", "file": f"campus-{i:03d}.webp", "title": f"Campus #{i}", "event": "Campus"}
        for i in range(1, 21)
    ]
    a1 = practice.practice_pairs(big, user_id="user-alice", limit=20)
    a2 = practice.practice_pairs(big, user_id="user-alice", limit=20)
    b1 = practice.practice_pairs(big, user_id="user-bob", limit=20)
    assert a1 == a2  # stable on refresh for the same player
    assert [p["pairKey"] for p in a1] != [p["pairKey"] for p in b1]
    # Same canonical set of pairs so crowd splits accumulate
    assert {p["pairKey"] for p in a1} == {p["pairKey"] for p in b1}


def test_voted_pairs_are_skipped_and_limit_applies():
    first = practice.practice_pairs(LOOKS)[0]
    rest = practice.practice_pairs(LOOKS, [first["pairKey"]], limit=3)
    assert first["pairKey"] not in {p["pairKey"] for p in rest} and len(rest) == 3
    assert first["pairKey"] == pair_key(first["left"], first["right"])


def test_manifest_loader(tmp_path):
    path = tmp_path / "manifest.json"
    assert practice.load_manifest(path) == []  # missing
    path.write_text("not json")
    assert practice.load_manifest(path) == []
    other = tmp_path / "m2.json"
    old_id = {"id": "met-01", "file": "met-01.webp", "title": "Crimson armour", "event": "Met Gala"}
    other.write_text(json.dumps({"looks": [LOOKS[0], old_id, {"id": "BAD", "file": "x", "title": "t", "event": "e"}, 5]}))
    assert practice.load_manifest(other) == [LOOKS[0], old_id]


def test_add_practice_only_below_two_real_duels():
    store = {"userId": "player-1", "matchups": [], "practiceVotes": []}
    add_practice(store, LOOKS)
    assert store["practice"] and set(store["practiceLooks"]) <= set(EVENT)
    look = store["practiceLooks"]["campus-001"]
    assert look["image"].endswith("/campus-001.webp") and look["title"] == "Campus #1" and look["event"] == "Campus"
    # A returning player (already voted) does not get practice looks when 2+ real duels exist
    busy = {"userId": "player-1", "matchups": [{}, {}], "votes": ["a:b"], "practiceVotes": []}
    add_practice(busy, LOOKS)
    assert busy["practice"] == [] and busy["practiceLooks"] == {}
    # A brand-new player (0 votes, 0 practice votes) still gets practice looks for the tutorial
    fresh = {"userId": "player-2", "matchups": [{}, {}], "votes": [], "practiceVotes": []}
    add_practice(fresh, LOOKS)
    assert fresh["practice"] and fresh["practiceLooks"]


def test_image_url_uses_base_url_when_configured():
    assert practice.image_url("campus-001.webp", base_url="") == "/practice/campus-001.webp"
    assert (
        practice.image_url("campus-001.webp", base_url="https://example.supabase.co/storage/v1/object/public/aura-practice/")
        == "https://example.supabase.co/storage/v1/object/public/aura-practice/campus-001.webp"
    )


def test_build_flat_folder_converts_and_writes_manifest(tmp_path):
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


def test_build_style_subfolders_writes_custom_images_dir(tmp_path):
    src, out, imgs = tmp_path / "Outfit", tmp_path / "practice", tmp_path / "cache"
    (src / "Campus").mkdir(parents=True)
    (src / "winter").mkdir(parents=True)
    Image.new("RGB", (600, 800), "navy").save(src / "Campus" / "1001.jpg")
    Image.new("RGB", (600, 800), "green").save(src / "Campus" / "1002.jpg")
    Image.new("RGB", (600, 800), "white").save(src / "winter" / "2001.png")
    assert practice.main(["build", str(src), "--out", str(out), "--images-dir", str(imgs)]) == 0
    manifest = json.loads((out / "manifest.json").read_text())
    assert [look["id"] for look in manifest["looks"]] == ["campus-001", "campus-002", "winter-001"]
    assert [look["event"] for look in manifest["looks"]] == ["Campus", "Campus", "Winter"]
    assert (imgs / "campus-001.webp").is_file()
    assert not (out / "images").exists()


def test_blur_pil_uses_rgb_fast_path_and_respects_monkeypatch(monkeypatch):
    from aura import blur_heads

    rgb_calls = []
    monkeypatch.setattr(blur_heads, "detect_heads_opencv_rgb", lambda rgb: rgb_calls.append(rgb.shape) or [])
    img = Image.new("RGB", (64, 64), "white")
    out, count = practice._blur_pil(img)
    assert count == 0 and out is img and rgb_calls == [(64, 64, 3)]

    bytes_calls = []
    monkeypatch.setattr(
        blur_heads,
        "detect_heads_opencv",
        lambda data: bytes_calls.append(len(data)) or [(0.1, 0.1, 0.4, 0.4)],
    )
    out2, count2 = practice._blur_pil(img)
    assert count2 == 1 and out2 is not img and len(bytes_calls) == 1


def test_encode_look_applies_exif_before_3_4_crop(tmp_path):
    # Raw 1200x900 landscape with EXIF Rotate 270 (6) -> upright 900x1200 portrait.
    # Left half (x < 600) becomes top half (y < 600) after 90° CW rotation (ROTATE_270).
    raw = Image.new("RGB", (1200, 900), "blue")
    for x in range(600):
        for y in range(900):
            raw.putpixel((x, y), (220, 20, 20))
    exif = Image.Exif()
    exif[0x0112] = 6
    src = tmp_path / "rotated.jpg"
    raw.save(src, format="JPEG", exif=exif.tobytes())

    webp = practice.encode_look(src, blur_faces=False)
    with Image.open(__import__("io").BytesIO(webp)) as out:
        assert out.size == (900, 1200)
        assert out.getpixel((450, 200))[0] > 180  # top is red
        assert out.getpixel((450, 1000))[2] > 180  # bottom is blue


def test_save_webp_uses_method_2_and_falls_back_to_method_6(monkeypatch):
    methods: list[int] = []
    orig_save = Image.Image.save

    def spy_save(self, fp, format=None, **params):
        if format == "WEBP":
            methods.append(params.get("method"))
        return orig_save(self, fp, format=format, **params)

    monkeypatch.setattr(Image.Image, "save", spy_save)
    img = Image.new("RGB", (200, 200), "green")
    data = practice._save_webp(img)
    assert methods == [2] and data

    methods.clear()
    monkeypatch.setattr(practice, "MAX_BYTES", 10)
    data2 = practice._save_webp(img)
    assert methods[-1] == 6 and all(m == 2 for m in methods[:-1]) and data2


def test_build_preserves_deterministic_order_under_parallel_encoding(tmp_path):
    src, out = tmp_path / "Outfit", tmp_path / "out"
    for cat in ("Campus", "Date", "Office"):
        (src / cat).mkdir(parents=True)
        for i in range(4):
            Image.new("RGB", (300, 400), "navy").save(src / cat / f"img_{i}.png")
    looks = practice.build(src, out, blur_faces=False)
    assert [look["id"] for look in looks] == [
        *(f"campus-00{i}" for i in range(1, 5)),
        *(f"date-00{i}" for i in range(1, 5)),
        *(f"office-00{i}" for i in range(1, 5)),
    ]
