# AURA `/about` landing page: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a public `/about` page with a playable sample duel. Shared challenge links point to it, and a visitor who signs up from it lands on the shared challenge.

**Architecture:**
- **Python** (`server/aura/landing.py`) renders the page HTML and looks up the shared challenge's title. FastAPI serves it at `/about`.
- **CSS and JS:** one small stylesheet and one small script (`src/landing/`), built by Vite as a second entry and found through the Vite manifest.
- **The app (`src/app.js`):** it reads the shared-challenge id from `localStorage` and opens that challenge after sign-in.

**Tech Stack:** FastAPI, pytest with respx, Vite 5 (multi-entry with a manifest), vanilla JS and CSS.

**Spec:** `docs/superpowers/specs/2026-11-22-landing-page-design.md`

## Global Constraints
- GitHub's language bar must stay at least 50% Python. Today it's 441 KB of Python against 436 KB of everything else.
  - `src/landing/landing.css` + `src/landing/landing.js` must stay ≤ 12 KB unminified.
  - Page markup and copy live in Python.
- **Copy:** use only the app's terms (look, challenge, vote, clash, AURA).
  - No invented numbers or testimonials, and no "+1 AURA".
  - Buttons say "Start playing" and "Sign in".
- **Accessibility (WCAG 2.2 AA):**
  - The pick cards are native `<button aria-pressed>`, and results go to `aria-live="polite"`.
  - The ticker has a visible pause button.
  - Skip link, landmarks, exactly one `<h1>`.
  - `prefers-reduced-motion` shows every state instantly.
  - No horizontal scroll at 320px.
- **Gold:** `--gold` `#b48a4e` on `--crimson-deep` only at ≥ 24px; smaller text uses `--gold-light`.
- **CSS:** no raw hex in `landing.css`; use `src/tokens.css` tokens and the new `--space-*` tokens. Animate only transform, opacity and clip-path. No GSAP and no smooth-scroll library.
- **Escaping:** every string from the database or a request (the challenge title, the host) is escaped with `html.escape` before it goes into the HTML.
- **Secrets:** the service-role key stays on the server; the challenge lookup selects only `id,title`.

