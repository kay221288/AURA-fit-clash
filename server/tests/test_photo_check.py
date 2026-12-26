"""The OpenCV selfie pre-check, on synthetic photos. No network."""

import builtins

import cv2
import numpy as np

from aura import photo_check
from aura.photo_check import check_selfie


def encode(image: np.ndarray) -> bytes:
    ok, buffer = cv2.imencode(".jpg", image)
    assert ok
    return buffer.tobytes()


def textured() -> np.ndarray:
    """A photo-like frame: hard-edged shapes on a light wall, with a little sensor noise."""
    image = np.full((480, 360, 3), 200, np.uint8)
    cv2.rectangle(image, (110, 60), (250, 300), (40, 30, 90), -1)  # a coat
    cv2.rectangle(image, (130, 300), (230, 440), (30, 30, 30), -1)  # trousers
    cv2.circle(image, (180, 40), 28, (120, 140, 190), -1)
    noise = np.random.default_rng(1).integers(-6, 7, image.shape)
    return np.clip(image.astype(int) + noise, 0, 255).astype(np.uint8)


def test_textured_photo_is_ok():
    result = check_selfie(encode(textured()))
    assert result.status == "ok" and result.issue is None
    assert result.metrics["edge"] >= photo_check.EDGE_MIN
    assert result.to_json()["status"] == "ok"


def test_heavy_blur_fails_as_blur():
    result = check_selfie(encode(cv2.GaussianBlur(textured(), (31, 31), 0)))
    assert (result.status, result.issue) == ("fail", "blur")


def test_black_frame_is_dark_not_blur():
    result = check_selfie(encode(np.zeros((480, 360, 3), np.uint8)))
    assert (result.status, result.issue) == ("fail", "dark")


def test_white_frame_is_bright():
    result = check_selfie(encode(np.full((480, 360, 3), 255, np.uint8)))
    assert (result.status, result.issue) == ("fail", "bright")


def test_garbage_is_skipped():
    result = check_selfie(b"not an image at all" * 20)
    assert result.status == "skipped" and result.issue is None


def test_missing_opencv_is_skipped(monkeypatch):
    real = builtins.__import__

    def fake(name, *args, **kwargs):
        if name == "cv2":
            raise ImportError("no cv2")
        return real(name, *args, **kwargs)

    monkeypatch.setattr(builtins, "__import__", fake)
    assert check_selfie(encode(textured())).status == "skipped"


def test_cropped_is_log_only_by_default():
    assert photo_check.CROPPED_ENFORCED is False
    metrics = {"sharpness": 500.0, "edge": 2.0, "brightness": 120.0, "dark_share": 0.0, "bright_share": 0.0, "person_height": 0.2}
    assert photo_check.classify(metrics) is None
    assert photo_check.classify(metrics, cropped_enforced=True) == "cropped"
    assert check_selfie(encode(textured())).issue != "cropped"


def test_tiny_photo_does_not_crash_person_detection():
    result = check_selfie(encode(np.random.default_rng(3).integers(0, 256, (48, 64, 3), dtype=np.uint8)))
    assert result.status == "ok" and result.metrics["person_height"] is None


def test_large_jpeg_uses_reduced_decode_and_png_falls_back_cleanly():
    large = cv2.resize(textured(), (4000, 3000), interpolation=cv2.INTER_NEAREST)
    large_jpg = encode(large)
    assert photo_check._decode_flag(cv2, large_jpg) == cv2.IMREAD_REDUCED_COLOR_4
    assert check_selfie(large_jpg).status == "ok"

    ok, png_buf = cv2.imencode(".png", textured())
    assert ok
    assert photo_check._decode_flag(cv2, png_buf.tobytes()) == cv2.IMREAD_COLOR
    assert check_selfie(png_buf.tobytes()).status == "ok"
