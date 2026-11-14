# FashionCLIP catalog

Tidy Check swaps a messy wardrobe photo for the closest clean image in this
catalog. The images and embeddings are built locally and are not committed.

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
