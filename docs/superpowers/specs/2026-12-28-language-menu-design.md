# Language Menu & Full Traditional Mandarin Localization Design

**Date:** 2026-12-28
**Status:** Approved & ready for implementation

## 1. Intent & Why
Allow players of AURA Fit & Clash Web to switch the entire web interface between **English** and **Traditional Mandarin (`繁體中文`)** directly from their Profile (`Me`) page, while preserving the game’s English brand title (`AURA` / `AURA — Fit & Clash`), C.L.O.S.E.T.’s English voice acting, and full compatibility with both live accounts and offline `VITE_DEMO=1` preview mode.

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- Add a clear, accessible **Language menu** (`English` / `繁體中文`) on the Profile (`Me`) page plus a subtle `EN / 繁中` toggle in the corner of the Auth Gate and Sign-In screens so first-time or signed-out players can switch right away, switching immediately without reloading the page or losing state.
- Keep the **brand title in English** everywhere: HTML `<title>` (`AURA — Fit & Clash`), desktop sidebar wordmark (`AURA`), mobile topbar (`AURA Fit & Clash`), auth gate/sign-in/contract headers (`AURA` / `FIT & CLASH`), and `C.L.O.S.E.T.`’s name.
- Translate **100% of app content** into natural Taiwan-standard Traditional Mandarin (`繁體中文`, e.g., 衣櫥、穿搭、對決、比例、剪裁):
  - All views, navigation, headers, buttons, forms, modals, toasts, date/relative-time formatting, and empty states (`Learn`, `Clash`, `Wardrobe`, `Verify Outfit`, `Leaderboard`, `Vote History`, `Profile`, `Style Diary`, `Coin Shop`, `Auth Gate / Lore subtitles / Sign-In / Oath Contract`, `Calibration`, `How to Play`, `Portrait Lock`).
  - All interactive tutorials, 4-act contextual micro-guides, and C.L.O.S.E.T.’s written dialogue bubbles/lines (`stylist.py`, `closetLines.json`, `closetMenu.js`, `wardrobeWeather.js`, `tutorial.js`, `coachGuide.js`).
  - All 3 chapters of Style Academy lessons, concept plates, quizzes, exams, and the placement check (`lessons/manifest.json` + `lessons/placement.json`, ~501 text fields), preserving exam answer-key secrecy (`why` translations stay server-side until after grading).
  - Curated Practice Clash event categories, themes, `<Event> #<n>` look titles (`server/aura/practice.py` / `practice/manifest.json`), and built-in weekly fallback themes (`server/aura/jobs.py` `FALLBACK_THEMES`).
  - Five baked-text `.webp` interactive surfaces (`verify-mirror.webp`, `btn-lock-in.webp`, `btn-shuffle.webp`, `login-button.webp`, `contract-paper.webp`) rendered with matching burgundy/gold/parchment HTML labels & buttons in `zh-Hant` so no interactive English buttons remain on screen.
  - Server-originated labels, rank titles, earn-AURA rows, starter quests, countdowns, wardrobe critic/audit/history/mood verdicts, and error messages.
- Keep **C.L.O.S.E.T.’s recorded English voice clips** playing normally even when on-screen text is Traditional Mandarin.
- Persist the chosen language across refreshes and sessions (`localStorage` + Supabase `user_metadata.lang`) with zero Postgres migrations.
- Keep the repository’s GitHub Python share safely above 48% and keep all existing Python and JS behavior/tests intact.

### Non-Goals
- Translating or re-recording C.L.O.S.E.T.’s English voice MP3s, the lore video/audio (`/lore/prelude.mp3`, `/lore/epilogue.mp3`, `/lore/lore.mp4`), or changing the English `"Hey C.L.O.S.E.T."` speech-recognition wake word.
- Translating user-generated content (player display names, custom clash themes, wardrobe piece names/colors typed by players or returned by Gemini AI, custom critique notes), free-form Gemini AI verification/tidy reason sentences & AI-generated weekly clash titles stored in Postgres (wrapped in localized UI frames), or music track titles.
- Translating the optional marketing landing page (`server/aura/landing.py`, `/about`) unless requested later (out of scope for the in-app language menu; can be added separately).
- Adding other languages (e.g., Simplified Chinese, Japanese) in this change, though the i18n structure should make adding another locale straightforward.
- Adding a Postgres column or pushing a Supabase migration.

