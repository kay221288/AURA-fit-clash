# HANDOFF: 2026-12-18, Sanctum Gate + Lore Cinema + Sign-In + Oath Contract + Outfit Verification UI Redesign

*Overrides no older showcase-film boxes below (the 2026-12-14 showcase film handoff remains separate and untouched); supersedes prior auth/entry UI notes.*

## 1. Goal
Redesign the full onboarding and outfit verification flow using the owner's new Sanctum & gallery assets:
1. **Minimal Black Gate → Lore Cinema → Sanctum Sign-In → Initiate Oath Contract** (interactive 3D `<closet-3d>`, fine-nib fountain-pen signature pad, red wax seal stamp animation, C.L.O.S.E.T. celebration animation, no post-login calibration questionnaire).
2. **Full-room Outfit Verification page** (desktop `1400×791` & phone `390×844`) accessible via a **Verify Outfit** button on Clash, with clickable red leather theme plaque (empty when opened outside a clash, opens a Clash Picker dialog), swipeable wooden hanger rail, image-only wardrobe cards, desktop/phone search icon toggle, and floor-pinned standing brass arch mirror.

## 2. Where we are right now
- **All features implemented, built, and verified** (`npm test`: `813 passed, 1 xfailed`; `npm run build` clean; `graphify update .` current; headless Playwright checks passing on `1400×791` and `390×844` with zero horizontal overflow).
- **Demo server** (`VITE_DEMO=1 npx vite --port 5250 --strictPort --host 127.0.0.1`) is running in the background for live preview:
  - Gate + Lore: `http://127.0.0.1:5250/?auth=gate`
  - Sign-In / Sign-Up: `http://127.0.0.1:5250/?auth=signup`
  - Contract: `http://127.0.0.1:5250/?auth=contract`
  - Clash + Verify Outfit: `http://127.0.0.1:5250/battle?seed&aura=600` (or `&sheet=enter-challenge`)
- **Not yet tested against a live Supabase account, real phone, or physical camera** (verified in `VITE_DEMO=1` preview mode).
- **Nothing committed or pushed** (per owner rule: commit only when asked).

## 3. Files being worked on (including another session's uncommitted edits)
- **This session's new files:**
  - `scripts/prepare_auth_assets.py`
  - `public/auth/` (`login-bg.webp`, `login-panel.webp`, `login-frame.webp`, `login-title.webp`, `login-button.webp`, `contract-paper.webp`, `wax-seal.webp`)
  - `public/lore/` (`prelude.mp3`, `epilogue.mp3`, `lore.mp4`)
  - `public/room/hanger.webp`, `public/room/verify-mirror.webp`
  - `src/views/auth.js`, `src/auth.css`, `src/lib/signaturePad.js`, `src/lib/lorePlayer.js`
  - `src/views/verify.js`, `src/verify.css`
- **This session's modified files:**
  - `src/app.js`, `src/state.js`, `src/views/battle.js`, `src/lib/closet3d.js`, `server/aura/stylist.py`, `src/lib/closetLines.json`, `HANDOFF.md`
- **Other sessions' uncommitted edits (left untouched—do not include in our commits):**
  - `server/aura/closet.py`, `server/aura/matchmaking.py`, `server/tests/test_closet.py`, `server/tests/test_practice.py`, `src/clash.css`, `src/game.css`, `src/lib/closetVoiceCmd.js`, `src/lib/coachGuide.js`, `src/lib/demoStore.js`, `src/moments.css`, `src/phone.css`, `src/room.css`, `src/styles.css`, `src/views/modals.js`, `src/views/school.js`, `src/views/tutorial.js`, `src/views/wardrobe.js`
  - Untracked: `.rgignore`, `.vscode/`, `REPO_MAP.md`, `blender/`, `docs/archive/`, `graphify-out/`, `lessons/*PROMPTS.md`, `public/audio/music/*.m4a`

## 4. What changed
- **Gate & Lore Cinema (`src/lib/lorePlayer.js`, `src/views/auth.js`, `src/auth.css`):** Minimal pure-black gate asking *"Do you know The Order of the Golden Eye?"* (**Yes** → Sign-In; **No** → black-screen prelude audio + timed typewriter → 0.5s pause → auto-play `/lore/lore.mp4` → black-screen epilogue audio + timed typewriter → Sign-In; Skip button throughout).
- **Sanctum Sign-In & Oath Contract (`src/views/auth.js`, `src/auth.css`, `src/lib/signaturePad.js`, `src/lib/closet3d.js`, `server/aura/stylist.py`):**
  - Translucent dark-brown login box with hollow gold corner filigree (`login-frame.webp`), responsive 2-col desktop / 1-col phone fields (`NAME`, `GENDER`, `EMAIL`, `AGE`, `PASSWORD`), and unclipped interactive 3D `<closet-3d>` (`aspect-ratio: 1.15`) with camp speech bubbles (`AUTH_LINES` in `stylist.py`, marked `pendingVoice`).
  - Post-sign-in parchment contract with expanded fine-nib fountain-pen canvas (`0.75–1.85px` strokes that cross box borders freely), hidden-until-clicked red wax seal with physical slam + impact ring, and `<closet-3d>` `seal` celebration animation (`verified` eye + applause + spin) before entering AURA directly (post-login calibration quiz auto-open removed in `src/app.js`).
  - Oath completion persisted via Supabase `user_metadata.oath_signed_at` + `localStorage` fallback.
- **Outfit Verification Page (`src/views/verify.js`, `src/verify.css`, `src/views/battle.js`, `src/app.js`):**
  - Added **Verify Outfit** button on Clash (`data-action="open-verify"`).
  - Full-room non-scrolling (`100dvh`, `overflow: hidden`) verification layout layered in front of `.room-front` (`z-index: 21`), with clickable leather theme plaque (`/room/board.webp`, theme name only; empty when opened outside a clash, opens Clash Picker dialog), single-row swipeable hanger rail (brass hooks in front of rail, image-only shorter cards), image-only `My Wardrobe` cards with click-to-open search toggle on both desktop & phone, Apple HIG `Run Fit-Check →` sizing (`44px` phone / `48px` desktop) strictly above the floor, and floor-pinned standing brass mirror (`/room/verify-mirror.webp`).

## 5. What was tried but failed
- `backdrop-filter: blur(4px)` on `.sanctum-panel::before` stalled Chromium SwiftShader WebGL compositing for 30s+; removed in favor of crisp `rgba(26, 14, 9, 0.62)`.
- Calling `playStamp()` with no arguments in `sealOath()` threw a TypeError (it expects the sidebar `.streak-seal` DOM node); replaced with dedicated CSS `wax-stamp-slam` + `wax-stamp-ring` animations.
- `onclick="event.stopPropagation()"` on `.verify-picker-dialog` blocked delegated `root` click events for Clash Picker options; replaced with a sibling `.verify-picker-scrim` backdrop.

