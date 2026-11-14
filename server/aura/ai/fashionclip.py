"""Image encoders for the Tidy Check catalog lookup (Marqo-FashionCLIP).

The web host has roughly 512 MB of RAM, so request-time code must stay light:

1. ``OnnxEncoder``  - the vision tower exported to ONNX, run by onnxruntime.
2. ``TorchEncoder`` - open_clip + torch, only if the developer installed them.
3. Otherwise ``load_encoder`` returns ``None`` and the app flags messy photos
   without swapping them.

onnxruntime, torch and open_clip are imported lazily inside functions, so
importing this module costs only numpy and Pillow.
"""

from __future__ import annotations

import io
import json
import logging
import threading
from functools import lru_cache
from pathlib import Path
from typing import Protocol, Sequence

import numpy as np
from PIL import Image

log = logging.getLogger(__name__)

ONNX_FILE = "fashionclip-vision.onnx"
MANIFEST_FILE = "manifest.json"
DEFAULT_MODEL = "hf-hub:Marqo/marqo-fashionCLIP"

# OpenAI CLIP preprocessing constants, used when the manifest has none.
DEFAULT_SIZE = 224
CLIP_MEAN = (0.48145466, 0.4578275, 0.40821073)
CLIP_STD = (0.26862954, 0.26130258, 0.27577711)


class Encoder(Protocol):
    """Anything that turns image bytes into a unit-length embedding."""

    def embed(self, image: bytes) -> np.ndarray:
        """Return a 1-D float32, L2-normalised embedding."""
        ...


def _unit(vector: np.ndarray) -> np.ndarray:
    """Flatten to 1-D float32 and scale to unit length (zero stays zero)."""
    flat = np.asarray(vector, dtype=np.float32).reshape(-1)
    norm = float(np.linalg.norm(flat))
    return flat / norm if norm > 0 else flat


def preprocess(
    image: bytes,
    size: int = DEFAULT_SIZE,
    mean: Sequence[float] = CLIP_MEAN,
    std: Sequence[float] = CLIP_STD,
) -> np.ndarray:
    """Decode and prepare an image for CLIP, using only Pillow and numpy.

    Steps: RGB, bicubic resize of the short side to ``size``, centre crop to
    ``size`` x ``size``, scale to [0, 1], normalise, reorder to CHW and add a
    batch axis. Returns float32 of shape ``(1, 3, size, size)``.
    """
    with Image.open(io.BytesIO(image)) as opened:
        img = opened.convert("RGB")
    width, height = img.size
    scale = size / min(width, height)
    new_w = max(size, round(width * scale))
    new_h = max(size, round(height * scale))
    img = img.resize((new_w, new_h), Image.Resampling.BICUBIC)
    left = (new_w - size) // 2
    top = (new_h - size) // 2
    img = img.crop((left, top, left + size, top + size))

    pixels = np.asarray(img, dtype=np.float32) / 255.0  # HWC in [0, 1]
    pixels = (pixels - np.asarray(mean, dtype=np.float32)) / np.asarray(
        std, dtype=np.float32
    )
    return np.ascontiguousarray(pixels.transpose(2, 0, 1)[None], dtype=np.float32)


def read_manifest(catalog_dir: Path) -> dict:
    """Read ``manifest.json``; an absent or broken file gives ``{}``."""
    try:
        data = json.loads((catalog_dir / MANIFEST_FILE).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


class OnnxEncoder:
    """FashionCLIP vision tower under onnxruntime (small and CPU friendly)."""

    def __init__(self, onnx_path: Path, config: dict | None = None) -> None:
        import onnxruntime  # lazy: optional dependency

        config = config or {}
        self.size = int(config.get("size", DEFAULT_SIZE))
        self.mean = tuple(config.get("mean", CLIP_MEAN))
        self.std = tuple(config.get("std", CLIP_STD))
        self._session = onnxruntime.InferenceSession(
            str(onnx_path), providers=["CPUExecutionProvider"]
        )
        self._input = self._session.get_inputs()[0].name
        self._lock = threading.Lock()

    def embed(self, image: bytes) -> np.ndarray:
        batch = preprocess(image, self.size, self.mean, self.std)
        with self._lock:
            out = self._session.run(None, {self._input: batch})[0]
        return _unit(out)


class TorchEncoder:
    """open_clip + torch fallback. Heavy: only used if the developer opted in."""

    def __init__(self, model_name: str = DEFAULT_MODEL) -> None:
        import open_clip  # lazy: optional dependency
        import torch

        self._torch = torch
        model, _, transform = open_clip.create_model_and_transforms(model_name)
        self._model = model.eval()
        self._transform = transform
        self._lock = threading.Lock()

    def embed(self, image: bytes) -> np.ndarray:
        with Image.open(io.BytesIO(image)) as opened:
            tensor = self._transform(opened.convert("RGB")).unsqueeze(0)
        with self._lock, self._torch.no_grad():
            features = self._model.encode_image(tensor)
        return _unit(features.cpu().numpy())


@lru_cache(maxsize=8)
def _load_encoder(path: str) -> Encoder | None:
    catalog_dir = Path(path)
    manifest = read_manifest(catalog_dir)

    onnx_path = catalog_dir / ONNX_FILE
    if onnx_path.is_file():
        try:
            return OnnxEncoder(onnx_path, manifest.get("preprocess"))
        except Exception as exc:  # missing onnxruntime, corrupt model, ...
            log.warning("ONNX encoder unavailable (%s); trying torch", exc)

    try:
        return TorchEncoder(manifest.get("model") or DEFAULT_MODEL)
    except Exception as exc:  # ImportError, or a failed model download
        log.info("No image encoder available (%s); Tidy Check will not swap", exc)
    return None


def load_encoder(catalog_dir: Path) -> Encoder | None:
    """Pick the best available encoder for ``catalog_dir``; never raises.

    Cached per path, so the model is loaded once per process.
    """
    try:
        return _load_encoder(str(catalog_dir))
    except Exception as exc:  # belt and braces: the app must keep running
        log.warning("Encoder loading failed: %s", exc)
        return None
