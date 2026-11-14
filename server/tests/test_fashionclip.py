"""Encoder tests: no torch, no onnx, no network."""

from __future__ import annotations

import builtins
import io

import numpy as np
from PIL import Image

from aura.ai import fashionclip as fc


def png_bytes(width: int, height: int, color=(200, 30, 90)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (width, height), color).save(buf, format="PNG")
    return buf.getvalue()


def test_preprocess_shape_dtype_and_non_square():
    out = fc.preprocess(png_bytes(300, 120), size=224)
    assert out.shape == (1, 3, 224, 224) and out.dtype == np.float32
    assert fc.preprocess(png_bytes(50, 80), size=64).shape == (1, 3, 64, 64)


def test_preprocess_normalisation_values():
    out = fc.preprocess(png_bytes(40, 40, (255, 0, 128)), size=32)
    for channel, value in enumerate((255, 0, 128)):
        expected = (value / 255 - fc.CLIP_MEAN[channel]) / fc.CLIP_STD[channel]
        assert np.allclose(out[0, channel], expected, atol=1e-4)


def test_preprocess_handles_rgba():
    buf = io.BytesIO()
    Image.new("RGBA", (30, 30), (10, 20, 30, 0)).save(buf, format="PNG")
    assert fc.preprocess(buf.getvalue(), size=16).shape == (1, 3, 16, 16)


def test_unit_vector():
    v = fc._unit(np.array([[3.0, 4.0]]))
    assert v.shape == (2,) and np.isclose(np.linalg.norm(v), 1.0)


def test_load_encoder_none_when_nothing_installed(tmp_path, monkeypatch):
    (tmp_path / fc.ONNX_FILE).write_bytes(b"not a model")
    real_import = builtins.__import__

    def blocked(name, *args, **kwargs):
        if name.split(".")[0] in {"onnxruntime", "torch", "open_clip"}:
            raise ImportError(f"{name} blocked for test")
        return real_import(name, *args, **kwargs)

    monkeypatch.setattr(builtins, "__import__", blocked)
    fc._load_encoder.cache_clear()
    assert fc.load_encoder(tmp_path) is None
    fc._load_encoder.cache_clear()


def test_load_encoder_none_for_empty_dir(tmp_path, monkeypatch):
    real_import = builtins.__import__

    def blocked(name, *args, **kwargs):
        if name.split(".")[0] in {"torch", "open_clip"}:
            raise ImportError(name)
        return real_import(name, *args, **kwargs)

    monkeypatch.setattr(builtins, "__import__", blocked)
    fc._load_encoder.cache_clear()
    assert fc.load_encoder(tmp_path / "missing") is None
    fc._load_encoder.cache_clear()


def test_read_manifest_tolerates_bad_files(tmp_path):
    assert fc.read_manifest(tmp_path) == {}
    (tmp_path / "manifest.json").write_text("[1]")
    assert fc.read_manifest(tmp_path) == {}