## 6. What comes next
- Owner review of the final Outfit Verification layout (especially the clickable plaque Clash Picker and image-only wardrobe cards) in the live demo.
- When the owner asks to commit/PR: commit only this session's explicit file paths (leaving other sessions' uncommitted files untouched) and check Python share stays >= 48%.
- Optional future work: record Higgsfield voice clips for `AUTH_LINES` in `server/aura/stylist.py` and remove them from `pendingVoice`, and verify live Supabase signup + `user_metadata.oath_signed_at` on a real account/phone.

---

# HANDOFF: 2026-12-14, AURA showcase film v10 (built) + the voice-stylist rework (decided, NOT STARTED)

## Goal
The Apprentice film is the AURA product showcase: a 9:16 film at 24 fps. It is **blocking for Gemini Omni**, which will make the final video. The music will come from **Suno**.
- v10 applies the owner's 2026-12-14 choices (section 1 below) and is **built**.
- **Now:** make C.L.O.S.E.T.'s stylist clearly a feature you **call by voice**. Owner answer to Q2, 2026-12-14.

## Where now
- **v10 is built and passes every check:**
  - 4537 frames, 3:09.04;
  - every frame-exact handoff scores under 2;
  - the QR decodes 3 times;
  - the only "SFX cost" is the accepted 8b4 seal.
- **Outputs**, all in `video/previs_v8/`:
  - `v9_previs.mp4` (the v10 film; the file name is historical)
  - `v9_showcase_reel.mp4` (82.8 s)
  - `v10_previs_captioned.mp4`
  - `v10_wide.mp4` and `v10_wide_captioned.mp4`
  - `gemini_pack/`
  - `review_v9/`, `sheets_v9/`
- A fresh Fable review ran, and its findings are fixed (Step 12 log).
- **Owner answers, 2026-12-14:**
  - Q1: instrumental Suno.
  - Q2: emphasize the voice stylist.
  - Q3: seeding the Office win is OK.
  - Q4: the owner gives Gemini the real screens as examples, with "do not modify".
  - Q2 details:
    - (a) record a new M line, "Closet, style me in burgundy.";
    - (b) play the app's own wake reply, "You rang? What's the fashion emergency?";
    - (c) 8b0 grows by 2 bars, to about 3:13.
- **Blocker for (b):** `voice_wake.mp3` is NOT on disk. `public/audio/closet/menu/` is empty; the line and file name are defined in `server/aura/closet.py:242`. Find out how the app's menu voice files are produced, and whether they ship, before using it. If it doesn't ship, it can't count as "the app's own audio": ask the owner.
- Nothing is committed (`video/` is untracked on purpose). The demo server (:5199) and caffeinate are stopped.

## Steps
**Done (details in "Progress log" under Step 0):**
- 0 preflight
- 2 timeline
- 3 garment plates
- 4 captures
- 5 icon exits
- 6 chapters
- 7 SFX
- 8 previs + check
- 9 captions
- 10 16:9
- 11 Gemini pack
- 12 review + fixes
- 14 close-out

**Next, in order (the Q2 rework):**
1. **Timeline.**
   - `video/scenes/v9cuts.py` INSERTS: change 8b0 from 5 to 7 bars.
   - `check_v9_timeline.py`: update the END constant; it should PASS.
   - Run `python3 video/scenes/dump_v8_motion_timing.py --cut v9`.
2. **Rebase beats.** Set each v9 motion cut's `B = (k) => <beat0> + 12.1*k` from the new `timing_v9.json` beat0, in Cut8b0, 9a0, 9b, 10a2, 11d and 11e. v8 cuts keep theirs.
3. **Captures** (headless). Start `VITE_DEMO=1 npx vite --port 5199 --strictPort --host 127.0.0.1`, then add to the `stylist9` job in `video/motion_v8/capture/capture.mjs`:
   - the robot button `[data-action="closet-call"]` opens the menu, giving `style9_menu` (box the "Hey CLOSET" item);
   - `S.voiceListening = true` plus a repaint, giving "Hey CLOSET: On" (`style9_menu_on`);
   - `window.__closetVoiceSimulate('closet')`, the app's wake path, giving the "Listening…" pill (`style9_awake`);
   - the existing heard pill and pick.
   - Run `node capture/capture.mjs stylist9`.
4. **Cut8b0** (now about 339 f), in this order:
   - ember / hang-in → chips → weather;
   - menu opens → tap "Hey CLOSET" → On;
   - "Listening…" plus the wake reply;
   - the heard pill "closet, style me in burgundy", where M's line goes;
   - the pick, outlined;
   - back to `ward9_empty`, then the Cut8b1-v9 handoff at N − 17.
   - Hold each state ≥ 1 s.
5. **Audio.**
   - The wake reply becomes a v9 voice piece anchored to 8b0 + its frame (needs a small `EXTRA` list in v9cuts, read by `_voices9`, so the song ducks and the captions pick it up).
   - The M line is TO_RECORD: a caption only, plus a new row in `video/VO_SHEET_v8.md` (speaker M, words, timing, delivery: casual, bored, a little smug).
   - Retime `_NEW` for 8b0 in `video/scenes/make_v8_mix.py`.
6. **Render and rebuild.**
   - `video/motion_v8/render_cuts.sh 8b0 9a0 9b 10a2 11d 11e`
   - `python3 video/scenes/make_v8_previs.py --cut v9 --check`
   - `python3 video/scenes/make_v9_reel.py`
   - `uv run --with fonttools --with brotli python3 video/scenes/make_v9_captions.py` (add cues for the wake reply and the M line)
   - `python3 video/scenes/make_v9_wide.py`
   - `python3 video/scenes/make_v9_gemini_pack.py`
7. **Q4.** Extend `make_v9_gemini_pack.py` to write one folder per app-screen cut, with the Remotion render (`video/motion_v8/out/cut<id>.mp4`, 1080×1920) and its first and last frames, marked as a "reference, do not modify". Update its README to match the owner's plan.
8. **Step 13 (waits for the owner):** the Suno file arrives in `public/audio/music/`. Beat-track it, swap the song, and re-run step 6.
9. **Close-out:** HANDOFF, work_state, `graphify update .`. No commits.

## Files
- **Timeline:**
  - `video/scenes/v9cuts.py` (INSERTS, PRELAP, MOTION_FILE9)
  - `check_v9_timeline.py`
  - `video/motion_v8/src/timing_v9.json`
- **Chapters:**
  - `video/motion_v8/src/cuts/Cut{7d,8a0,8b0,8b1,9a,9a0,9b,10a2,11d,11e}.tsx`
  - `src/lib/v9.tsx` (IconGlow exits, MEDAL, MorphRing, GoldOutline, TapRing)
  - `src/Root.tsx` (the `8b1-v9`, `9a-v9`, `8a1-v9` and `10a-v9` variants)
  - `src/cuts/v9.tsx`