### Anti-Goals (what would make this a failure even if it technically works)
- **Broken C.L.O.S.E.T. voice audio in `zh-Hant`:** `closetVoice.js` hashes visible English text to find `/voice/<hash>.mp3`; rendering Chinese text without preserving the canonical English voice key would silently mute him.
- **Broken lesson/exam grading in `zh-Hant`:** `server/aura/lessons.py` grades answers by exact canonical English string (`stage.answer`, `item.issue`, `item.fix`). Sending localized Chinese strings as answer IDs would mark correct answers wrong.
- **Broken internal filters/navigation:** `S.filter`, `S.rackCat`, `S.view`, `data-filter`, and `data-view` compare against canonical English keys (`'All pieces'`, `'My looks'`, `'Learn'`, `'Battle'`, etc.). Localizing those keys instead of display text would break tabs and filtering.
- **Translated brand title or wrong Chinese glyph variant:** Translating `AURA — Fit & Clash`, or failing to set `<html lang="zh-Hant">` (causing browsers to render Simplified Chinese glyph forms), or leaking machine-translated/Mainland phrasing instead of natural Taiwan Traditional Mandarin fashion vocabulary.
- **Horizontal overflow or clipped labels** on desktop (`1400×791`) or upright phone (`390×844`) caused by longer CJK strings or wide letter-spacing on small-caps UI elements.

## 3. Constraints
1. **No database migration:** Persist language in `localStorage` (`aura-lang`) and Supabase `user_metadata.lang` (same pattern as `oath_signed_at` in `src/app.js`).
2. **Python share >= 48%:** Store translation catalogs in `.json` (ignored by GitHub Linguist) and place catalog validation/coverage tooling in Python (`server/aura/i18n.py` + `server/tests/test_i18n.py`).
3. **Demo & live parity:** Switching languages and rendering all translated content (including lessons & exams) must work identically under `VITE_DEMO=1` and live FastAPI + Supabase.
4. **C.L.O.S.E.T. character tone:** In Traditional Mandarin, C.L.O.S.E.T. must remain camp, catty, and theatrical, judging the outfit—never the person—matching his English persona (not cute, polite-assistant, or stiffly literal).
5. **Other sessions’ uncommitted files:** Only touch files required for this feature and never run `git add .` / commit without owner permission.

## 4. Approaches Considered

### Option A — Client-side i18n + split JSON catalogs + Python coverage verifier *(Chosen)*
- A lightweight, zero-dependency browser i18n module (`src/lib/i18n.js`) loads two JSON catalogs:
  - `src/i18n/ui.zh-Hant.json` for all UI views, modals, tutorials, C.L.O.S.E.T. text, and server-emitted labels/errors/templates.
  - `lessons/zh-Hant.json` (~18 KB text overlay keyed by stable lesson/stage/exam/placement IDs), lazy-loaded only when `zh-Hant` is selected so English initial load has zero extra weight.
- Canonical English stays intact in `S.store`, `S.filter`, `data-id`, `data-view`, `data-filter`, and `data-voice-line`; translation happens purely at render/display time.
- A Python module (`server/aura/i18n.py`) and pytest suite (`server/tests/test_i18n.py`) validate 100% coverage and `{placeholder}` parity against `lessons/manifest.json`, `lessons/placement.json`, `server/aura/stylist.py`, `src/lib/closetLines.json`, `server/aura/rules.py`, `server/aura/state.py`, and `server/aura/guide.py`.
- **Trade-offs:** Instant zero-network language switch, identical behavior in demo and live modes, zero DB migration, single source of truth for translations, and strong Python share. Trade-off is keeping JSON catalogs synced when future English copy changes, which the pytest coverage suite enforces automatically.

### Option B — Server-driven localization + Postgres `profiles.lang`
- Store `lang` in Postgres and return localized payloads from FastAPI (`/api/state`, `/api/lessons`, `/api/closet/*`), while still needing a client dictionary for static views and auth.
- **Rejected because:** Requires a production DB migration, forces full API re-fetches on every toggle, splits translations across server and client, and breaks or duplicates work for `VITE_DEMO=1`.

## 5. Decided Design

### 5.1 Owner Decisions
- **Scope:** Full app translation (UI + tutorials + C.L.O.S.E.T. written lines + all 3 Style Academy chapters, exams, and placement).
- **Title rule:** `AURA` / `AURA — Fit & Clash` stays English everywhere.
- **Voice rule:** C.L.O.S.E.T.’s voice stays English.
- **Architecture:** Option A (client-side i18n + split JSON catalogs + Python coverage verifier).
- **Profile & Auth placement:** Compact language menu right on the Profile (`Me`) header board beside **Edit profile**, plus a subtle `EN / 繁中` toggle in the corner of the Auth Gate / Sign-In screens.
- **Baked-text art surfaces:** In `zh-Hant`, replace/mask the 5 interactive baked-text `.webp` graphics (`verify-mirror.webp`, `btn-lock-in.webp`, `btn-shuffle.webp`, `login-button.webp`, `contract-paper.webp`) with matching burgundy/gold/parchment HTML controls and labels so zero interactive English buttons remain on screen (keeping decorative brand/coin art like `login-title.webp` and `tidy-coin.webp` as-is).

