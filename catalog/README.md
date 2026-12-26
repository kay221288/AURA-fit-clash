# FashionCLIP catalog (optional fallback)

> **Note:** Clean Fit studio garment regeneration now uses the **paid Google Gemini Image API** (`server/aura/ai/tidy_image.py`, `gemini-2.5-flash-image`, gated by Clean Fit Coins) to regenerate each player's exact garment into a studio cutout.

This optional local catalog lets Tidy Check suggest a lookalike clean image when a messy upload is flagged. The images and embeddings are built locally and are not committed.

```
catalog/
  images/            clean PNGs, optionally in category folders (images/top/white-tee.png)
  manifest.json      item names and categories, aligned with embeddings.npy
  embeddings.npy     Marqo-FashionCLIP image embeddings
  fashionclip-vision.onnx   optional: lets the server embed uploads without torch
```

Build it once on a machine with a few GB of RAM:

```bash
cd server
uv pip install -e ".[ml]"                         # torch + open_clip, build-time only
.venv/bin/aura-catalog build --images ../path/to/clean-pngs --out ../catalog
.venv/bin/aura-catalog export-onnx --out ../catalog   # so the web server can run without torch
.venv/bin/aura-catalog stats
```

Without a catalog the app still works: messy photos are flagged instead of swapped.
