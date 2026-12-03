# Evaluating the AI checks

`python -m aura.evaluate` measures how well the two Gemini checks (Tidy Check
and Fit Verify) agree with photos you have labelled yourself. It needs
`GEMINI_API_KEY` (otherwise it exits with status 2), and it makes real API
calls, two at a time, retrying rate limits with backoff.

```
cd server
.venv/bin/python -m aura.evaluate tidy --fixtures eval/my-tidy-set
.venv/bin/python -m aura.evaluate fit  --fixtures eval/my-fit-set --limit 10 --json
```

## Tidy fixtures

A folder with the images and a `labels.csv`. See `tidy-sample/labels.csv` for the
format (its images are not included: add your own photos).

| column | meaning |
| --- | --- |
| `file` | image file name in the same folder |
| `is_clothing` | `true` if the photo shows a garment or accessory, else `false` |
| `messy` | `true` if the background is cluttered, the item is on a person, or it is badly framed or lit, so a catalog photo should replace it |
| `category` | `top`, `bottom`, `dress`, `shoes`, `outerwear` or `accessory`; leave empty when `is_clothing` is false |

Label rules: judge the photo as a stranger would, label before you run the
tool, and keep ambiguous photos out. Aim for roughly 50 images per class
(clean, messy, not clothing, and each category) so the percentages mean
something.

## Fit fixtures

A folder with `cases.json` and the images:

```json
[
  {"worn": "look1-worn.jpg",
   "pieces": [{"file": "look1-top.jpg", "label": "White shirt"},
              {"file": "look1-jeans.jpg", "label": "Blue jeans"}],
   "expected": "pass"},
  {"worn": "look2-worn.jpg", "pieces": [{"file": "look2-top.jpg", "label": "Red top"}], "expected": "fail"}
]
```

`pass` means the worn photo shows exactly the listed pieces. `fail` means it
shows different or extra pieces (make some of each). Cover both so false
accepts and false rejects can be measured.

## Selfie fixtures

`python -m aura.evaluate selfie --fixtures DIR` tests the OpenCV mirror-selfie
pre-check (`aura/photo_check.py`). It needs no Gemini key and makes no network calls.
The folder holds the photos and a `labels.csv`:

| column | meaning |
| --- | --- |
| `file` | image file name in the same folder |
| `expected` | `ok`, `blur`, `dark`, `bright` or `cropped` (not head to toe) |

It prints a confusion matrix (rows = expected, columns = predicted; `cropped` is
predicted as if `CROPPED_ENFORCED` were on), the false-reject rate on `ok` photos,
and per-file sharpness, brightness, dark and bright share and person height,
sorted by sharpness, so `EDGE_MIN` (blur), the light thresholds and `CROPPED_MIN_HEIGHT`
can be tuned. Keep the false-reject rate near zero before enforcing `cropped`.

## Consent

Only use photos of people who agreed, in writing or by message, that their
photo may be used and sent to the Gemini API. Prefer flat-lay or mannequin
photos, crop out faces, and never commit fixtures with people to a public repo.

## Reading the report

* **messy precision**: of photos flagged messy, how many really were. Low means
  good photos get swapped for catalog ones.
* **messy recall**: of truly messy photos, how many were caught. Low means
  clutter slips through.
* **F1**: the balance of the two. Watch it more than accuracy when one class is rare.
* **category confusion**: rows are the true category, columns what Gemini said;
  a strong diagonal is good, off-diagonal counts show which categories get mixed up.
* **fit confusion**: expected (rows) against `pass` / `fail` / `unsure`.
  **False-accept rate** is the share of `fail` cases that passed (cheating
  gets through); **false-reject rate** is the share of `pass` cases that were
  failed (honest players blocked). `unsure` is neither, so check how often it occurs.
* **latency p50 / p95**: median and slow-tail time per call in seconds.
* `errors` lists images that could not be evaluated; they are left out of the metrics.