### 5.1b Settled Reviewer Calls *(our call)*
- **Exam answer-key secrecy:** `lessons/zh-Hant.json` omits exam `issue`, `fix`, and `why` answer keys; the 15 translated exam `why` strings live server-side in `lessons/exam-keys.zh-Hant.json` and are returned by `grade_exam` (`whyZh`) / demo exam grader only after submission.
- **Curated Practice Clash & fallback themes:** Translate all 11 Practice Clash event categories, ~100 curated themes, `<Event> #<n>` look titles, and 12 built-in `FALLBACK_THEMES` in `src/i18n/ui.zh-Hant.json` (validated in `test_i18n.py`).
- **Free-form Gemini AI prose:** Exempt `verify.py`/`tidy.py` Gemini reason sentences and AI-generated weekly themes in Postgres (they render inside localized UI wrappers without changing Gemini prompts).

### 5.2 Language State & Persistence *(our call)*
- Supported locale codes: `'en'` (default) and `'zh-Hant'`.
- `S.lang` initialized at module load from `localStorage.getItem('aura-lang')` (falling back to `'en'` if unset or invalid).
- On boot (before first paint), `initLang()` sets `document.documentElement.lang = S.lang` and localizes the static shell strings in `index.html` (`.portrait-lock p` and initial loading text, keeping `<title>` and `.loading-mark` `AURA` in English).
- On Supabase session hydration (`loadUser` / `onAuthStateChange`): if `localStorage` has no saved `aura-lang` yet and `user.user_metadata?.lang` is `'en'` or `'zh-Hant'`, adopt it and call `setLang(metaLang, { sync: false })`.
- When the user picks a language in the Profile menu:
  1. Persist to `localStorage.setItem('aura-lang', lang)`.
  2. Update `S.lang` and `document.documentElement.lang = lang`.
  3. If `lang === 'zh-Hant'` and the lesson overlay isn’t cached yet, kick off loading `lessons/zh-Hant.json` (awaiting it immediately if currently inside Learn/Placement, or loading in the background and re-rendering on resolution).
  4. Fire-and-forget `supabase.auth.updateUser({ data: { lang } })` when signed in (skipped in `VITE_DEMO=1`).
  5. Re-render immediately (`render()`). No page reload.

### 5.3 Profile Language Menu UI *(our call)*
- In `src/views/profile.js`, wrap the header actions on `.name-board` in a `.name-board-actions` flex group:
  ```
  [ Avatar ]  Name · Rank · Look Rating     [ 🌐 English / 繁體中文 ▾ ] [ Edit profile ]
  ```
- Rendered as a native accessible `<label class="lang-picker">` containing a globe SVG icon and `<select class="lang-select" data-action="set-lang" aria-label="Language">` with options:
  - `value="en"` → `English`
  - `value="zh-Hant"` → `繁體中文`
  (Option labels always display their own autonyms so a user can always switch back regardless of active language.)
- Visual styling (`src/profile.css`): matches `.name-edit` (44px min-height, brass-gold `#d9ad52` border, transparent burgundy surface, bone text, high-contrast `<option>` background for desktop dropdown legibility, crisp gold focus ring).
- Responsive layout:
  - Desktop (`>= 600px`): sits neatly side-by-side with `Edit profile` on the right of `.name-board`.
  - Upright phone (`<= 599px`): `.name-board-actions` spans full width under the avatar/name row as a clean 2-column row (`[ 🌐 繁體中文 ▾ ] [ 編輯個人檔案 ]`) with >= 44px touch height and zero overflow.

