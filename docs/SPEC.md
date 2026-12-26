# AURA: Outfit Duel — Project Specification (v2)

This revision tightens the original master spec. Where the original left
something open (reward size, catalog source, when a challenge opens for
voting), this version makes a decision and says where it is enforced. The
"Enforced by" lines name the code that implements each rule.

## 0. Architecture at a glance

| Layer | Technology | Owns |
|---|---|---|
| Browser | Vanilla JS + Vite | Screens, swipe gestures, animations, sign-in |
| API server | **Python (FastAPI)** | Data API, image checks, AI calls, matchmaking, themed challenges |
| Database | Supabase Postgres + Storage | Every game rule, in transactional SQL functions; row level security |
| Scheduler | pg_cron (in Postgres) | Opening voting and settling challenges every minute |
| AI | Google Gemini (paid Image API `gemini-2.5-flash-image` + Vision), optional Marqo-FashionCLIP | Clean Fit studio garment regeneration, Tidy Check, fit verification, theme ideas |

A rule is written once, in the lowest layer that can enforce it. The browser
never decides anything a player could tamper with.

## 1. Smart digital wardrobe ("Tidy Check")

- **Categories:** `top`, `bottom`, `dress`, `shoes`, `outerwear`, `accessory`.
  *Enforced by* `aura_add_item` (SQL) and `POST /api/items`.
- **Upload limits:** JPEG, PNG or WebP, under 8 MB. The file is checked by
  decoding it, not by its declared type. EXIF data (including GPS) is stripped
  and the photo is rotated upright. *Enforced by* `aura/images.py`.
- **Clean Fit studio garment regeneration (Paid Gemini API):**
  - Players can regenerate any messy or wrinkled garment photo into a clean 3:4
    front-view studio product cutout via the **paid Google Gemini Image API**
    (`gemini-2.5-flash-image`, automatic fallback to `gemini-3.1-flash-image-preview`,
    low temperature `0.15` for strict 1:1 garment preservation) followed by border
    flood-fill alpha transparency extraction (`server/aura/ai/tidy_image.py`).
  - Cost-gated by **Clean Fit Coins** (`server/aura/coins.py`): 1 free coin per
    UTC day plus purchasable coin packs via Polar.sh; any API failure refunds the
    coin automatically.
  - The player's original photo is preserved in `photo_url` so the Fit
    Authenticator always verifies mirror selfies against the real garment.
- **Tidy Check flow:**
  1. Gemini decides: is it clothing? Is it messy? Which category?
  2. Not clothing → rejected, nothing saved.
  3. Clean → the player's photo is kept.
  4. Messy → the player's photo is kept and flagged (or offered an optional
     FashionCLIP catalog suggestion at cosine ≥ 0.80), and can be regenerated into
     a studio cutout with 1 Clean Fit Coin via the paid Gemini Image API.
- **Fallbacks:** without Gemini the check is skipped and uploads keep the local
  cutout; without the optional catalog a messy photo is flagged. An upload is
  never lost because an AI service is unavailable.

## 2. Outfits and fit verification

- Outfits may **only** use pieces the player owns. *Enforced by*
  `aura_save_outfit` (SQL).
- **Entering a challenge:** pick a saved outfit or individual pieces, and
  upload a photo of yourself wearing them.
- **Verification:** Gemini compares the worn photo with each selected piece's
  photo (up to 6 pieces).

  | Verdict | Meaning | Result |
  |---|---|---|
  | pass | Every visible main garment is a selected piece | Entered |
  | fail | A clearly visible main garment is not selected, or nothing selected is worn | Rejected, with the reason |
  | unsure | Too dark, blurry or cropped to tell | Entered, flagged |
  | skipped | Gemini off or over quota | Entered, flagged |

  Underwear, socks, small jewellery and items held in hand are ignored.
- **Trust:** only the server can save an entry (`aura_submit_verified_entry`,
  callable by the service role only). The player's id comes from the validated
  sign-in token, never from the request.
- **Privacy:** worn photos stay in the player's private folder. Voters see the
  look's wardrobe pieces, not the player's body.

## 3. Challenges

| | 1v1 duel | Weekly themed challenge |
|---|---|---|
| Created by | A player | The server's job, `aura/jobs.py` |
| Size | Exactly 2 | Up to 24 |
| Opens for voting | When the 2nd look joins | At `entries_close_at`, if ≥ 2 looks |
| Voting ends | 7 days after creation | Monday 00:00 UTC |
| Theme | Chosen from a list | Gemini ideas, with a built-in fallback list |

- **Lifecycle:** `open` → `voting` → `settled`.
- **Weekly slots:** each ISO week has `AURA_THEMES_PER_WEEK` slots (default 2).
  Entries close Thursday 00:00 UTC, and a late slot still gets ≥ 24 h of entries
  and ≥ 48 h of voting. The slot key (`2026-W46-1`) is unique, so the job is
  safe to run any number of times.
- **Settlement:** pg_cron runs every minute. The winner has the most votes,
  then the higher Elo, then the earliest entry. **A challenge with fewer than
  two entries settles with no winner.**

## 4. Voting, Elo and matchmaking

- No self-voting and no repeat vote on the same pair. *Enforced by*
  `aura_cast_vote` (SQL, unique `(voter, pair_key)`).
- **Elo:** base 1000, K = 32, delta = max(1, round(32 × (1 − expected))). It is
  zero-sum and atomic, with rows locked in a stable order.
- **Matchmaking order** (`aura/matchmaking.py`): only pairs from the same
  challenge in `voting`; fewest combined matches first, then the smallest Elo
  gap.
- **Taste Match:** hidden until the player has cast 20 votes. Only pairs with ≥ 3
  total votes count. The summary appears after every 20th vote.
- **Leaderboard:** per theme, ordered by Elo. A look's rating shows only after
  5 matches.

## 5. Critiques and vote history

- Tags `color`, `fit` and `theme`, plus optional text up to 300 characters.
  Allowed only on your own vote.
- History shows the last 7 days, via `history_visible_until`. Nothing is
  deleted.

## 6. Gamification

- **AURA meter:** +25 per challenge win, capped at 100 (a win at 100 stays at
  100).
- **Daily streak:** +1 for each consecutive UTC day with a new wardrobe piece
  or outfit, reset to 1 after a missed day. Every account starts at 0.

## 7. Screens (MVP)

1. Auth: register or sign in.
2. My Wardrobe: grid and upload, with the Tidy Check result shown as a toast.
3. Outfit Builder.
4. Challenge Lobby: browse, create a duel, enter with a worn photo.
5. Voting: a swipe-card duel feed (left or right swipe, buttons, arrow keys),
   with a Taste Match summary every 20 votes.
6. Leaderboard, per theme.
7. Vote History, a rolling 7 days.
8. Profile: AURA meter, streak, settled results.

## 8. Quality checks

- `npm test`: the Python unit and API tests (no network).
- `python -m aura.simulate`: simulates a season to check that Elo plus
  matchmaking rank looks sensibly.
- `python -m aura.evaluate tidy|fit`: precision and recall of the AI checks on
  labelled photos.
- `python -m aura.audit`: replays every vote against the live database and
  reports any Elo, settlement or vote-rule mismatch (read-only).
