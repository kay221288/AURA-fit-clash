# AURA Fit & Clash

A fashion community app for building a digital wardrobe, styling looks from owned pieces, joining 1v1 duels and weekly themed challenges, and voting on outfits.

The full rules are in [`docs/SPEC.md`](docs/SPEC.md).

## How it fits together

- **Browser** (`src/`, vanilla JS + Vite): the screens, swipe voting and animations. It signs in with Supabase and sends everything else to the Python server.
- **Python server** (`server/aura`, FastAPI): the data API, photo checks, Gemini calls (Tidy Check, fit verification, theme ideas), FashionCLIP catalog matching, matchmaking and the weekly themed-challenge job. In production it also serves the built website.
- **Supabase** (`supabase/migrations`): Postgres functions hold every game rule in transactions, row level security protects each player's data, and pg_cron settles challenges every minute.

## Run locally

1. Install Node.js 20+ and [uv](https://docs.astral.sh/uv/) (or Python 3.12+).
2. Copy `.env.example` to `.env.local`. Add the Supabase publishable key and, for challenge entries and themed challenges, the service-role key. Add a free Google Gemini key to switch on the AI checks.
3. Apply the migrations in [`supabase/migrations/`](supabase/migrations) in date order: `supabase db push`, or paste each into the Supabase SQL Editor.
4. Install everything:
   ```bash
   npm install
   cd server && uv venv && uv pip install -e ".[dev]" && cd ..
   ```
5. Run the API and the site in two terminals:
   ```bash
   npm run dev:api   # Python server on :8000
   npm run dev       # Vite on :5173, forwarding /api to :8000
   ```
6. Run the tests with `npm test`.

`VITE_DEMO=1 npm run dev` previews the interface without Supabase or the server.

Never put the service-role key or the Gemini key in a `VITE_` variable: Vite ships those to the browser. `.env.local` is ignored by Git.

## Deploy

`render.yaml` deploys one Docker service on Render. Railway and Fly can use the same `Dockerfile`. Set `VITE_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` and `GEMINI_API_KEY` in the host's dashboard, plus `GROQ_API_KEY` if you want a backup AI (optional; it is only used when Gemini is unavailable), plus `REMOVEBG_API_KEY` if you want cloud background removal (optional; the browser does it otherwise). Home-page weather uses Open-Meteo and OpenStreetMap, which need no key; Open-Meteo's free API is for non-commercial use. Deploy the server and apply the `20261114120000_python_backend` migration at the same time: after the migration, challenge entries only work through the server.

## Tidy Check catalog

Messy wardrobe photos are swapped for the closest clean image from a FashionCLIP catalog. See [`catalog/README.md`](catalog/README.md) to build it. Without a catalog, messy photos are flagged instead of swapped.

## Tools

```bash
cd server
.venv/bin/python -m aura.simulate          # simulate a season: does Elo + matchmaking rank looks sensibly?
.venv/bin/python -m aura.evaluate tidy --fixtures eval/tidy-sample   # accuracy of the AI checks
.venv/bin/python -m aura.audit             # read-only check of the live database's Elo and settlements
.venv/bin/python -m aura.jobs plan         # this week's themed-challenge slots
```

The QR code on the home screen uses the current deployed app URL. It shows a deployment reminder while running locally.