### 5.4 Translation Architecture & Key Preservation *(our call)*
1. **`src/lib/i18n.js`:**
   - `getLang()` / `isZh()` / `setLang(lang, opts)` / `ensureLessonI18n()`.
   - `t(key, vars)`: looks up UI keys in `ui.zh-Hant.json` when `zh-Hant` is active, falls back to English default string cleanly, interpolates `{var}` placeholders.
   - `tText(enStr)`: translates known exact English strings (ranks, categories, C.L.O.S.E.T. lines, server errors, earn-table rows, starter quests, rule/tag names) from the catalog, falling back to `enStr` if unknown.
   - `tDynamic(enStr)`: translates parameterized server/demo strings via ordered template matchers (e.g., `"Ends in {n} days"`, `"Ends in {n} h"`, `"Ends in {n} min"`, `"Runs {n}h once full"`, `"Runs {n} days once full"`, `stylist.py` `{piece}` lines, `closet.py` mood/audit/comeback lines, `colors.py` harmony/swap lines, and `rules.py` numeric error messages).
   - `tLesson(lessonOrUnitOrStage, field, fallback)` / `tExam(examOrItem, field, fallback)`: resolves localized text from the lazily imported `lessons/zh-Hant.json` overlay keyed by stable IDs (`units[id]`, `lessons[id]`, `stages[id]`, `exams[id]`, `examItems[id]`, `placement`), with English fallback if still loading or missing.
   - Locale-aware formatting helpers:
     - `formatShortDay(iso)` → `Intl.DateTimeFormat(isZh() ? 'zh-Hant' : 'en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })` (e.g., `12月28日` vs `Dec 28`).
     - `formatRelativeTime(ms)` → `Intl.RelativeTimeFormat(isZh() ? 'zh-Hant' : 'en', { numeric: 'auto' })` with localized `"just now"` (`剛剛`).
     - `tCount(count, key)` → replaces English `plural(count, word)` with locale-appropriate counters (e.g. `3 件單品`, `2 套穿搭`, `5 票`, `1 勝`).
2. **Voice Audio Preservation (`src/lib/closetVoice.js`):**
   - Wherever a C.L.O.S.E.T. spoken bubble renders (`.closet-line`, `.sanctum-speech`), attach `data-voice-line="${e(enLine)}"` carrying the canonical English line while the visible element text renders `tDynamic(enLine)`.
   - `closetVoice.js`’s `listen()` reads `el.dataset.voiceLine || el.textContent` before looking up `EXTRA_CLIPS` / `RECORDED` / `file(line)`, and `speakLineAndWait(enLine)` always receives the canonical English line.
   - `closetMenu.js` and `wardrobeWeather.js` continue triggering their explicit English `.mp3` clip paths while displaying localized written lines.
   - `lorePlayer.js` plays the English audio/video while rendering localized `PRELUDE_CUES` and `EPILOGUE_CUES` text when `zh-Hant` is active.
3. **Grading, Filtering & Routing Preservation:**
   - All internal state/routing/filter/answer values stay canonical English:
     - `S.view` (`'Learn'`, `'Battle'`, `'Wardrobe'`, `'Profile'`, `'Leaderboard'`, `'Vote History'`)
     - `S.filter` / `S.rackCat` (`'All pieces'`, `'Top'`, ..., `'My looks'`, `'Vote history'`)
     - `data-id` on lesson choices, loupe hotspots, autopsy rack pieces, exam issues, and exam fixes (`stage.answer`, `item.issue`, `item.fix`) — displayed label uses `tLesson(...)` / `tExam(...)`, while `data-id` and submitted payloads keep the exact canonical English value expected by `server/aura/lessons.py`.
   - `erase-account` confirmation: keep `ERASE` accepted (or explain `"請輸入 ERASE 確認"` cleanly so backend `POST /api/account/erase` stays untouched without protocol change).

### 5.5 Typography & CJK Visual Polish *(our call)*
- Update `--font-display` and `--font-ui` in `src/tokens.css` to append clean Traditional Chinese system/web fallbacks after Playfair Display and DM Sans:
  - `--font-display`: `'Playfair Display', 'Noto Serif TC', 'Songti TC', 'PMingLiU', Georgia, serif`
  - `--font-ui`: `'DM Sans', 'PingFang TC', 'Noto Sans TC', 'Microsoft JhengHei', Arial, sans-serif`
- Add `:root[lang="zh-Hant"]` CSS refinements where tight uppercase Latin tracking (`--track-caps`, italic display styling that slants poorly on CJK, or narrow fixed widths on pills/tabs/buttons) needs breathing room so Chinese text stays crisp, legible, and free of overflow on both desktop (`1400×791`) and phone (`390×844`).
- Ensure the `index.html` and CSS rules never rely on English word-length assumptions (e.g., check sidebar nav labels, mobile bottom tabbar labels, Profile name-board buttons, Verify Outfit plaque/buttons, Clash cards, and Style Diary headers).

