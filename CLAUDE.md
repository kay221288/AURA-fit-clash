# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

- Setup: `npm install`, then `cd server && uv venv && uv pip install -e ".[dev]"`. Python 3.12+ is required.
- `npm run dev:api`: the FastAPI server on :8000, with reload.
- `npm test`: the whole Python suite, which needs no network. To run one test: `cd server && .venv/bin/pytest tests/test_matchmaking.py -q -k ordering`.
- `npm run build`: builds `dist/`. In production `npm start` (or the `Dockerfile`) serves `dist/` and the API from one process.
- `VITE_DEMO=1 npm run dev`: the UI only, with no Supabase or server (`src/lib/demoStore.js`).
- Python tools, all run from `server/`:
  - `python -m aura.jobs tick|plan` for themed challenges
  - `python -m aura.simulate`
  - `python -m aura.evaluate tidy|fit --fixtures DIR`
  - `python -m aura.audit` (read-only, needs the service key)
  - `aura-catalog build|export-onnx|search|stats`
- Supabase: the repo is linked to project `frtkzjjhbwjwldkbrvyn`, which is production with real users. Use `supabase db query --remote --read-only "..."` to inspect it. Ask before `supabase db push` or any write.

Config lives in `.env.local`, which both Vite and `server/aura/config.py` read. The `/about` landing page and the Forgot password link are hidden unless `VITE_LANDING=1` and `VITE_PASSWORD_RESET=1` are set (both are read at build time, so rebuild after changing them). `VITE_*` values reach the browser. `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `GEMINI_TIDY_API_KEY` and `AURA_JOB_SECRET` are server-only and must never get a `VITE_` prefix.

## Architecture

There are three layers, and each rule lives in the lowest layer that can enforce it:

1. **Postgres** (`supabase/migrations/`) holds every game rule as `security definer` SQL functions: Elo voting, entries, settlement, taste match and streaks. Settlement and opening voting run every minute via pg_cron, not from clients. When changing a rule, change the migration.
2. **The Python server** (`server/aura/`) is the only data path for the browser.
   - It forwards the player's JWT to Supabase REST, so RLS and `auth.uid()` still apply. `deps.current_player` validates the token through `/auth/v1/user` on every request.
   - Server-only functions (`aura_submit_verified_entry`, `aura_create_themed_challenge`) are called with the service-role key. The user id must come from the validated token, never from the request body.
3. **The browser** (`src/`) renders, handles gestures and does auth/realtime only.

The data flow:
- The views (`src/views/*.js`) build HTML strings. Escape user text with `e()`.
- Interactions are `data-view`, `data-modal`, `data-filter` and `data-action` attributes, handled in `bind` and `actionClick`.
- Writes go through `api()` in `src/lib/api.js`.

**Images.**
- Uploads are decoded and re-encoded by `images.prepare_upload`, which validates them, strips EXIF and resizes them.
- They are stored in the private `aura-media` bucket at `<uid>/<wardrobe|avatar|worn>/<uuid>.<ext>`.
- Rows store paths, and the server signs them. `/catalog/...` paths are public catalog images served by FastAPI.
- `stabilizeImages` in `app.js` reuses the previous signed URL for an unchanged path. Keep it, or images flicker on every refresh.

**AI is optional everywhere.**
- Clean Fit studio garment regeneration (`ai/tidy_image.py`, `POST /api/items/tidy-image` & `/api/items/{id}/tidy`) uses the **paid Google Gemini Image API** (`GEMINI_TIDY_API_KEY`, defaulting to `gemini-2.5-flash-image` with fallback to `gemini-3.1-flash-image-preview`) plus border flood-fill alpha extraction, cost-gated by Clean Fit Coins (1 free daily + Polar.sh packs) with automatic coin refunds on error; the original real photo is preserved in `photo_url` for Fit Authenticator checks.
- `tidy.py` and `verify.py` degrade to "skipped" when Gemini is off or over quota, and to "flagged" when the optional FashionCLIP catalog or encoder is missing.
- An AI outage must never block an upload. Only a clear Gemini `fail` rejects an entry.
- torch/open_clip are build-time only (the `[ml]` extra). At runtime the encoder is ONNX (`ai/fashionclip.py`).

**Game constants** are mirrored in `aura/rules.py` (a Python reference model of the SQL), which the simulator and the audit tool use. Keep it in sync with the SQL.

**Language balance.** The project requires at least 48% Python on GitHub's language bar. Put new logic in Python where it fits. Never commit `graphify-out/graph.html`, which is gitignored, because it would swamp the bar.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:
- When graphify-out/graph.json exists, run `graphify query "<question>"` before your first grep, search or source-file read for a codebase question, and put this rule in every subagent prompt that explores code. Read raw files only for lines the graph or an earlier read already located. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- A committed graphify-out/graph.json is rewritten whole on every build, so a large diff to it in a pull request is expected. Do not flag it as churn or suggest skipping the graph rebuild or its hooks.
