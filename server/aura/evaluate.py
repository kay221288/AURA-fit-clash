"""Evaluation harness for the two Gemini checks, against labelled fixtures.

Run ``python -m aura.evaluate tidy --fixtures DIR`` or
``python -m aura.evaluate fit --fixtures DIR`` (see ``eval/README.md``).

* ``tidy``: ``DIR/labels.csv`` has columns ``file,is_clothing,messy,category``.
  Reports accuracy / precision / recall / F1 for "messy", accuracy for
  ``is_clothing``, a category confusion matrix and latency p50/p95.
* ``fit``: ``DIR/cases.json`` is a list of
  ``{"worn": "x.jpg", "pieces": [{"file", "label"}], "expected": "pass"|"fail"}``.
  Reports a pass/fail/unsure confusion matrix, false-accept and false-reject
  rates and latency.

* ``selfie``: ``DIR/labels.csv`` has columns ``file,expected`` (ok, blur, dark,
  bright or cropped). Runs the OpenCV pre-check only (no Gemini key needed) and
  prints a confusion matrix, the false-reject rate on ok photos and per-file metrics.

Calls run two at a time and a rate-limit (429) error is retried with backoff.
Without ``GEMINI_API_KEY`` the tidy and fit commands exits with status 2. The metric maths
(``binary_metrics``, ``confusion``, ``percentile``) are pure functions.
"""

from __future__ import annotations

import argparse
import asyncio
import csv
import json
import sys
import time
from collections import Counter
from collections.abc import Awaitable, Callable, Sequence
from pathlib import Path
from typing import Any

from .ai.gemini import Gemini, GeminiUnavailable
from .config import get_settings
from .images import for_ai

CONCURRENCY = 2
MAX_ATTEMPTS = 4
BACKOFF_SECONDS = 2.0
VERDICTS = ("pass", "fail", "unsure")

Sleep = Callable[[float], Awaitable[None]]


# -- pure metric functions ---------------------------------------------------


def _ratio(numerator: float, denominator: float) -> float:
    return numerator / denominator if denominator else 0.0


def binary_metrics(y_true: Sequence[bool], y_pred: Sequence[bool]) -> dict[str, float]:
    """Counts plus accuracy, precision, recall and F1 (0.0 when undefined)."""
    pairs = list(zip(y_true, y_pred, strict=True))
    tp = sum(1 for t, p in pairs if t and p)
    fp = sum(1 for t, p in pairs if not t and p)
    fn = sum(1 for t, p in pairs if t and not p)
    tn = sum(1 for t, p in pairs if not t and not p)
    precision = _ratio(tp, tp + fp)
    recall = _ratio(tp, tp + fn)
    return {
        "tp": tp, "fp": fp, "fn": fn, "tn": tn,
        "accuracy": _ratio(tp + tn, len(pairs)),
        "precision": precision,
        "recall": recall,
        "f1": _ratio(2 * precision * recall, precision + recall),
    }


def confusion(
    y_true: Sequence[str], y_pred: Sequence[str], labels: Sequence[str] | None = None
) -> dict[str, dict[str, int]]:
    """``matrix[true][predicted]`` counts. Labels default to everything seen."""
    names = list(labels) if labels is not None else sorted(set(y_true) | set(y_pred))
    matrix = {t: {p: 0 for p in names} for t in names}
    for t, p in zip(y_true, y_pred, strict=True):
        if t in matrix and p in matrix[t]:
            matrix[t][p] += 1
    return matrix


def percentile(values: Sequence[float], q: float) -> float:
    """The ``q``-th percentile (0-100) by linear interpolation; 0.0 if empty."""
    if not values:
        return 0.0
    ordered = sorted(values)
    position = (len(ordered) - 1) * q / 100.0
    low = int(position)
    high = min(low + 1, len(ordered) - 1)
    return ordered[low] + (ordered[high] - ordered[low]) * (position - low)


def latency_summary(latencies: Sequence[float]) -> dict[str, float]:
    return {"p50": round(percentile(latencies, 50), 3), "p95": round(percentile(latencies, 95), 3)}


