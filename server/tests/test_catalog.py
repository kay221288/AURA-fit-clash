"""Catalog tests: tiny fake catalogs, no network, no torch, no onnx."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pytest

from aura import catalog as cat
from aura.catalog import Catalog, dedupe_indices, format_name, infer_category, main


def make_catalog(directory: Path, categories: list[str | None], dim: int = 16, seed: int = 0):
    """Write a fake catalog with random unit embeddings; return the matrix."""
    rng = np.random.default_rng(seed)
    emb = cat.normalize_rows(rng.normal(size=(len(categories), dim)))
    items = [
        {"file": f"item-{i}.png", "name": f"Item {i}", "category": c}
        for i, c in enumerate(categories)
    ]
    directory.mkdir(parents=True, exist_ok=True)
    (directory / "manifest.json").write_text(
        json.dumps({"model": "fake-model", "dim": dim, "items": items})
    )
    np.save(directory / "embeddings.npy", emb.astype(np.float32))
    return emb


def test_load_valid_and_missing(tmp_path):
    make_catalog(tmp_path, ["top", "bottom", None])
    loaded = Catalog.load(tmp_path)
    assert loaded is not None and len(loaded) == 3
    assert Catalog.load(tmp_path / "nowhere") is None


def test_load_rejects_missing_embeddings_and_mismatch(tmp_path):
    make_catalog(tmp_path, ["top", "top"])
    (tmp_path / "embeddings.npy").unlink()
    assert Catalog.load(tmp_path) is None

    make_catalog(tmp_path, ["top", "top"])
    manifest = json.loads((tmp_path / "manifest.json").read_text())
    manifest["items"].append({"file": "extra.png", "name": "X", "category": None})
    (tmp_path / "manifest.json").write_text(json.dumps(manifest))
    assert Catalog.load(tmp_path) is None


def test_load_rejects_garbage_manifest(tmp_path):
    make_catalog(tmp_path, ["top"])
    (tmp_path / "manifest.json").write_text("not json")
    assert Catalog.load(tmp_path) is None


def test_search_exact_hit_and_url(tmp_path):
    emb = make_catalog(tmp_path, ["top", "bottom", "shoes"])
    best = Catalog.load(tmp_path).search(emb[1])[0]
    assert best.file == "item-1.png"
    assert best.url == "/catalog/item-1.png"
    assert best.category == "bottom"
    assert best.score == pytest.approx(1.0, abs=1e-5)


def test_category_filter_and_fallback(tmp_path):
    emb = make_catalog(tmp_path, ["top", "bottom", "top", "shoes"])
    catalog = Catalog.load(tmp_path)
    hits = catalog.search(emb[1], category="top", k=5)
    assert {m.category for m in hits} == {"top"} and len(hits) == 2
    # No dress items: fall back to the whole catalog.
    fallback = catalog.search(emb[1], category="dress", k=1)
    assert fallback[0].file == "item-1.png"


def test_topk_sorted_descending(tmp_path):
    emb = make_catalog(tmp_path, ["top"] * 6)
    hits = Catalog.load(tmp_path).search(emb[2], k=4)
    scores = [m.score for m in hits]
    assert len(hits) == 4 and scores == sorted(scores, reverse=True)
    assert hits[0].file == "item-2.png"


def test_query_is_normalised_defensively(tmp_path):
    emb = make_catalog(tmp_path, ["top", "bottom"])
    hit = Catalog.load(tmp_path).search(emb[0] * 37.0)[0]
    assert hit.file == "item-0.png"
    assert hit.score == pytest.approx(1.0, abs=1e-5)


def test_infer_category():
    assert infer_category(Path("top/x.png")) == "top"
    assert infer_category(Path("Shoes/sub/x.png")) == "shoes"
    assert infer_category(Path("dress-red-01.png")) == "dress"
    assert infer_category(Path("outerwear_coat.png")) == "outerwear"
    assert infer_category(Path("misc/white-tee.png")) is None
    assert infer_category(Path("tee.png")) is None


def test_format_name():
    assert format_name(Path("top/white-tee_01.png")) == "White Tee 01"


def test_dedupe_indices_keeps_first():
    a = np.array([1.0, 0.0], dtype=np.float32)
    near = np.array([0.9999, 0.01], dtype=np.float32)
    near /= np.linalg.norm(near)
    far = np.array([0.0, 1.0], dtype=np.float32)
    assert dedupe_indices(np.stack([a, near, far])) == [0, 2]
    assert dedupe_indices(np.zeros((0, 2), dtype=np.float32)) == []
    assert dedupe_indices(a[None, :]) == [0]


def test_dedupe_indices_matches_reference_on_random_vectors():
    rng = np.random.default_rng(7)
    emb = cat.normalize_rows(rng.normal(size=(120, 64)).astype(np.float32))
    for i in range(5, 120, 7):
        emb[i] = emb[i - 2]
    expected: list[int] = []
    for i in range(len(emb)):
        if expected and float(np.max(emb[expected] @ emb[i])) > cat.DEDUPE_THRESHOLD:
            continue
        expected.append(i)
    assert dedupe_indices(emb) == expected


def test_stats_cli(tmp_path, monkeypatch, capsys):
    make_catalog(tmp_path, ["top", "top", "shoes", None])
    (tmp_path / "fashionclip-vision.onnx").write_bytes(b"x")
    monkeypatch.setattr(cat, "_default_dir", lambda: tmp_path)
    assert main(["stats"]) == 0
    out = capsys.readouterr().out
    assert "Items: 4" in out
    assert "top: 2" in out and "shoes: 1" in out and "uncategorised: 1" in out
    assert "fake-model" in out and "ONNX: present" in out


def test_stats_cli_without_catalog(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(cat, "_default_dir", lambda: tmp_path)
    assert main(["stats"]) == 1
    assert "No catalog" in capsys.readouterr().out


def test_get_catalog_is_cached(tmp_path):
    make_catalog(tmp_path, ["top"])
    cat._cached_catalog.cache_clear()
    assert cat.get_catalog(tmp_path) is cat.get_catalog(tmp_path)