## Review Focus
1. **A malformed or unknown `?c=`** (`/about?c=abc`, a random UUID, a closed challenge) renders the generic page with a 200, never a 422 or 500. *(Task 2 tests)*
2. **Supabase down or the service key missing:** `/about?c=<uuid>` still renders the generic page. *(Task 2 test)*
3. **Site not built** (there's no `dist/.vite/manifest.json`): `/about` still returns readable HTML with no script or CSS tags. *(Task 1 test)*
4. **A stale or unknown shared-challenge id in `localStorage`** is cleared quietly and never opens an empty sheet. *(Task 4 browser check)*
5. **A challenge title with HTML** (`<img onerror>`) comes out escaped in the og tags and the hero line. *(Task 1 test)*

---

### Task 1: The landing page renderer (`aura.landing`)

**Files:**
- Create: `server/aura/landing.py`
- Test: `server/tests/test_landing.py`

**Interfaces:**
- **Produces:**
  - `@dataclass(frozen=True) class Look: src: str; alt: str`
  - `LOOKS: tuple[Look, ...]`, six items, `/tutorial/look-1.webp` … `look-6.webp`.
    - Alt text, in order:
      1. "Sample look: white long-sleeve top, high-waisted jeans, black sandals"
      2. "Sample look: lace blouse, blush tiered skirt, pearl necklace"
      3. "Sample look: camel overcoat, flat cap, brown brogues"
      4. "Sample look: black-and-white plaid shirt, striped track pants"
      5. "Sample look: green utility vest, white tee, cream cargo pants"
      6. "Sample look: cream baseball shirt, cream cargo pants, tan boots"
  - `PAIRS = ((0, 1), (2, 3), (4, 5))`
  - `@dataclass(frozen=True) class Assets: scripts: tuple[str, ...] = (); styles: tuple[str, ...] = ()`
  - `load_assets(static_dir: Path, dev: bool) -> Assets`
    - If `dev`: `scripts=("/@vite/client", "/src/landing/landing.js")`.
    - Otherwise read `static_dir/".vite"/"manifest.json"`. For key `"src/landing/landing.js"`, use `"/" + file` as the script and `"/" + css` for each of its `css` entries.
    - A missing or unreadable manifest returns `Assets()`.
  - `render_page(*, origin: str, assets: Assets, challenge: dict | None) -> str`: returns a full HTML document.

**Page contract:** the CSS and JS in Task 3 depend on these hooks.
- `<html lang="en">` with `<body class="landing" data-challenge="{id}">`. Leave out `data-challenge` when there's no challenge.
- The `<head>` has:
  - `<title>AURA Fit & Clash: Which look wins?</title>` and a meta description.
  - `og:type=website`, `og:url={origin}/about`, `og:image={origin}/media/og-landing.jpg`, `og:image:width=1200`, `og:image:height=630`, `twitter:card=summary_large_image`.
  - `og:title`: "Which look wins? · AURA Fit & Clash", or `"{title} · AURA Fit & Clash"` when there's a challenge.
  - The favicon, the Playfair preload (`/fonts/playfair-display.woff2`), `theme-color` set to the crimson-deep value, then the asset `<link rel="stylesheet">` and `<script type="module">` tags.
  - Preloads for the first pair's images, with `fetchpriority="high"`.
- The `<body>`, in order:
  1. `a.skip[href="#main"]`
  2. `header.lp-header`: the `[ AURA FIT & CLASH ]` wordmark, `a[href="/home?auth=login"]` Sign in, and `a.lp-pill[href="/home"]` Start playing.
  3. `main#main`, which holds the sections in steps 4–9:
  4. `section.lp-hero`:
     - When there's a challenge, `p.lp-shared` "Shared with you: {title}".
     - `h1` "Which look wins?" and `p.lp-hint` "Tap your pick."
     - `div.lp-duel[data-pairs='[[0,1],[2,3],[4,5]]']` with two `button.pick[aria-pressed="false"][data-side="a|b"]`. Each button holds an `img` (first pair, width 600, height 800, alt text from `LOOKS`), `span.pick-tag` "Sample", and `span.pick-crown[aria-hidden="true"]`.
     - A `template#lp-looks` with all six `{src, alt}` as JSON in `data-looks`.
     - `p.lp-result[aria-live="polite"]`, empty.
     - `a.lp-cta[href="/home"][hidden]` Start playing, and `button.lp-again[hidden]` Again.
  5. `section.lp-ticker` with `button.ticker-toggle[aria-pressed="false"]` (label "Pause"). Its track holds "style it ☆ clash it ☆ crown it ☆" twice; the second copy is `aria-hidden`.
  6. `section.lp-loop` with `p` "Snap your clothes. Build a look. Win the vote." and `p.lp-trust` "Your clothes only. You choose what's posted."
  7. `section.lp-mosaic`, a `ul` of the twelve images below, each `alt=""` (they're decorative here; the duel carries the descriptions):
     - `/media/hero.webp` and `/media/hero-inset.webp`
     - the six looks
     - `/media/bolt.png`, `hat.png`, `grey.png` and `burg.png`
  8. `section.lp-manifesto`, a `p` with the text "Your closet. Your call. Their vote." (CSS sets it in capitals).
  9. `section.lp-final` with `a.lp-cta[href="/home"]` Start playing and `a[href="/home?auth=login"]` Sign in.
  10. `footer` with the photo credit: "Photos: Pexels" linking to `/media/CREDITS.md`.
  11. `div.lp-sticky[hidden]` with `a[href="/home"]` Start playing.

- [ ] **Step 1: Write the failing tests in `server/tests/test_landing.py`**
  - `test_page_has_one_h1_and_landmarks`: `html.count("<h1") == 1`; contains `<main id="main"`, `<header`, `<footer`, `lang="en"`.
  - `test_sample_looks_and_alt_text`: all six `/tutorial/look-N.webp` appear in `data-looks`; `html.count('alt="Sample look:') == 2` (the first pair); `"Sample"` is in a `pick-tag`.
  - `test_no_invented_reward`: `"+1 AURA" not in html`.
  - `test_og_urls_are_absolute`: `render_page(origin="https://aura.example", ...)` contains `content="https://aura.example/media/og-landing.jpg"` and `content="https://aura.example/about"`.
  - `test_challenge_title_is_escaped`: with `challenge={"id": "c1d2…uuid", "title": '<img src=x onerror=alert(1)>'}`, there's no `<img src=x` and there is `&lt;img src=x`. It appears in `og:title` and in `lp-shared`, and `data-challenge="<uuid>"` is present.
  - `test_generic_page_has_no_challenge_hooks`: `challenge=None` gives no `data-challenge` and no `lp-shared`.
  - `test_dev_assets`: `load_assets(tmp_path, dev=True).scripts == ("/@vite/client", "/src/landing/landing.js")`.
  - `test_manifest_assets(tmp_path)`: write a `.vite/manifest.json` with `{"src/landing/landing.js": {"file": "assets/landing-abc.js", "css": ["assets/landing-def.css"]}}`. Expect `scripts == ("/assets/landing-abc.js",)` and `styles == ("/assets/landing-def.css",)`. The rendered page contains both tags.
  - `test_missing_manifest_renders_plain_page(tmp_path)`: `load_assets(tmp_path, False) == Assets()`, and the page has no `<script` and no `rel="stylesheet"`.

- [ ] **Step 2: Run the tests and check they fail.** Run `cd server && .venv/bin/pytest tests/test_landing.py -q`. Expected: an ImportError for `aura.landing`.

- [ ] **Step 3: Implement `server/aura/landing.py`.**
  - Build the HTML with small helper functions per section and f-strings. Pass every dynamic value through `html.escape(..., quote=True)`.
  - Keep the copy as module constants, so tests and future edits have one place to look.

- [ ] **Step 4: Run the tests and check they pass.** Run `cd server && .venv/bin/pytest tests/test_landing.py -q`. Expected: all pass.

- [ ] **Step 5: Commit.** `git add server/aura/landing.py server/tests/test_landing.py && git commit -m "Landing page renderer in Python"`

### Task 2: The `/about` route and the shared-challenge lookup

**Files:**
- Modify: `server/aura/landing.py`, to add the lookup.
- Modify: `server/aura/main.py` `install_site` (L68–98). Register the route before the catch-all `site()`.
- Test: `server/tests/test_routes.py`, in the "the website" section.

**Interfaces:**
- **Consumes:** `render_page`, `load_assets` (Task 1), `Supabase.select(table, token, columns, filters)`, `Settings.has_service_role`, `NO_CACHE`.
- **Produces:**
  - `async def find_challenge(db: Supabase | None, settings: Settings, raw_id: str | None) -> dict | None`
    - It returns `None` when the id isn't a UUID, `db` is None, there's no service role, there are no rows, or any exception is raised.
    - Otherwise it runs `db.select("challenges", settings.service_role_key, "id,title", {"id": uuid_str})`, and returns `{"id", "title"}` for the first row.
  - `request_origin(request: Request) -> str`: `x-forwarded-proto` (first value) or `request.url.scheme`, then `://`, then the `host` header (or `request.url.netloc`).
  - The route: `GET /about` and `GET /about/` (`include_in_schema=False`) return an `HTMLResponse` with `NO_CACHE`. `dev = request.headers.get("x-aura-dev") == "1"`. Assets come from `load_assets(static_dir, dev)`.
  - `install_site` needs `settings` to reach the lookup. Pass `settings` into `install_site` from `create_app` (L155) and read `db` from `request.app.state.db`.

- [ ] **Step 1: Write the failing tests in `test_routes.py`**
  - `test_about_renders_generic_page(client)`: `GET /about` returns 200, `text/html`, `cache-control: no-cache`, and the body contains "Which look wins?". The same holds for `/about/`.
  - `test_about_with_shared_challenge(client, supabase)`:
    - Mock `GET {SUPABASE}/rest/v1/challenges` to return `[{"id": CID, "title": "Denim Day"}]`.
    - `GET /about?c={CID}` contains "Shared with you: Denim Day" and `data-challenge="{CID}"`.
    - The request sent `apikey: service`, and its `id` param is `eq.{CID}`.
  - `test_about_ignores_bad_or_unknown_challenge(client, supabase)`:
    - `?c=abc` returns 200 with no `data-challenge`, and no Supabase call is made (the route is unmocked, so a call would fail the router).
    - A mocked empty list for a random UUID returns 200, generic.
  - `test_about_survives_supabase_error(client, supabase)`: a mocked 500 returns 200, generic.
  - `test_about_og_uses_forwarded_proto(client)`: with headers `x-forwarded-proto: https` and `host: aura.example`, the body has `https://aura.example/media/og-landing.jpg`.
  - `test_about_dev_header_loads_vite(client)`: with `x-aura-dev: 1`, the body has `/@vite/client`.
  - `test_app_routes_still_get_index(built, client)`: `/explore` still returns the `index.html` text "AURA".

- [ ] **Step 2: Run the tests and check they fail.** Run `cd server && .venv/bin/pytest tests/test_routes.py -q -k about`. Expected: FAIL, because `/about` currently falls through to the "not built" 404.

- [ ] **Step 3: Implement `find_challenge`, `request_origin` and the route.** Use `try/except Exception` around the select, so the page never fails on a lookup.

- [ ] **Step 4: Run the whole suite.** Run `npm test`. Expected: all pass.

- [ ] **Step 5: Commit.** `git commit -am "Serve /about from Python with shared-challenge title"`

### Task 3: Landing styles, script and Vite wiring (Opus)

**Files:**
- Create: `src/landing/landing.js`, `src/landing/landing.css`
- Modify: `vite.config.js`, `src/tokens.css` (spacing and semantic tokens)

**Interfaces:**
- **Consumes:** the page contract in Task 1.
- **Produces:**
  - `localStorage["aura:shared-challenge"] = body.dataset.challenge`, set on load when present, inside try/catch.
  - Tokens in `src/tokens.css`:
    - `--space-1`…`--space-9` = 4, 8, 12, 16, 24, 32, 48, 72, 112px.
    - `--field: var(--crimson-deep)`, `--on-field: var(--bone)`, `--accent-on-field: var(--gold-light)`.

- [ ] **Step 1: Vite config**
  - `build.manifest: true`, and `build.rollupOptions.input = { main: 'index.html', landing: 'src/landing/landing.js' }`.
  - Under `server.proxy`, add `'^/about/?$': { target: api, changeOrigin: true, headers: { 'x-aura-dev': '1' } }`. Add the same entry under `preview.proxy`, without the header.
- [ ] **Step 2: `landing.js`**
  - It imports `./landing.css`.
  - **Duel state machine:** `idle → picked` (input locked; crown beat 520 ms) `→ dealing` (280 ms) `→ idle`, three times. Then `done`: the result reads "That's the game.", and CTA and Again are shown. Again resets to the first pair. Focus moves to the CTA when the duel reaches `done`.
  - **Ticker:** the toggle flips `aria-pressed`, toggles "Pause"/"Play", and sets the class `.paused`. An IntersectionObserver pauses the ticker while it's off screen.
  - **Mosaic:** an IntersectionObserver adds `.in` once.
  - **Sticky bar:** shown once the hero leaves the screen, hidden while `.lp-final` is visible.
  - **Reduced motion:** all of the above becomes instant.
  - **No JS or no IntersectionObserver:** nothing is hidden.
- [ ] **Step 3: `landing.css`**
  - Mobile first; burgundy fields (hero, manifesto, final) with bone text; grain and torn-paper ornament only.
  - `clamp()` display type in Playfair; DM Sans labels at 12px in capitals with 0.14em tracking.
  - Focus-visible ring: 2px `--crimson-bright` (`--bone` on fields).
  - `scroll-padding-bottom` set to the sticky bar's height; `100dvh` hero; safe-area insets.
  - A `prefers-reduced-motion` block.
- [ ] **Step 4: Check the size and the build.**
  - Run `wc -c src/landing/*`. Expected: ≤ 12288 bytes in total.
  - Run `npm run build`. Expected: `dist/.vite/manifest.json` has the key `src/landing/landing.js`, and `dist/index.html` still exists.
- [ ] **Step 5: Browser check.** With `npm run dev:api` + `npm run dev`, open `http://localhost:5173/about` at 375px and 1280px.
  - Three picks reach "That's the game.".
  - Keyboard: Tab, then Enter and Space, play the duel.
  - With reduced motion emulated, nothing moves.
  - `document.documentElement.scrollWidth <= innerWidth` at 320px.
- [ ] **Step 6: Commit.** `git add src/landing vite.config.js src/tokens.css && git commit -m "Landing page styles, duel script and Vite entry"`

### Task 4: App wiring (share links, `?auth=login`, opening the shared challenge, "What's AURA?")

**Files:**
- Modify: `src/app.js`. The places to edit:
  - `shareChallenge` (L1268)
  - `boot()` (L185)
  - `renderAuth()` (L548)
  - `afterRender()` (L436)

**Interfaces:**
- **Consumes:**
  - `localStorage["aura:shared-challenge"]`, from Task 3.
  - Existing app functions: `openSheet(name, opener)`, `S.sheetId`, `S.store.challenges`, `S.tutorial.mode`, `S.modal`.

- [ ] **Step 1: Share links.** In `shareChallenge`, set `url = new URL('/about?c=' + encodeURIComponent(id), location.origin).href`.
- [ ] **Step 2: `?auth=login`.**
  - In `boot()`, before `history.replaceState`, read `new URLSearchParams(location.search).get('auth') === 'login'`. If true, set `S.authMode = 'login'`.
  - The existing `replaceState(urlFor(...))` already drops the param.
- [ ] **Step 3: Open the shared challenge once.**
  - Add `openSharedChallenge()`, called at the end of `afterRender()`. It reads the key, and only acts when all of these hold:
    - `S.user` and `S.store` exist;
    - `!S.modal`;
    - `S.tutorial.mode !== 'on'`.
  - If the id is in `S.store.challenges`: set `S.sheetId = id` and open the sheet the same way the app opens a challenge card's sheet (`openSheet('challenge', null)`, with the id). Use the same call path as `data-modal="challenge"` clicks in `bind`.
  - Remove the key in every case, even when the id isn't found, so a stale id is cleared quietly.
- [ ] **Step 4: Link on the sign-in screen.** In `renderAuth()`, after the auth form's closing `</form>`, add `<a class="link-button auth-about" href="/about">What's AURA?</a>`, with a small rule in the auth CSS that matches `.auth-forgot`.
- [ ] **Step 5: Browser check in demo mode** (`VITE_DEMO=1`, with `?seed=default` and the tutorial bypass used before):
  - With `localStorage['aura:shared-challenge']` set to an existing demo challenge id, reload `/home`. The challenge sheet opens once and the key is gone.
  - With an unknown id, nothing opens and the key is gone.
  - The share button copies `/about?c=…`.
  - Signed-out (with demo off and no Supabase config, `renderAuth` shows): the "What's AURA?" link is visible. `/home?auth=login` opens the Sign in tab.
- [ ] **Step 6: Commit.** `git commit -am "Share links open the landing page; shared challenge opens after sign-in"`

### Task 5: Share image, finish gate and ship (Opus)

**Files:**
- Create: `public/media/og-landing.jpg` (1200×630)
- Modify: `public/media/CREDITS.md`, to note that the og image uses the sample photos.

- [ ] **Step 1: Share image.** Use Playwright at 1200×630 on `/about`, with the hero framed and a pick crowned. Save a JPEG of 200 KB or less to `public/media/og-landing.jpg`.
- [ ] **Step 2: Finish gate.**
  - Run `impeccable` (surface brief + `detect`) and `audit-ai-design-slop` on `/about`, and fix any material findings.
  - Lighthouse on the built page (`npm run build && npm start`, then `/about`). Expected: performance ≥ 90 and accessibility ≥ 90.
- [ ] **Step 3: Language-bar check.** `git diff --stat main -- '*.py'` against the CSS, JS and HTML bytes added. Expected: Python added ≥ non-Python added.
- [ ] **Step 4: Ship.** `npm test && npm run build`, then `graphify update .`, then commit, push the `landing-page` branch, open the PR, `gh run watch --exit-status`, and merge.