# -- fixtures ----------------------------------------------------------------


def _truthy(text: str) -> bool:
    return text.strip().lower() in {"1", "true", "yes", "y", "t"}


def load_tidy_labels(directory: Path) -> list[dict[str, Any]]:
    """Read ``labels.csv``: ``file,is_clothing,messy,category``."""
    with (directory / "labels.csv").open(newline="", encoding="utf-8") as handle:
        return [
            {
                "file": row["file"].strip(),
                "is_clothing": _truthy(row["is_clothing"]),
                "messy": _truthy(row["messy"]),
                "category": (row.get("category") or "").strip() or None,
            }
            for row in csv.DictReader(handle)
            if (row.get("file") or "").strip()
        ]


def load_fit_cases(directory: Path) -> list[dict[str, Any]]:
    """Read ``cases.json`` and check each case has a valid ``expected``."""
    cases = json.loads((directory / "cases.json").read_text(encoding="utf-8"))
    for case in cases:
        if case.get("expected") not in ("pass", "fail"):
            raise ValueError(f"case for {case.get('worn')!r}: expected must be 'pass' or 'fail'")
    return cases


SELFIE_LABELS = ("ok", "blur", "dark", "bright", "cropped")


def load_selfie_labels(directory: Path) -> list[dict[str, str]]:
    """Read ``labels.csv``: ``file,expected``."""
    with (directory / "labels.csv").open(newline="", encoding="utf-8") as handle:
        rows = [
            {"file": row["file"].strip(), "expected": row["expected"].strip().lower()}
            for row in csv.DictReader(handle)
            if (row.get("file") or "").strip()
        ]
    for row in rows:
        if row["expected"] not in SELFIE_LABELS:
            raise ValueError(f"{row['file']}: expected must be one of {', '.join(SELFIE_LABELS)}")
    return rows


def run_selfie(rows: Sequence[dict[str, str]], directory: Path) -> dict[str, Any]:
    """Measure every photo and predict its issue, with ``cropped`` switched on."""
    from . import photo_check

    files, errors = [], []
    for row in rows:
        try:
            metrics = photo_check.measure((directory / row["file"]).read_bytes())
        except (OSError, ValueError, ImportError) as error:
            errors.append(f"{row['file']}: {error}")
            continue
        predicted = photo_check.classify(metrics, cropped_enforced=True) or "ok"
        files.append({"file": row["file"], "expected": row["expected"], "predicted": predicted, **metrics})
    matrix = {t: {p: 0 for p in SELFIE_LABELS} for t in SELFIE_LABELS}
    for item in files:
        matrix[item["expected"]][item["predicted"]] += 1
    good = [item for item in files if item["expected"] == "ok"]
    rejected = sum(item["predicted"] != "ok" for item in good)
    return {
        "check": "selfie",
        "evaluated": len(files),
        "errors": errors,
        "confusion": matrix,
        "false_reject_rate": _ratio(rejected, len(good)),
        "files": sorted(files, key=lambda item: item.get("edge") or 0),
    }


# -- calling Gemini ----------------------------------------------------------


def _is_rate_limit(error: GeminiUnavailable) -> bool:
    text = str(error).lower()
    return "429" in text or "limit" in text


async def call_with_retry(
    make_call: Callable[[], Awaitable[Any]],
    sleep: Sleep = asyncio.sleep,
    attempts: int = MAX_ATTEMPTS,
    backoff: float = BACKOFF_SECONDS,
) -> tuple[Any, float]:
    """Run a Gemini call; retry rate limits with doubling backoff.

    Returns ``(result, seconds)`` where seconds times the successful attempt.
    Other errors (and the last rate-limit error) are raised.
    """
    for attempt in range(attempts):
        started = time.perf_counter()
        try:
            result = await make_call()
        except GeminiUnavailable as error:
            if not _is_rate_limit(error) or attempt == attempts - 1:
                raise
            await sleep(backoff * 2**attempt)
        else:
            return result, time.perf_counter() - started
    raise GeminiUnavailable("unreachable")  # pragma: no cover