- **Captures:** `video/motion_v8/capture/capture.mjs` (jobs `mirror`, `reject9`, `wardrobe9`, `stylist9`, `leader9`, `me9`) → `public/cap/*.png` + `layout.json`.
- **Sound:** `video/scenes/make_v8_mix.py` (`_NEW`, `_EARLY`).
- **Builders:** `video/scenes/make_v8_previs.py`, `make_v9_reel.py`, `make_v9_captions.py`, `make_v9_wide.py`, `make_v9_gemini_pack.py`.
- **3D garment plates:** `video/scenes/render_v9_extra.py` (`garments` job) → `video/motion_v8/public/src/garments/`.

## Tried and failed (don't repeat)
- **`EASE.in` doesn't exist** in `lib/polish.tsx`; with it a ramp gets no easing. Use `EASE.power2in`. 8a0's old dive used it and held cream for 9 frames.
- **Comparing v8 renders:** the old mp4 differs from a fresh render by a mean of about 0.02 of 255. That is known drift; a single frame renders the same every time.
- **Garment renders came out white.** Per-shot keyframed visibility re-applies at render time, so drop each object's `animation_data.action` after `frame_set`. Keep AgX.
- **Caption fonts:** libass can't load the app's variable Playfair woff2. Convert it to static TTF (the caption script does this).
- **Overwriting v8 outputs:** never run `render_cuts.sh` on v8 ids. It writes `out/cut<id>.mp4`, which are the v8 outputs. To verify, render to the scratchpad.

## Skills and tools used
- **No Skill-tool skill was invoked in this session.** The work followed HANDOFF's plan with these tools:
  - **Remotion** (motion_v8: React compositions, deterministic renders, the offset trick for frame-exact handoffs).
  - **ffmpeg**: strips, boundary diffs, signalstats, libass captions, the 16:9 composite.
  - **Playwright, headless**: captures from the demo app.
  - **Blender 5, background**: garment plates.
  - **numpy** (via `uv`): the mix.
  - **fonttools**: caption fonts.
- **Agents:** a fresh **Fable `advisor` agent** (read-only) ran the Step 12 review.
- **Memory:** claude-mem `work_state_write` keeps the work state (list "v9 product showcase…"), and `graphify update .` ran after the code changes.
- **Recommended next session:**
  - `remotion:remotion-best-practices` for the 8b0 rework;
  - `vo-director` for the new M line's recording sheet;
  - `shot-director` if the voice beat's blocking needs a rethink;
  - `ffmpeg-skill` for the rebuilds.
  - Use `advisor` again for a short review after the rework.

## Rules (unchanged)
- Show only what ships, and only the app's words on screen.
- No real photos of Richie, and no invented numbers.
- Garments, not faces, in the wardrobe.
- Each app chapter opens on its window icon. Cream flashes last at most 6 frames.
- Safe zone: x ≤ 918, y ≤ 1536.
- Browser checks run headless.
- No commits or pushes. Supabase is read-only. No Higgsfield generation.
- Never edit `src/`, `server/`, `v8cuts.py`, `build_v8.py`, `closet_v8.blend` or the v8 outputs.

---

## Detailed plan, logs and owner decisions (v10)

**Goal.** Turn the v9 showcase film (4246 frames, 2:56.9) into v10 using the owner's choices from 2026-12-14.
- Running over 3:00 is now fine. The target is about 3:09.
- The film is **blocking for Gemini Omni**, which will make the final video.
- The owner will generate the music in **Suno** from the prompt in Appendix A.

## 1. Owner decisions (2026-12-14)
- **Icon mapping**, corrected by the owner:
  - shears = Learn
  - eye = mirror check-in
  - hanger = Wardrobe
  - **scales = Fit Clash**
  - **crown = Me page**
- **Icon exits:** each icon leaves in its own way. A cream flash lasts at most 6 frames (it is about 12 now and reads as a blank frame).
- **Hanger:** an ember first. It lights fully only at 8b5, after VERIFIED.
- **Garments, not faces:** in the video captures only, the demo wardrobe shows garments from his 3D outfits.
- **Additions:**
  - Me: Winner's Cabinet
  - themes on the leaderboard
  - C.L.O.S.E.T. as a stylist (weather, then a styled look)
- **Versions:** a captioned version and a 16:9 version.
- **Dropped:**
  - the clean 3D re-render (this is blocking only)
  - the temp-music fixes (Suno replaces the music)
  - the cold open
  - the investor end card
  - the 60 s and 15 s cut-downs

## 2. Where now
- v9 is built and passes its checks:
  - `video/previs_v8/v9_previs.mp4`
  - `v9_showcase_reel.mp4`
  - sheets in `sheets_v9/`
  - strips in `review_v9/`
- Nothing is committed (`video/` is untracked on purpose).
- Icon plates exist for all five medallions, scales included: `video/motion_v8/public/plates/icon_<name>_{dim,lit}.png`.
- The demo server for captures (`VITE_DEMO=1 npx vite --port 5199 --strictPort --host 127.0.0.1`) is stopped; start it again before re-running `capture/capture.mjs <jobs>`.

## 3. Steps, in order
Each step ends with **Done when**. Do not start a step until the one before it passes.

### Step 0: preflight. Check the app facts before building anything.
Use the demo app at `http://127.0.0.1:5199`, headless Playwright. Write the results into this box as "Step 0 results".
- **a. Weather in demo mode.** `src/lib/wardrobeWeather.js` has `getDemoWeather()` and `demoOverride()`.
  - Check that the Wardrobe weather chip shows in demo mode, and note what it shows.
  - Use only what the app shows. No invented temperature.
- **b. Stylist.** Find out what `pickStyledLook()` (`src/lib/closetVoiceCmd.js:100`) shows on screen, and how to trigger it without a microphone.
  - Its server route is `closet_style` (`server/aura/routes/player.py:374`).
  - If the demo cannot produce a real pick, fall back to the weather-matched wardrobe only (`matchWardrobeWeather`). **Never fake a pick.**
- **c. Leaderboard themes.** Check that the theme chips (Night out, Office, Color story, Street style) really filter the board in demo mode (`leaderboardPage()`, `src/views/ranked.js`).
- **d. Me page.** Confirm what is on Me:
  - `winnersCabinet()` (`src/views/profile.js:84`)
  - the streak (`streakSeal()`, `src/app.js:1464`)
  - the earn table (`server/aura/state.py` `earn_table`, "for the profile page")
  - Then check what the demo player's cabinet holds. If it is empty, seed one won Office entry in the capture data, as the v8 `duel` job overrides data, using his stand-in outfit image. This is the app's real cabinet UI for a state the app really has (Open question 3).
- **Done when** a–d are answered and written in this box.

