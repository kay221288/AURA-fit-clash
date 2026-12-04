# Style School lessons

Duolingo-style fashion lessons and a unit exam. The server serves the manifest at `GET /api/lessons` and the images at `/lessons/<file>`; the database only stores which lessons a player finished (ledger refs `lesson:<id>` and `exam:<unit id>`).

- `manifest.json` lists units, lessons (a card plus questions) and each unit's exam. The schema and the checks are in `server/aura/lessons.py`.
- `images/` holds the 900x1200 webp photos.
- In a drawn chapter (`chapter.toml`), a concept panel and an exam item can name a `photo`, and a choice stage can list `photos`, from the chapter's `photos/` folder. Chapter I's are AI-generated on Higgsfield. The tap, slider and swap stages stay drawn.

Build both from a folder holding `questions.csv` and `photos/`:

```
cd server && python -m aura.lessons build /path/to/source
```

Every problem is printed with its CSV row number, and the exit code is 1 when there is one. The folder is read from `AURA_LESSONS_DIR` (default: this folder); pass `--out DIR` to write elsewhere. A lesson with no valid question, or a missing photo, is not shown to players.
