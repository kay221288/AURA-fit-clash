"""OpenCV pre-check of the mirror selfie: blur, light, and (log-only) framing.

Runs before the photo is stored and before Gemini, so a clearly unusable photo
costs nothing. Only obvious failures reject; a missing OpenCV or an undecodable
file returns ``skipped`` and the entry carries on (an outage never blocks an upload).
"""

from __future__ import annotations

import io
import logging
import threading
from dataclasses import dataclass, field
from typing import Any

log = logging.getLogger(__name__)
_THREAD_LOCAL = threading.local()

LONG_EDGE = 640
# Blur: the 99th-percentile Laplacian edge over the photo's own contrast (std), so a dim but
# focused photo scores like a bright one. Calibrated 2026-12-03 on 22 real full-body outfit
# photos and degraded copies: focused and dim >= 0.91, slightly soft >= 0.46, heavy blur <= 0.18.
EDGE_MIN = 0.35
DARK_BRIGHTNESS_MAX, DARK_SHARE_MIN = 35.0, 0.6
BRIGHT_BRIGHTNESS_MIN, BRIGHT_SHARE_MIN = 235.0, 0.6
DARK_PIXEL, BRIGHT_PIXEL = 20, 245
HOG_MIN_SIZE = (128, 64)  # rows, columns: the default people detector's window
# The "whole body in frame" signal is log-only: on 2026-12-03 the default HOG people detector found
# the person in only 10 of 22 sharp full-body outfit photos, far too unreliable to reject on.
CROPPED_ENFORCED = False
CROPPED_MIN_HEIGHT = 0.6


@dataclass(frozen=True)
class SelfieCheck:
    status: str  # "ok" | "fail" | "skipped"
    issue: str | None = None  # "blur" | "dark" | "bright" | "cropped" | None
    metrics: dict[str, Any] = field(default_factory=dict)

    def to_json(self) -> dict[str, Any]:
        return {"status": self.status, "issue": self.issue, "metrics": dict(self.metrics)}


def _skipped(reason: str) -> SelfieCheck:
    return SelfieCheck("skipped", None, {"reason": reason})


def _decode_flag(cv2: Any, data: bytes) -> int:
    try:
        from PIL import Image

        with Image.open(io.BytesIO(data)) as probe:
            if probe.format == "JPEG":
                long_side = max(probe.size)
                if long_side >= 8 * LONG_EDGE:
                    return cv2.IMREAD_REDUCED_COLOR_8
                if long_side >= 4 * LONG_EDGE:
                    return cv2.IMREAD_REDUCED_COLOR_4
                if long_side >= 2 * LONG_EDGE:
                    return cv2.IMREAD_REDUCED_COLOR_2
    except Exception:  # noqa: BLE001 - fall back to full decode; imdecode handles/rejects bad bytes
        pass
    return cv2.IMREAD_COLOR


def _hog_detector(cv2: Any) -> Any:
    hog = getattr(_THREAD_LOCAL, "hog", None)
    if hog is None:
        hog = cv2.HOGDescriptor()
        hog.setSVMDetector(cv2.HOGDescriptor_getDefaultPeopleDetector())
        _THREAD_LOCAL.hog = hog
    return hog


def measure(data: bytes) -> dict[str, Any]:
    """The raw metrics for an image; raises on an unreadable file or missing OpenCV."""
    import cv2
    import numpy as np

    buf = np.frombuffer(data, np.uint8)
    flag = _decode_flag(cv2, data)
    image = cv2.imdecode(buf, flag)
    if image is None and flag != cv2.IMREAD_COLOR:
        image = cv2.imdecode(buf, cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("unreadable image")
    height, width = image.shape[:2]
    scale = LONG_EDGE / max(height, width)
    if scale < 1:
        image = cv2.resize(image, (max(1, round(width * scale)), max(1, round(height * scale))), interpolation=cv2.INTER_AREA)
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    lap = cv2.Laplacian(gray, cv2.CV_64F)
    metrics: dict[str, Any] = {
        "sharpness": round(float(lap.var()), 2),
        "edge": round(float(np.percentile(np.abs(lap), 99) / max(float(gray.std()), 1e-6)), 3),
        "brightness": round(float(gray.mean()), 2),
        "dark_share": round(float((gray < DARK_PIXEL).mean()), 4),
        "bright_share": round(float((gray > BRIGHT_PIXEL).mean()), 4),
        "person_found": None,
        "person_height": None,
    }
    # HOG segfaults on an image smaller than its 64x128 window, so tiny photos skip the person signal.
    if gray.shape[0] < HOG_MIN_SIZE[0] or gray.shape[1] < HOG_MIN_SIZE[1]:
        return metrics
    try:
        hog = _hog_detector(cv2)
        boxes, _ = hog.detectMultiScale(gray, winStride=(8, 8), padding=(8, 8), scale=1.05)
        tallest = max((int(box[3]) for box in boxes), default=0)
        metrics["person_found"] = len(boxes) > 0
        metrics["person_height"] = round(tallest / gray.shape[0], 3)
    except Exception:  # noqa: BLE001 - the person signal is optional
        log.info("selfie person detection failed", exc_info=True)
    return metrics


def classify(metrics: dict[str, Any], cropped_enforced: bool | None = None) -> str | None:
    """The issue these metrics point to, or None. Dark, bright, blur, then cropped."""
    if metrics["brightness"] < DARK_BRIGHTNESS_MAX and metrics["dark_share"] > DARK_SHARE_MIN:
        return "dark"
    if metrics["brightness"] > BRIGHT_BRIGHTNESS_MIN and metrics["bright_share"] > BRIGHT_SHARE_MIN:
        return "bright"
    if metrics["edge"] < EDGE_MIN:
        return "blur"
    enforced = CROPPED_ENFORCED if cropped_enforced is None else cropped_enforced
    height = metrics.get("person_height")
    if enforced and height is not None and height < CROPPED_MIN_HEIGHT:
        return "cropped"
    return None


def check_selfie(data: bytes) -> SelfieCheck:
    """Never raises: any failure to look at the photo is ``skipped``."""
    try:
        metrics = measure(data)
        issue = classify(metrics)
    except ImportError:
        return _skipped("opencv unavailable")
    except Exception:  # noqa: BLE001 - a tool failure must never block an upload
        return _skipped("unreadable")
    return SelfieCheck("fail" if issue else "ok", issue, metrics)
