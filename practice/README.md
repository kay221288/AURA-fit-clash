# Practice looks

New players judge these "event looks" (Met Gala, Oscars, runway, street style) while fewer than two real duels are open, so their first votes and starter AURA don't wait on other players.

- `manifest.json` lists the looks: `{"looks": [{"id": "met-01", "file": "met-01.webp", "title": "Crimson armour", "event": "Met Gala"}]}`. Ids match `^[a-z]+-[0-9]{2}$`.
- `images/` holds the 900x1200 webp files, served at `/practice/<file>`.

The looks are AI-generated with Adobe Firefly. They are not real people or real outfits.

To rebuild from a folder of renders named `<id>__<Title words>__<Event>.png|jpg|webp`:

```
cd server && python -m aura.practice build /path/to/renders
```

The folder is read from `AURA_PRACTICE_DIR` (default: this folder).