### 5.6 Translation Catalog Structure & Python Validation *(our call)*
- **`src/i18n/ui.zh-Hant.json`**: structured JSON with clear namespaces (`nav`, `profile`, `auth`, `lore`, `wardrobe`, `battle`, `verify`, `challenges`, `ranked`, `coins`, `school`, `calibration`, `modals`, `guide`, `tutorial`, `closetMenu`, `weather`, `errors`, `ranks`, `earn`, `starter`, `closetLines`, `dynamicTemplates`, `counts`, `weekdays`).
- **`lessons/zh-Hant.json`**: keyed by stable IDs mirroring `lessons/manifest.json` (with NO exam answer keys `issue`, `fix`, or `why` exposed to the browser before grading):
  - `units`: `{ [unitId]: { title } }`
  - `lessons`: `{ [lessonId]: { title } }`
  - `stages`: `{ [stageId]: { title?, prompt?, why?, caption?, panels?: string[], hotspots?: { [id]: string }, options?: { [enOption]: string }, rack?: { [id]: string } } }`
  - `exams`: `{ [examId]: { title, issues: { [enIssue]: string } } }`
  - `examItems`: `{ [itemId]: { prompt, fixes: { [enFix]: string } } }`
  - `placement`: `{ prompt }`
- **`lessons/exam-keys.zh-Hant.json`** *(server-only, never imported into client bundle except via demo grader)*: `{ [itemId]: whyZh }` attached to each graded exam result row by `server/aura/lessons.py` (`grade_exam`) and `src/lib/demoStore.js` post-submission.
- **`server/aura/i18n.py` + `server/tests/test_i18n.py`**:
  - Python validator verifying:
    1. All JSON catalogs parse cleanly and contain no empty/untranslated strings where Traditional Chinese is required.
    2. 100% of units, lessons, stages (titles, captions, panel labels, prompts, whys, hotspots, options, rack labels), exams (titles, issues, items, fixes), and placement prompt in `lessons/manifest.json` are covered in `lessons/zh-Hant.json`, and 100% of exam `why` strings are covered in `lessons/exam-keys.zh-Hant.json` (with zero exam answer keys leaked in `lessons/zh-Hant.json`).
    3. 100% of C.L.O.S.E.T. lines in `server/aura/stylist.py` and `src/lib/closetLines.json`, all ranks in `rules.LEVELS`, all rows in `state.earn_table()`, all steps in `guide.STARTER_STEPS`, all Practice Clash events & themes (`server/aura/practice.py` / `practice/manifest.json`), and all `FALLBACK_THEMES` (`server/aura/jobs.py`) are covered in `src/i18n/ui.zh-Hant.json`.
    4. All `{placeholder}` variables match exactly between English source strings and Traditional Mandarin translations.
    5. Brand title invariants hold (no catalog entry renames `AURA` or `AURA — Fit & Clash`).

## 6. Verification Plan
1. **Python test suite:** `server/.venv/bin/pytest server/tests/test_i18n.py -q --tb=short` during iteration, then full `npm test` (must pass all existing + new i18n coverage tests).
2. **Production build & language balance:** `npm run build` clean; verify Python share remains >= 48%; run `graphify update .`.
3. **Headless Playwright visual & functional QA (`VITE_DEMO=1` on port 5250):**
   - Check both desktop (`1400×791`) and phone (`390×844`) viewports with zero horizontal overflow (`scrollWidth <= innerWidth`) and valid element bounds.
   - Verify switching `English` ↔ `繁體中文` in Profile immediately updates Profile, Sidebar/Mobile Tabbar, Learn (chapter cards, lesson concept plate, quiz stage, exam), Clash, Wardrobe, Verify Outfit, Modals, and Auth/Contract screens, persists across page reload, keeps `AURA` / `AURA — Fit & Clash` in English, keeps `data-voice-line` English for C.L.O.S.E.T., and grades a lesson + exam accurately in `zh-Hant`.
   - Save compressed `.webp` screenshots of the finished UI (desktop & phone in `繁體中文`, including Profile with the language menu) and present them to the owner.
   - Explicitly note what was not tested (live Supabase `user_metadata.lang` sync on a real account, physical phone, live camera).

## 7. Left to the Builder
- Exact key naming inside `src/i18n/ui.zh-Hant.json` and helper ergonomics in `src/lib/i18n.js`.
- Exact wording of Traditional Mandarin translations (following Taiwan fashion terminology and C.L.O.S.E.T.’s camp theatrical tone; keeping concise show-don’t-tell UI copy).
- Organizing the implementation into clean incremental commits/tasks (core i18n + Profile menu → UI views & modals → auth/tutorials/C.L.O.S.E.T. + voice preservation → Style Academy lessons/exams overlay → Python coverage test + Playwright QA).
- Fine-tuning CSS spacing/line-height under `:root[lang="zh-Hant"]` based on the actual Playwright desktop/phone renders.
