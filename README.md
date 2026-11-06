# AURA: Fit Clash

A Python closet app: photos with the background removed, daily outfit suggestions, a calendar, trips, inspiration, a wishlist, and Fit Clash voting. Looks are built from clothes you own.

## Run

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
streamlit run app.py
```

The database is created at `data/aura.db` the first time the app starts.

## Layout

- `app.py` — Closet, Outfits, and Fit Clash screens
- `aura/theme.py` — closet grid and flat-lay styling
- `aura/wardrobe.py` — add and remove clothing items
- `aura/outfits.py` — build an outfit from the owner's wardrobe only
- `aura/clash.py` — submit an entry, record a vote, calculate the ranking
- `aura/db.py` — SQLite schema