#### Step 0 results (2026-12-14, headless, demo `?seed&aura=600`): DONE
- **a. Weather.** There is no weather chip on the Wardrobe page itself. The C.L.O.S.E.T. Weather Stylist is a bottom sheet (`S.modal = 'weather-stylist'`, `weatherStylistCard()` in `src/views/wardrobe.js:57`), opened by the `open-weather-modal` / `closet-menu-weather` action or by a voice "weather" command.
  - It shows "TODAY'S FORECAST · 20°C", "Chilly · 28 km/h wind · Hsinchu", his line ("Winter is coming, honey…"), three picks from `matchWardrobeWeather` (cold = outerwear + top + bottom), and play/mute buttons.
  - Without `?wtemp`, demo mode fetches live Open-Meteo for the Hsinchu fallback (200 OK headless). The `?wtemp=` override is a demo hook.
  - **Capture pins the reading.** The live reading seen at Step 0 (20°C, 28 km/h wind, no rain, Hsinchu) goes through the app's own demo override (`&wtemp=20&wwind=28&wprecip=0&wcode=0&wplace=Hsinchu`) on every run. A live re-capture on a calm day would flip to `hot_ok`, whose line says "Thirty-two degrees" beside a lower number.
  - `matchWardrobeWeather` and `pickStyledLook` take the first row of each category, so WARDROBE9's order decides both picks. No `dress` row; the hero (row 0) is a top.
- **b. Stylist.** It produces a real pick in demo, with no microphone. The app's own hook `window.__closetVoiceSimulate('closet, style me for the office')` runs `runVoiceCommand`, which in demo calls `pickStyledLook()`.
  - On screen: the C.L.O.S.E.T. panel with the piece thumbnails, "Wearing this / Another / Weather", and the bubble line "Pulled A + B + C for your office … mood, darling. You're welcome." (names come from the wardrobe).
  - Order for 8b0: the weather sheet, then the style pick.
- **c. Leaderboard themes.** The chips are All themes, Night out, Office, Color story and Street style, and they really filter. Office shows 2 rows: Ines ("—", 1 match to rank) and Theo (01, 986). The page is reached with `data-view="Leaderboard"` (from Clash).
- **d. Me page.** Its sections are the name board, the Winner's Cabinet, the vote-history / my-looks tabs, and "How to earn AURA" (9 rows; Taste Match is filtered out; the last row is "Win a clash +40–80").
  - **The streak is not on Me.** It is the wax seal in the mobile tab bar ("3 Streak"), visible on every page, Me included. 11d shows it as the tab-bar seal.
  - **The cabinet is empty** in the default seed ("Winner's Cabinet 0"). The app's own `?seed=won` gives 1 win ("One Statement Piece", with a face photo).
  - Per the plan, capture overrides `settledResults` with one won "Office, But Make It Fun" entry using his stand-in outfit (the real cabinet UI). **Open question 3 is still open**; this is the default until the owner says otherwise.

#### Progress log (2026-12-14, this session)
- **Step 2 DONE.** END = **4537** frames (3:09.04), inserts 1307. `check_v9_timeline` PASS.
  - Per insert: 7d 242, 8a0 145, 8b0 242, 9a0 49, 9b **145** (was 146), 10a2 145, 11d 242, 11e **97** (was 96).
  - "Real people. Real votes." pre-laps 9a by 12.3 f in v8. It now moves with 9a (`v9cuts.PRELAP`), so it pre-laps the end of 9a0. The check honours the same per-piece pre-lap.
  - Beat bases: 8b0 0.15, 9a0 0.16, 9b −0.24 (updated), 10a2 −0.44, 11d −0.23, 11e −0.22 (updated).
  - Backups: `previs_v8/v9_previs_r1.mp4`, `v9_showcase_reel_r1.mp4`, `motion_v8/src/timing_v9_r1.json`.
- **Step 3 DONE.** `render_v9_extra.py garments` renders 7 plates: sage knit, black leather jacket, black trousers, burgundy blazer, navy trousers, rust overshirt, cream trousers. They go to `previs_v8/frames_v9/garments/` and `motion_v8/public/src/garments/`.
  - The names are the film's own (`build_v8.STRUT`: "all black, leather", not a suit jacket).
  - They are his proxy body parts, so they are blocking-grade shapes. Swap them for final-look garments when the 3D is regenerated.
  - Lessons: the proxy's visibility is keyed per shot, so drop the object actions in memory after `frame_set`, or render re-hides it. Keep the film's AgX look; a Standard + AgX-look mix is wrong.
- **Step 4 DONE.** New jobs in `capture.mjs`: `wardrobe9`, `stylist9`, `leader9`, `me9`. `shot()` now blurs focus.
  - Outputs: `ward9_{all,top,bottom,full,empty}`, `piece9_{over,trou}`, `style9_{page,weather,pick,pick2}`, `leader9` (same state as v9 `leader.png`), `leader_office`, `me9_{empty,top,earn}`, `me9_cabinet`, `me9_streak`, all in layout.json.
  - The weather sheet takes leather jacket + sage knit + black trousers. "closet, style me in burgundy" (the pill shows this text) takes burgundy blazer + sage knit + black trousers.
  - `ward9` cards sit exactly where v8's did (74/274, 296), so 8b1-v9 only needs new image props.
- **Step 5 DONE (code).** In `lib/v9.tsx`:
  - `IconGlow` gains `rays`, `disc` (the disc rotates about the medallion's pivot over a soft shadow seat), `cut` and `split` (the shears' line and the two clip-path halves; `split` > 1 keeps them leaving).
  - New exports: `MEDAL` (plate geometry), `SHEARS_CUT`, `SCALE_PANS`, `iconToScreen`, `aboutPivot` and `MorphRing` (crown rim → rounded frame).
  - No cut uses a cream veil any more, except 8a0's existing flash, which still needs its frame count measured.
- **Step 6, built and rendered** (frame counts match `timing_v9.json`; strips looked at for 7d, 9a0 and 8b0):
  - `Cut7d`: the split exit at B2, with "Learn." seen through the parting halves.
  - **New `Cut9a0`** (49 f): dark → lit (first reveal); the beam winds to −8° then tips to +8° on B2; the window dims and the pans' glows glide onto the duel cards; Cut9a frames 0–11 play under the exit.
  - **9a is now `9a-v9`** = `<Cut9a offset={12} plate="plates/icon_scales_lit.png"/>`. Cut9a's f0 was 8b5's hanger plate, so it can't follow 9a0. Cut9a gained `offset`/`plate` props, v8 defaults kept. `MOTION_FILE9` adds `9a`→`9a-v9` and `8b1`→`8b1-v9`.
  - `Cut8b0` (242 f): ember + sway; the page drops and hangs (pendulum about 540,300); garment chips; the camera pans down to the weather sheet (outline on the forecast, B11); then the burgundy pick (outline on the thumbs, B14); back up to `ward9_empty`; Cut8b1-v9 from f225.
  - `Cut8b1` gained `src`/`pieces` props; `8b1-v9` is registered in `Root.tsx`.
  - `Cut10a2` (145 f): rows from layout.json; tap on Office at B8; a 4 f crossfade to `leader_office`; the outline glides to Theo (01) and Ines dims; exit at N−14.
  - `Cut11d` (242 f, the Me chapter): crown → `MorphRing` into the cabinet case; `me9_empty` → the win falls in and lands on B5 (pulse, count outline); the seals stamp 7/14/30 on B9–B11, then 30 flies into the tab-bar seal on `me9_earn`; nine earn rows dealt in; outline on "Win a clash" at B17.
  - `Cut11e`: its cells now use `ward9_all` and `me9_top`.
