# AURA `/about` landing page: design

Date: 2026-11-22. Status: approved direction; decisions below.

## Goal
A public page for people who open a link a friend shared. In about five seconds they should get the game and tap **Start playing**. It's inspired by karocrafts.com's structure (bracket labels, a phrase ticker, a square mosaic, a one-line manifesto), but it uses AURA's own look: burgundy, Playfair Display, sparkle, grain and torn paper.

**Metric:** the share of `/about` visitors who tap Start playing, then complete sign-up.

## Page, top to bottom (mobile first)
1. **Header:** the `[ AURA FIT & CLASH ]` wordmark, a Sign in link and a Start playing pill.
2. **Hero, a playable duel** on a deep burgundy field:
   - "Which look wins?" above two sample looks (from `public/tutorial`), each tagged **Sample**, with the hint "Tap your pick."
   - Tapping a look crowns it, and the next pair is dealt. There are three rounds, then "That's the game." and Start playing.
   - It runs only in the browser: no account, no API calls, nothing stored.
3. **Ticker:** `style it ☆ clash it ☆ crown it`, looping, with a visible pause button.
4. **Loop line and trust line:**
   - "Snap your clothes. Build a look. Win the vote." (this mirrors the sign-up screen)
   - "Your clothes only. You choose what's posted."
5. **Square mosaic:** the hero and inset photos, the six sample looks and the four torn-paper cutouts, in a tight grid revealed once on scroll.
6. **Manifesto:** one Playfair line, "Your closet. Your call. Their vote.", set in capitals with CSS.
7. **Final CTA, then the footer:** Start playing, Sign in, and the Pexels credits.
8. **Sticky Start playing bar:** it slides up once the hero leaves the screen, and hides while the final CTA is visible.

## Rules from the design pass
These are merged; the full notes are in the session scratchpad.
- **Copy:**
  - Use the app's terms only: look, challenge, vote, clash, AURA.
  - No invented numbers, testimonials or "+1 AURA" (in the real game, votes are free).
  - Button labels are sentence case and two words.
  - Alt text follows "Sample look: top, bottom, shoes".
- **Visual:**
  - Burgundy fields cover 30–60% of the page; cream is minor.
  - Ornament is torn paper and grain only, plus stars in the ticker.
  - Bracket labels must carry information.
  - At most three type sizes per screen.
- **Tokens:**
  - Import `src/tokens.css`.
  - Add `--space-1…9` and the semantic tokens `--field`, `--on-field` and `--accent-on-field`.
  - No raw hex in the landing CSS.
- **Accessibility (WCAG 2.2 AA):**
  - The pick cards are native `<button aria-pressed>`, and results go to a polite live region.
  - The ticker has a pause button and stops on hover and focus.
  - Skip link, landmarks, one h1.
  - `scroll-padding-bottom` keeps the sticky bar from covering focus.
  - Reflow works at 320px.
  - Gold `#b48a4e` on deep burgundy is 4.32:1, so it's for large text only. Small text uses gold-light (9.30:1).
- **Motion:**
  - Signature ease is `--ease-expo`; durations are 160, 280 and 520 ms.
  - The crown uses a back ease (overshoot); nothing else overshoots.
  - Only transform, opacity and clip-path animate.
  - Reduced motion: every state appears instantly, and nothing is hidden by default.
  - **No GSAP:** CSS plus one small JS module. This changes the plan, which loaded GSAP lazily.
- **Performance:**
  - The first duel pair is preloaded with `fetchpriority`, and images have fixed aspect ratios (CLS < 0.1).
  - Playfair uses `font-display: swap`.
  - No smooth-scroll library.
  - Use `100dvh` and safe-area insets.

## Wiring
- FastAPI serves `/about` from `aura.landing` (see Decisions), with pytest coverage.
- Start playing goes to `/home`, which opens on Create account. Sign in goes to `/home?auth=login`, which `boot()` reads and then tidies from the URL.
- The sign-in screen also gets a quiet "What's AURA?" link to `/about`.
- `og:` and `twitter:` tags point to a 1200×630 `public/media/og-landing.jpg`, captured from the hero with Playwright. They go on the `/about` page only, because shared links now point there. `aura.landing` builds absolute URLs from the request, honoring `x-forwarded-proto`, so no domain setting is needed.
- `build.rollupOptions.input` lists `index.html` and `src/landing/landing.js`, and `build.manifest` is on, so the app entry stays in `dist/`.

## Decisions (user, 2026-11-22)
### Shared links go to the landing page
- `shareChallenge` now shares `/about?c=<challenge id>`.
- On `/about?c=<id>`, the server looks up that challenge's title with the service key (only `title`, and only for an existing challenge). It puts the title in the `og:title` tag and in one hero line above the duel. If the lookup fails, the page shows the generic copy.
- Start playing always links to `/home`. When the page carries a challenge, the landing script saves its id in `localStorage` (`aura:shared-challenge`) on load. The id survives email verification on the same device.
- Once a player is signed in and no sheet or tutorial is open, the app opens that challenge's sheet once and then clears the key. A new player's first-run tutorial comes first, and the shared challenge opens right after it ends. If the challenge is no longer in the store, the key is cleared quietly.
- Old `/explore?sheet=challenge…` links keep working as they do today.

### `/about` is rendered in Python to keep GitHub's language bar at 50% Python or more
- Today Python is 441 KB and everything else is 436 KB (50.3%).
- `server/aura/landing.py` owns the page: the copy, the duel pairs, the alt text, the mosaic list and the og tags. It renders the HTML as escaped strings and is covered by `server/tests/test_landing.py`.
- Only `src/landing/landing.css` and `src/landing/landing.js` live outside Python. They're a Vite entry built with a manifest, and `landing.py` reads `dist/.vite/manifest.json` to find the hashed files.
- In dev, Vite proxies `/about` to FastAPI with an `x-aura-dev` header. The page then loads `/@vite/client` and `/src/landing/landing.js` straight from Vite.
- Budget: landing CSS + JS under 12 KB unminified. Check the bytes before the PR.

## Out of scope
Changing the sign-in screen beyond the link, analytics plumbing, new photos, and a production domain for absolute og URLs. Relative URLs are used until the domain is known.