async def _run_all(
    jobs: Sequence[Callable[[], Awaitable[Any]]], sleep: Sleep, concurrency: int
) -> list[tuple[Any, float] | Exception]:
    gate = asyncio.Semaphore(concurrency)

    async def one(job: Callable[[], Awaitable[Any]]) -> tuple[Any, float] | Exception:
        async with gate:
            try:
                return await call_with_retry(job, sleep)
            except (GeminiUnavailable, OSError, ValueError) as error:
                return error

    return list(await asyncio.gather(*(one(job) for job in jobs)))


async def run_tidy(
    gemini: Any, rows: Sequence[dict[str, Any]], directory: Path,
    sleep: Sleep = asyncio.sleep, concurrency: int = CONCURRENCY,
) -> dict[str, Any]:
    """Run ``tidy_check`` on every labelled image and build the report."""

    def job(row: dict[str, Any]) -> Callable[[], Awaitable[Any]]:
        async def call() -> Any:
            return await gemini.tidy_check(for_ai((directory / row["file"]).read_bytes()))
        return call

    outcomes = await _run_all([job(r) for r in rows], sleep, concurrency)
    done = [(r, o[0], o[1]) for r, o in zip(rows, outcomes) if not isinstance(o, Exception)]
    errors = [{"file": r["file"], "error": str(o)} for r, o in zip(rows, outcomes) if isinstance(o, Exception)]
    clothing = [(r, v) for r, v, _ in done]
    categorised = [(r, v) for r, v in clothing if r["is_clothing"] and r["category"]]
    return {
        "check": "tidy",
        "images": len(rows),
        "evaluated": len(done),
        "errors": errors,
        "messy": binary_metrics([r["messy"] for r, _ in clothing], [v.messy for _, v in clothing]),
        "is_clothing_accuracy": _ratio(sum(r["is_clothing"] == v.is_clothing for r, v in clothing), len(clothing)),
        "category_confusion": confusion([r["category"] for r, _ in categorised], [v.category or "none" for _, v in categorised]),
        "latency_seconds": latency_summary([t for _, _, t in done]),
    }


async def run_fit(
    gemini: Any, cases: Sequence[dict[str, Any]], directory: Path,
    sleep: Sleep = asyncio.sleep, concurrency: int = CONCURRENCY,
) -> dict[str, Any]:
    """Run ``verify_fit`` on every case and build the report."""

    def job(case: dict[str, Any]) -> Callable[[], Awaitable[Any]]:
        async def call() -> Any:
            pieces = [(p["label"], for_ai((directory / p["file"]).read_bytes())) for p in case["pieces"]]
            worn = for_ai((directory / case["worn"]).read_bytes())
            return await gemini.verify_fit(pieces, worn)
        return call

    outcomes = await _run_all([job(c) for c in cases], sleep, concurrency)
    done = [(c, o[0].verdict, o[1]) for c, o in zip(cases, outcomes) if not isinstance(o, Exception)]
    errors = [{"worn": c["worn"], "error": str(o)} for c, o in zip(cases, outcomes) if isinstance(o, Exception)]
    expected_fail = [p for c, p, _ in done if c["expected"] == "fail"]
    expected_pass = [p for c, p, _ in done if c["expected"] == "pass"]
    counts = Counter(p for _, p, _ in done)
    return {
        "check": "fit",
        "cases": len(cases),
        "evaluated": len(done),
        "errors": errors,
        "confusion": confusion([c["expected"] for c, _, _ in done], [p for _, p, _ in done], VERDICTS),
        "verdict_counts": dict(counts),
        "false_accept_rate": _ratio(expected_fail.count("pass"), len(expected_fail)),
        "false_reject_rate": _ratio(expected_pass.count("fail"), len(expected_pass)),
        "latency_seconds": latency_summary([t for _, _, t in done]),
    }


# -- output / CLI ------------------------------------------------------------