- **Step 6 DONE.**
  - 8a0's dive is now 16→24 with `EASE.power2in`. It had used `EASE.in`, which does not exist, so the dive had no easing and held cream for 9 frames. Now 4 (f21–24).
  - 11d dissolves over 8 f into 11e's own first frame (Cut11e gained an `offset` prop), and the STREAK film label is gone.
  - 11e's ME cell is the `me9_top` crop, which shows the cabinet with the win.
  - v8 9a is bit-identical to a fresh render. v8 8b1 differs by a mean of 0.02/255, which is the known drift, and a single frame renders the same every time. The v8 mp4s were not overwritten (the check rendered to scratch).
- **Step 7 DONE.** In `make_v8_mix.py`, `_NEW` is retimed:
  - 7d: split gleam and whoosh;
  - 8b0: hang whoosh, chips, weather, pick, back up;
  - 9a0: flare and tip tap;
  - 9b: Fit −1 f;
  - 10a2: Office tap and gleam;
  - 11d: crown, ring whoosh, cabinet seal, 7/14/30 seals, the fly home, the win row;
  - 11e: +1 f.
  - Also, 9a's own v8 cue (2047) moves back 12 f with the picture (`_EARLY`).
  - "SFX cost > 1 dB on a word" fires only at 2637f, the 8b4 seal. The mix is 189.04 s with 64 cues.
- **Step 8 DONE.**
  - 4537 frames, and every motion cut's frame count is exact. The QR decodes 3 times.
  - Handoffs: 8b0|8b1 1.41, 9a0|9a 1.56, 10a|10a2 0.55, 10a2|10b 1.95, 11d|11e 0.54, 8b4|8b5 1.72.
  - 11c|11d is 81.8 **on purpose**: it is the crown-opener hard cut, like 7c|7d 84, 8a3|8b0 87 and 8b5|9a0 62, and was 80.8 in v9. The plan's "< 3" for it was a slip.
  - The reel, strips and sheets now come from a script, `video/scenes/make_v9_reel.py`. The reel is 82.8 s and now includes 8b4–9a0.
  - The leaderboard and duel photos still show people. The "garments, not faces" rule covers only the wardrobe (owner, line 17).
- **Step 9 DONE.** Script: `video/scenes/make_v9_captions.py [IN [OUT]]`, which needs `uv run --with fonttools --with brotli`.
  - 24 cues cover all 27 recorded pieces (some pieces are joined into one line).
  - The words come from the take log: 6b is "And the world"; C_9 is "Real people. Real votes." plus "Do NOT embarrass me.". TO_RECORD lines get no cue.
  - Font: Playfair Display at wght 600, converted to TTF in `previs_v8/caption_fonts/`, because libass can't take the variable woff2.
  - C.L.O.S.E.T. is gold italic (#ecd3a2) and the others are bone roman; a soft dark halo keeps both readable. Captions are bottom-centred at y 1500, inside x 162–918.
  - Outputs: `v10_captions.srt`, `v10_captions.ass`, `v10_previs_captioned.mp4`.
  - 12 frames were sampled, plus 6 zoomed crops. No cue sits on app UI, so `POS` (per-cut y) is empty.
- **Step 10 DONE.** Script: `video/scenes/make_v9_wide.py [IN OUT]`. Outputs `v10_wide.mp4` and `v10_wide_captioned.mp4`, both 1920×1080 and 189.04 s. A run takes about 4.5 min.
- **Step 11 DONE.** Script: `video/scenes/make_v9_gemini_pack.py`, writing to `previs_v8/gemini_pack/` (70 MB).
  - 44 story-cut folders, each with clip.mp4 (blocking plus voices and SFX, no song), first.png, last.png and shot.txt. The blocking is 720×1280.
  - Also `shotlist.csv` (all 60 cuts; the 16 app cuts are marked KEEP) and `README.md`.
  - README lists the 4 MATCH joins: 6d|6e, 8b4|8b5, 10a2|10b, 12b|12c. It also notes that the app cuts sit on 3D-blocking plates, which have to be re-made from the generated frames.
- **Step 12 review (Fable, read-only) found these.** Frames are previs frames.
  - **Must fix:**
    1. 8a0's entry-sheet grid shows the demo's face photos. Recapture `mirror` + `reject9` with wardrobe = rack + WARDROBE9.
    2. 8b0's forecast outline cuts the tops of the line's letters.
    3. 8b0 never shows the voice-command pill ("closet, style me in burgundy").
    4. 11e's CLASH cell is `duel0_pick` (Ines vs Theo, Night out). Use `duel_chosen` (his Office win).
    5. 11d shows two 30 seals (`me9_earn`'s tab seal already reads 30). Mask the tab seal until touchdown.
    6. 11d's Me page vanishes in 2 f under the seals. Dim it instead.
  - **Owner calls, my choice:**
    - 7. 10a2's outline lands on Theo, so viewers read 01 as him. Fix: the outline goes to the Office chip; no seeding.
    - 8. Holds are too short. Weather is about 1 s, and "Win a clash" is about 1 s. Retime.
  - **Nice to have:**
    - the pan-up ghosting in 8b0;
    - the ember reads as cream haze, and the sway shows a doubled rim;
    - 9a0 pops from dark to lit in 2 f;
    - the VAULT label in 8b1-v9;
    - the streak goes 4 (7d) → 3 (8b0). Pin it at 6;
    - the Office tap ring is faint;
    - Blender stamps are burned into the 3D clips (note this for Gemini);
    - 8a0's scan line is frozen (from v9; skipped).
  - **All fixed except the frozen scan line.** Captures `mirror`, `reject9`, `wardrobe9` and `stylist9` were re-run (layout boxes unchanged, plus `style9_pick.pill`). These were re-rendered: 8a0, 8a1-v9, 8b0, 8b1-v9, 9a0, 10a2, 11d, 11e.
  - SFX retimed for 8b0, 10a2 and 11d.
  - Previs check: frames 4537; 8b0|8b1 1.37, 9a0|9a 1.57, 10a|10a2 0.56, 10a2|10b 1.95, 11d|11e 0.54; QR decodes 3 times. "SFX cost" fires only at the 8b4 seal.
  - Reel, captions, 16:9 and Gemini pack all rebuilt. The pack README now warns about the Blender stamps.
  - 8b0's new beats (B = 0.15 + 12.1k):
    - chips: Top at B4, Bottom at B6, All at B7;
    - weather: the sheet from B7 + 8, the forecast outline at B8 + 2, held to B12 (2.2 s);
    - pick: the whole page (rows 0–950 at y 190) from B12, the heard-pill outline B12 + 8 to B14, the thumbnails B14 + 2 to B17 − 6;
    - ward9_empty swaps in mid-tilt at B17 + 3.
  - 11d: the page dims to 30% under the seals; the tab seal is an empty socket until the 30 lands (B13, with a pulse); rows every 4 f; "Win a clash" outline from B16 (1.7 s).
- **Step 14 DONE:** this box, work_state, `graphify update .`, caffeinate and the demo server stopped. Nothing committed.
- `caffeinate -i` runs as a background task in this session (the owner asked); stop it at the end.

### Step 1: Suno. The owner does this; it runs alongside the other steps.
- The owner generates the track from Appendix A. Nothing waits on it until Step 13.

### Step 2: timeline v10 (`video/scenes/v9cuts.py`, our file, edited in place)
- First copy `previs_v8/v9_previs.mp4` to `v9_previs_r1.mp4`, so the owner can compare.
- Change `INSERTS`:
  - 8b0: 3 → 5 bars (adds the stylist)
  - **new 9a0**: 1 bar before 9a (the scales opener)
  - 10a2: 2 → 3 bars (adds the themes)
  - 11d: 3 → 5 bars (becomes the Me chapter)
  - In total that is +6 bars, about +290 frames, for about 4536 frames (about 3:09).
- Declare 9a0 the same way 8a0 and 8b0 are declared (new ids, screen cuts).
- In `scenes/check_v9_timeline.py`, update the hard-coded END frame and inserted-frame totals. Last time the check failed on exactly these.
- Run `python3 scenes/dump_v8_motion_timing.py --cut v9`, which regenerates `motion_v8/src/timing_v9.json`. Then re-derive the beat base (`B = base + 12.1k`) of **every** cut after a changed insert. Cumulative rounding moves cuts by ±1 frame; that caught 9b, 10a2 and 11e last time.
- **Done when** `check_v9_timeline` passes and prints the new END frame.

### Step 3: garment plates (Blender, read-only)
- Add a `garments` job to `scenes/render_v9_extra.py`. Like the other jobs, it opens `closet_v8.blend` and **never saves**.
- Render each of his garments from the rack and the strut. Confirm the names in the blend:
  - the rust overshirt
  - the black suit jacket
  - the sage knit
  - the burgundy blazer
  - white trousers and black trousers
- Shot setup:
  - Hide everything else.
  - Use a soft key on a cream backdrop, a 3/4-front view at 50 mm, 1024 px square.
  - If an outfit is a material slot on the body mesh, crop the torso or legs instead, with the head out of frame.
- Output goes to `previs_v8/frames_v9/garments/`, then is copied to `motion_v8/public/src/garments/`.
- **Done when** the contact sheet reads as product shots, with no faces.

### Step 4: captures (`video/motion_v8/capture/capture.mjs`, headless, demo server)
- **`WARDROBE9`:** override `image_url`, name and category per demo item with the garment plates. Names must match the garment (no "Wool coat" on a blazer).
  - The `wardrobe9` job writes `cap/ward9_all`, `ward9_top`, `ward9_bottom` and `ward9_empty`.
- **`stylist9`:** writes `cap/style9_weather.png` and the `style9_pick*.png` states, following the Step 0b result.
- **Leaderboard:** writes `cap/leader_office.png` (the Office chip on), plus the row boxes as layout JSON. 10a2's row boxes are hard-coded today; read them from the JSON instead.
- **`me9`:** writes `cap/me9_top`, `me9_cabinet` (with the Office win), `me9_streak` and `me9_earn`, plus layout boxes.
- **Every job:**
  - Blur `document.activeElement` before each shot, so no focus ring is captured.
  - Keep the `AURA_V8_REAL_PHOTOS` guard.
  - Run `node --check` after editing.
  - **Never use Richie's photos:** `selfie_navy.jpg`, `piece_tee.jpg` and `piece_shorts.jpg`.
- **Done when** every PNG has been opened and looked at.

### Step 5: icon exits (`video/motion_v8/src/lib/v9.tsx`, `IconGlow`)
- Add `exit: 'split' | 'flash' | 'hang' | 'tip' | 'ring'` and `exitAt`.
- Cap full-cream frames at 6. Keep it deterministic: use `rnd()`.
- The five exits:
  - **split (shears, into Learn, "The Cutting Room"):**
    - a bright cut line draws along the blades in 3 frames;
    - the plate splits along it into two clip-path halves, which slide apart 140 px in 8 frames;
    - the page waits underneath, with no veil.
  - **flash (eye):** keep the shutter flash and trim the veil to 6 frames or fewer.
  - **hang (hanger, an ember):**
    - light 0.3 with an `rnd()` flicker, and no dive or rays;
    - the disc sways ±6° from a pivot at the hook over 1 beat;
    - the Wardrobe panel drops in from above and settles like a pendulum (4° overshoot, damped over 10 frames), as if it hangs from the hook.
  - **tip (scales):**
    - the beam tips (−8° → +8° on the beat);
    - two pan glows split left and right and land on the two duel-card centres of 9a's first frame;
    - the cards fade up inside the glows.
  - **ring (crown):** an SVG gold ring matched to the medallion rim grows into the Winner's Cabinet frame (a match on shape), and the Me page fades up inside it.
- **Done when** each exit has a still strip and none holds cream for more than 6 frames.

### Step 6: chapters (`video/motion_v8/src/cuts/`)
- **6a. `Cut7d`** (stays 242 frames): replace the dive and veil with the `split` exit on the same beat. "Learn." develops in the opening.
- **6b. `Cut8a0`:** trim the veil only.
- **6c. `Cut8b0`** (145 → 242 frames), in this order:
  1. the hanger ember with the `hang` exit;
  2. the chips (`ward9_all`, then top at B(5), then bottom at B(7));
  3. the weather chip pulse (`style9_weather`);
  4. C.L.O.S.E.T.'s pick (`style9_pick`), held at least 1 s;
  5. `ward9_empty`, which hands off to `8b1-v9`.
  - `HANDOFF` moves to N − 17.
- **6d. `Cut8b1`:** add a `src` prop whose default is unchanged, and register `8b1-v9` with `ward9_empty` in `Root.tsx`.
  - Check that v8 8b1 is unchanged by comparing it with a **fresh** default render. The old mp4 already differed slightly (asset or font drift).
- **6e. new `Cut9a0`** (1 bar, 48 frames, the scales):
  - Check `window(f)` in build_v8 (scales light at v8 bar 42.1). If the scales are still dark before 9a, 9a0 lights them from dark (the first reveal); otherwise it only flares. The rule is that an icon opens from dark only the first time he earns it.
  - It ends on 9a's first frame through the offset trick (`<Cut9a offset=…/>` under the `tip` exit).
  - Register it in `cuts/v9.tsx` and `Root.tsx`.
- **6f. `Cut10a2`** (96 → 145 frames):
  - after the rows land, a tap ring appears on the "Office" chip on a beat;
  - the board crossfades over 4 frames to `leader_office`;
  - the focus pull re-targets the rows, using boxes from the layout JSON.
- **6g. `Cut11d` becomes the Me chapter** (146 → 242 frames), in this order:
  1. the crown with the `ring` exit;
  2. `me9_top`;
  3. the Winner's Cabinet, where his Office win card lands with a gold pulse and the seal sound;
  4. the streak seals (the existing animation, using `me9_streak` if the streak lives on Me);
  5. the earn table (`me9_earn`) and a hold.
  - No words other than the app's own.
- **6h. `Cut11e` recap:** the WARDROBE cell becomes a crop of `ward9_all`, and the ME cell a crop of `me9_cabinet`.
- **Done when:**
  - `./render_cuts.sh <cuts>` frame counts match the timeline;
  - stills at every key beat have been looked at;
  - the Step 2 beat bases are in every changed cut.

### Step 7: sound effects (`video/scenes/make_v8_mix.py`, `_NEW`)
- Retime the cues for 7d, 8b0, 9a0, 10a2 and 11d.
- Use only the 9 files in `motion_v8/public/audio/sfx/`. No new downloads.
- Cue choices:
  - the shears split: the existing gleam or whoosh
  - the hanger: a soft whoosh
  - the scales: a tap or tick
  - the cabinet win: the seal sound
- **Done when** "SFX cost > 1 dB on a word" fires only at the accepted 8b4 seal.

### Step 8: previs and check
- Run `python3 video/scenes/make_v8_previs.py --cut v9 --check`. It passes when:
  - the frame count equals the new END frame;
  - every motion cut's frame count is exact;
  - the changed handoffs (8b0|8b1, 9a0|9a, 10a|10a2, 10a2|10b, 11c|11d, 11d|11e) score under about 3;
  - the QR code decodes 3 times.
- Then rebuild the reel, the strips and the sheets with the same script as the v9 box. The reel's segments come from `v9cuts.spans9()`, so they follow automatically.

### Step 9: captioned version
- Write a new `video/scenes/make_v9_captions.py`. Its cues come from `v9cuts.VOICES9` (times) plus the line text in `CUTS8`.
  - Split the files that hold several lines (6a–6d, 2e, 8b3/8b4) by their pieces.
  - It writes `previs_v8/v10_captions.srt` and `.ass`.
- Style:
  - The film's serif in white. C.L.O.S.E.T.'s lines are gold italic, so speakers are told apart by colour, not names.
  - At most 2 lines of 32 characters.
  - Inside x 162–918, with the bottom edge above y 1536.
  - A per-cut position table keeps captions off the UI text in the app chapters.
- To burn them in, use ffmpeg's `subtitles` filter. Check for libass first with `ffmpeg -filters | grep subtitles`; without it, render the captions as a Remotion overlay.
  - The output is `v10_previs_captioned.mp4`.
- **Done when** every voice line has a cue and 10 sampled frames have been checked.

### Step 10: 16:9 version
- Write a new `video/scenes/make_v9_wide.py IN OUT`:
  - a 1920×1080 frame;
  - the 9:16 film scaled to 608×1080 and centred;
  - sides filled with the same frame scaled up, blurred about 40 and darkened about 45%;
  - audio copied, and no text at the sides.
- Outputs: `v10_wide.mp4` and `v10_wide_captioned.mp4`.
- Steps 9 and 10 take any master as input, so they **re-run on the final Gemini cut** too.

### Step 11: Gemini Omni pack (recommended)
- Build `previs_v8/gemini_pack/`. For each 3D story cut it holds:
  - the blocking clip;
  - its first and last frame as PNGs;
  - its length;
  - its line;
  - a one-line shot note (from the "what we see" column of `CUTS8`).
- Add a `shotlist.csv` for the whole pack.
- Mark every app-screen cut (Remotion) **KEEP, do not regenerate**. An AI video model garbles UI text and invents screens, which breaks "show only what ships". The final edit cuts the real renders in, around Gemini's story shots.
- List the match cuts where Gemini's last frame has to meet a UI cut.

### Step 12: review
- Have a fresh, read-only reviewer go over the previs, strips and sheets. Fix what it finds.
- Rebuild the reel and sheets, then the owner watches.

### Step 13: song swap, when the Suno file arrives
- The owner puts the file in `public/audio/music/`.
- Beat-track it (`uv run --with librosa`) and confirm a steady tempo of about 119 BPM and where the downbeats fall.
- Map the song's sections to the film:
  - Drop → 2a
  - Break → 6a
  - Groove → 7a
  - the stop → 8a1 REJECTED
  - Chorus → 10a WIN
  - Outro → 12a
  - final hit → 12d
- If the song and film are misaligned, move whole bars of film holds, or edit the song at bar lines. Time-stretch by 2% at most.
- In `make_v8_mix.py`, replace the temporary splice with the single song and move `SILENCES` to the song's real bars.
- Re-run Step 8, then Steps 9 and 10.
- **Done when** the voice-over-music check passes and the drops land on 2a, 10a and 12d.

### Step 14: close out
- Write the HANDOFF box and update work_state.
- Run `graphify update .`.
- Make no commits.

## 4. Planned timeline (v10)
| cut | v9 frames | v10 frames | change |
|---|---|---|---|
| 7d | 242 | 242 | shears `split` exit |
| 8a0 | 145 | 145 | veil trimmed |
| 8b0 | 145 | ≈242 | hanger ember + `hang` exit, plus the stylist |
| 9a0 | none | ≈48 | new: scales opener, `tip` exit |
| 10a2 | 96 | ≈145 | plus themes (the Office chip) |
| 11d | 146 | ≈242 | becomes the Me chapter: crown `ring` exit, cabinet, streak, earn |
| **film** | **4246 (2:56.9)** | **≈4536 (≈3:09)** | exact frame counts come from Step 2 |

## 5. Lessons to reuse
- Never scale a rectangular crop of a rotated element over a photo. It shows a box seam; that was the 9b stamp.
- Blender (`closet_v8.blend`):
  - timeline markers rebind the camera, so clear them in memory;
  - call `view_layer.update()` before reading `matrix_world`;
  - Blender 5 actions go through `anim_utils.action_get_channelbag_for_slot`;
  - never save the file.
- `src/app.js:1334` sets the Chosen stamp on the voter's tap. Check every UI state shown against the app code in the same way.

## 6. Rules (unchanged)
- No real photos of Richie. Show only what ships. No invented numbers. No phone mockups. No new voice lines, and only the app's own words on screen.
- Do not modify:
  - the app (`src/`, `server/`)
  - `v8cuts.py` and `build_v8.py`
  - `closet_v8.blend`
  - the v8 outputs
- No commits or pushes. Supabase is read-only. No Higgsfield generation. No new Freesound downloads.
- Browser automation runs headless.
- Remotion renders are deterministic.
- Safe zone: no text past x 918 or below y 1536.

## 7. Open questions for the owner
**Owner answers, 2026-12-14:**
- **Q1:** instrumental.
- **Q2:** emphasize the stylist more, and that C.L.O.S.E.T. can be **called by voice command**.
- **Q3:** yes, seed the Office win.
- **Q4:** the owner will give Gemini the real screens as examples, with an instruction not to modify anything. The pack should therefore carry the app-screen cuts as references.
- **Q2 DECIDED (owner, 2026-12-14):**
  - (a) Record a new M line, "Closet, style me in burgundy." (TO_RECORD). Until it exists, the captioned version carries it.
  - (b) Play the app's own reply `public/audio/closet/menu/voice_wake.mp3`, "You rang? What's the fashion emergency?", as shipped, even if its voice differs from the film's C.
  - (c) Make 8b0 longer by +2 bars: 5 → 7 bars, about 339 f, and the film about 3:13.
  - **Build steps** (status is in the Q2 progress log below):
    1. In `v9cuts.INSERTS`, set 8b0 to 7 bars. Update the END constant in `check_v9_timeline.py` and run it. Then `dump_v8_motion_timing.py --cut v9`.
    2. Every v9 motion cut after 8b0 (9a0, 9b, 10a2, 11d, 11e) has a hard-coded `B` base. Update each from the new `timing_v9.json` beat0. The v8 cuts keep their own bases.
    3. In `stylist9` (capture.mjs), add these app states:
       - the robot button opens the menu (`data-action="closet-call"`), giving `style9_menu`, with boxes for the items, including "Hey CLOSET";
       - `S.voiceListening = true` plus a repaint, giving "Hey CLOSET: On" (`style9_menu_on`);
       - `__closetVoiceSimulate('closet')`, the app's wake path, giving the "Listening…" pill (`style9_awake`);
       - then the existing heard pill and pick.
    4. Rework 8b0's stylist section in this order: weather → menu → tap "Hey CLOSET" → On → "Listening…" (+ voice_wake.mp3) → the heard pill, where M's line goes → the pick.
    5. Audio: copy `voice_wake.mp3` into `video/audio/app/`. Add it as a v9 voice piece anchored to 8b0 + its frame (so the song ducks and the captions include it). The M line is TO_RECORD: a caption only, and an entry added to `video/VO_SHEET_v8.md`.
    6. Retime `_NEW` for 8b0. Re-render 8b0 and the rebased cuts. Run the previs check, then rebuild the reel, captions, 16:9, and the pack (including Q4's app-cut folders).
- **Q4 to do:** `make_v9_gemini_pack.py` should also write one folder per app-screen cut: the Remotion render, plus its first and last frames at 1080×1920, marked as a reference not to be modified.

1. Should the Suno track be **instrumental** (recommended, because 27 spoken lines sit on it) or have a sung hook?
2. Is the stylist in the Wardrobe chapter, before VERIFIED, the right place?
3. If the demo player has no win, may the capture seed one won Office entry? It would use the real cabinet UI and his stand-in outfit image.
4. Should the final edit keep the real app-screen renders rather than having Gemini regenerate them (recommended)?

## Appendix A: Suno prompt (owner pastes this)
**Settings:** Custom mode, the newest model, target length about 3:09.

**Style of Music:**
```
Dark ballroom vogue house, 119 BPM, 4/4, F minor, instrumental film score. Campy villain-mentor fashion story: gothic cathedral pipe organ and a harpsichord ostinato over a heavy runway kick, deep sub bass, finger snaps, sharp vogue crash hits, orchestral string stabs, wordless choir pad, glassy bells. Theatrical, catty, luxurious, menacing but fabulous; never cute, never bouncy. Clean hard stops and one-beat silences for comic timing. The final chorus is a full runway anthem; button ending with a long ringing tail. No vocals, no lyrics, no spoken word.
```
**Exclude styles:** `vocals, lyrics, rap, spoken word, cute, ukulele, lo-fi, dubstep, trap hi-hats`

**Lyrics box** (tags only, no words; if the box disappears when Instrumental is on, leave Instrumental off):
```
[Intro: harpsichord alone, ticking clock, 1 bar]
[Verse: sparse and lonely, muted harpsichord, soft kick, 8 bars; bar 3 drops almost to silence]
[Drop: the villain arrives, full beat slams in, pipe organ riff and sub bass, strutting groove with room for dialogue, 18 bars]
[Break: cathedral, pipe organ swell, half-time, wordless choir, grand and sinister, 7 bars, ends on one huge hit]
[Groove: sleek product groove, pulsing synth arpeggio, snaps, light kick, 27 bars]
[Stop: after 10 bars of the groove, a hard stop and a slam hit, two beats of silence, then the groove returns]
[Hit: after 20 bars of the groove, a bright gold seal hit]
[Build: snare roll and riser over the last 2 bars of the groove]
[Silence: 1 beat]
[Chorus: full runway anthem, the biggest section, organ riff, string stabs, crash every 4 bars, 23 bars; one beat of silence about 11 bars in]
[Outro: finale, organ and choir over the beat, triumphant, 7 bars]
[Final hit]
[End: long ringing tail, 2 bars]
```
**Where each part lands in the film** (v10, approximate):

| time | music | film |
|---|---|---|
| 0:00 | Intro | |
| 0:02 | Verse | the gossip; bar 3 is his hurt face |
| 0:18 | Drop | C.L.O.S.E.T. arrives |
| 0:55 | Break | "I made Hollywood's icons." to "This is AURA" |
| 1:09 | Groove | Learn, mirror check-in, Wardrobe, Fit Clash |
| 1:29 | Stop | REJECTED, then "But I have FIVE of them!" |
| 1:49 | Hit | VERIFIED |
| 2:03 | Chorus | WIN, the leaderboard, "THAT is my apprentice.", the strut, Me |
| ~2:27 | one-beat dip | the gossipers |
| 2:50 | Outro | the window, the exhibit, "Your turn, darling." |
| 3:04 | Final hit | the AURA lockup |
| 3:09 | | end |

**How to use it:**
1. Make 4–6 takes. Keep the one with the steadiest tempo and the clearest drop and chorus.
2. If it comes out shorter than about 3:09, use Extend from the Chorus.
3. Download the WAV, and the stems if your plan has them (stems duck under the dialogue more cleanly).
4. Put it in `public/audio/music/` and give Claude the file name.

Suno won't hit these times exactly. Step 13 fits the film to the song's real bars. For a pitch or ad, generate on a paid Suno plan: Suno's free tier is for non-commercial use.

---

---

*Older sessions (2026-12-14 early morning and earlier) are archived in [docs/archive/HANDOFF_2026-12.md](docs/archive/HANDOFF_2026-12.md).*