def render(report: dict[str, Any]) -> str:
    """Plain-text report."""
    if report["check"] == "selfie":
        lines = [f"selfie evaluation: {report['evaluated']} evaluated, {len(report['errors'])} errors"]
        lines.append("confusion (rows = expected, columns = predicted):")
        for true, row in report["confusion"].items():
            lines.append(f"  {true:<8} " + " ".join(f"{p}:{n}" for p, n in row.items()))
        lines.append(f"false-reject rate on ok photos {report['false_reject_rate']:.2f}")
        lines.append("per file, sharpest last: edge sharpness brightness dark bright person_height")
        for item in report["files"]:
            lines.append(
                f"  {item['file']:<28} {item['expected']:<7}>{item['predicted']:<7} "
                f"{item.get('edge')!s:>6} {item['sharpness']:>8} {item['brightness']:>6} {item['dark_share']:>5} {item['bright_share']:>5} {item['person_height']}"
            )
        lines += [f"  error: {error}" for error in report["errors"]]
        return "\n".join(lines)
    lines = [f"{report['check']} evaluation: {report['evaluated']} evaluated, {len(report['errors'])} errors"]
    if report["check"] == "tidy":
        m = report["messy"]
        lines += [
            f"messy: accuracy {m['accuracy']:.2f} precision {m['precision']:.2f} recall {m['recall']:.2f} f1 {m['f1']:.2f}"
            f"  (tp {m['tp']} fp {m['fp']} fn {m['fn']} tn {m['tn']})",
            f"is_clothing accuracy: {report['is_clothing_accuracy']:.2f}",
            "category confusion (rows = true, columns = predicted):",
        ]
        for true, row in report["category_confusion"].items():
            lines.append(f"  {true:<10} " + " ".join(f"{p}:{n}" for p, n in row.items() if n))
    else:
        lines.append("confusion (rows = expected, columns = verdict):")
        for true, row in report["confusion"].items():
            lines.append(f"  {true:<7} " + " ".join(f"{p}:{n}" for p, n in row.items()))
        lines.append(f"false-accept rate {report['false_accept_rate']:.2f}, false-reject rate {report['false_reject_rate']:.2f}")
    lat = report["latency_seconds"]
    lines.append(f"latency p50 {lat['p50']}s p95 {lat['p95']}s")
    for error in report["errors"]:
        lines.append(f"  error: {error}")
    return "\n".join(lines)


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m aura.evaluate", description="Evaluate the Gemini checks.")
    parser.add_argument("check", choices=["tidy", "fit", "selfie"])
    parser.add_argument("--fixtures", type=Path, required=True, help="folder with the labelled fixtures")
    parser.add_argument("--limit", type=int, default=None, help="only evaluate the first N items")
    parser.add_argument("--json", action="store_true", help="machine-readable output")
    args = parser.parse_args(argv)

    if args.check == "selfie":
        try:
            report = run_selfie(load_selfie_labels(args.fixtures)[: args.limit], args.fixtures)
        except (OSError, ValueError, KeyError) as error:
            print(f"Could not load fixtures: {error}", file=sys.stderr)
            return 2
        print(json.dumps(report, indent=2) if args.json else render(report))
        return 0

    settings = get_settings()
    if not settings.has_gemini:
        print("GEMINI_API_KEY is not set. Add it to .env or the environment to run the evaluation.", file=sys.stderr)
        return 2
    gemini = Gemini(api_key=settings.gemini_api_key, model=settings.gemini_model)
    try:
        if args.check == "tidy":
            items = load_tidy_labels(args.fixtures)[: args.limit]
            report = asyncio.run(run_tidy(gemini, items, args.fixtures))
        else:
            items = load_fit_cases(args.fixtures)[: args.limit]
            report = asyncio.run(run_fit(gemini, items, args.fixtures))
    except (OSError, ValueError, KeyError) as error:
        print(f"Could not load fixtures: {error}", file=sys.stderr)
        return 2
    print(json.dumps(report, indent=2) if args.json else render(report))
    return 0


if __name__ == "__main__":
    sys.exit(main())
