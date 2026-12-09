# HANDOFF: 2026-12-06 afternoon, redesign shipped; Clash wall changes merged

Newest section. It overrides the unchecked Part 2 and Part 3 boxes in the next section (Part 2 shipped, Part 3 was dropped).

## 1) Goal
Ship the room redesign and the "Clash opens after Chapter I" rule, then make the Clash tab's waiting state read as the
empty Clash (camera mirror in the middle) with a Hall of Mirrors leaderboard, and make the mirror snapshot match the preview.

## 2) Where we are right now
- `main` is at `b15e5d9`; PRs #75, #77, #78 are merged; Render deploy success, `/api/health` 200.
- The production migration `20261206120000_clash_after_chapter_one.sql` is applied (4 of 4 profiles grandfathered).
- Checked-out branch is `feature/clash-waiting-mirror` (already merged; start new work from `origin/main`).
- Uncommitted here: `AGENTS.md`, `HANDOFF.md` (both untracked, mine) and another session's work (section 3).
- 773 tests pass, 1 known failure (`test_the_real_chapters_build_cleanly`, empty untracked `lessons/src/chapter-3`, not in CI). Build ok.
- Not tested: real account, real phone, real camera, the Hall of Mirrors on the live site.

## 3) Files being worked on
- Mine: `src/views/battle.js` (`hallOfMirrors`, `runwaySide`, `scene`), `src/clash.css`, `src/lib/liveMirror.js` (all merged), `AGENTS.md`, `HANDOFF.md` (uncommitted).
- **Another session, uncommitted, not mine (do not commit or revert without asking the owner):** level-up window and
  Winner's Cabinet. `scripts/room_assets.py` (`unplate()`, `moments()` cut Higgsfield art out of grey plates),
  `src/app.js` (+1 line `import './moments.css'`), new untracked `src/moments.css`, `src/views/modals.js`,
  `src/views/profile.js`, `src/profile.css` (+60), `src/phone.css` (about 42 lines of old phone Me styles removed). I did not read these in detail.

## 4) What changed
- PR #75 `8439a6b`: room redesign, C.L.O.S.E.T. flies, Clash opens after Chapter I (voting open to all), live camera mirror, tap-to-enlarge. Python-share waiver given for this PR.
- PR #77 `6fb3de6`: a waiting player sees the empty-Clash mirror wall; "Your look is on the runway." is a small side card
  (thumbnail, progress, countdown, Invite a challenger). "Nothing to judge yet." is replaced by the **Hall of Mirrors**
  (top 5 ranked looks, rows open the look, "See all" opens the Leaderboard). No ranked looks: the old words show. "Every clash judged" unchanged.
- PR #78 `b15e5d9`: the snapshot is flipped like the preview. This also flips the saved Today's fit and entry photos (text on clothes reads backwards).
- Memory and rules: `AGENTS.md` for other AI tools, memory `handoff-format.md` and `python-floor-waived-room-redesign.md`.

## 5) What was tried but failed
- `supabase db push --remote --yes` was blocked by the permission classifier (a production write the owner had not named); the owner ran it themselves.
- `git add ui-redesign/...` failed: the folder is gitignored, so the waiting-state screenshots stay local only.
- `git checkout main` was blocked by the other session's uncommitted edits; I worked on the current branch and committed only my files by path.
- `playwright` is not in the project's `node_modules`; headless checks use `playwright-core` from the npx cache
  (`~/.npm/_npx/9833c18b2d85bc59/node_modules/playwright-core/index.mjs`).
- Headless check first missed the clash entry button: it is `[data-action="enter-challenge"]`, not `data-modal`. Demo seeds that work: `?seed=waiting&aura=600` (waiting), `?seed=1&aura=600` (open clashes).
- The plan's first side card reused the full look card and was too large; replaced with a plain 60px thumbnail.

## 6) What comes next
Owner:
- Generate the Chapter III images before Higgsfield unlimited ends (6 Dec 5:48pm GMT+8); 3 of 30 saved (`lessons/CHAPTER_3_IMAGE_PROMPTS.md`).
- Change the account password typed into chat on 2026-12-04.
- Pick the robot (3D shader, 2D, `?closet=glb`); approve the three Me card texts; OK the phone Wardrobe showing whole photos; try the card flip, robot and mirror on a real iPhone.
- Say where "Take a lesson" goes now that the Hall of Mirrors replaced it; say if `GEMINI.md`, `.cursorrules` and Copilot pointer files are wanted; say when to start the curtain transition.
- Say whether the other session's level-up and cabinet work is still running.
Agent:
- Commit `AGENTS.md` and `HANDOFF.md` when asked.
- Chapter III lesson text and wiring (after images); couture palette PR; Style Academy P1C onward.
- Home next-move card for a due exam; Today's fit sheet still offers "Day N+1" after a lesson keeps the day; desktop Clash vs mockups (side rail, clothes rack, fonts, Vote buttons, padlock).

---

# HANDOFF: 2026-12-06, vote from day one, enter after Chapter I (built, uncommitted)

This section is newer than everything below. Plan: `~/.claude/plans/participate-in-clash-after-breezy-church-of-03eadf46-f2d1-4dcc-ae98-d33b16aa04e5.md`.

- [x] Part 1 (rules): voting open to all; entry and creation need Chapter I (exam, placement, or grandfathered).
      Migration `20261206120000_clash_after_chapter_one.sql` is **not pushed**; push it before merging (the server
      selects `clash_grandfathered`). Locked card is a sheet; finishing Chapter I opens the reward sheet (live app;
      the demo's lesson path does not show it). `aura_create_duel` also checks Chapter I, since players can call it.
      773 tests pass, 1 known Chapter III failure; build ok. Headless Chrome demo at 1400 and 390: level 0 votes,
      entry and entry links show the card, no page errors (run before the last SQL and unlock-sheet edits).
- [x] Committed locally as `cab1526` (whole room redesign plus Part 1; not pushed). Left out: HANDOFF.md, prompt
      sheets, `video/`, `_to_delete/`, `messy_to_clean/`, `graphify-out/`.
- [x] Part 3 (landscape) dropped by owner 2026-12-06: the game stays portrait. Landscape code removed, never committed.
- [x] Tap a look once to enlarge it (a double tap still picks), `src/app.js` `doubleTap`.
- [x] Part 2 (live mirror), committed `acab852`: `src/lib/liveMirror.js`, camera header `camera=(self)` (checked on
      `npm start`), mirror in the empty and "all judged" Clash states, snapshot attaches to entry and Today's fit.
      Headless fake-camera test at 1400 and 390 passed. Not tried: a real camera or phone.
- [x] Migration tested on a throwaway Postgres with stub tables (21 checks: backfill, daily limit, duel gate,
      privileges). Python share 47.89% on the committed tree.
- Production profiles (read-only 12-06): RLS on, UPDATE policy is for `authenticated` only and that role has no
  UPDATE privilege, so players cannot set `clash_grandfathered`.
- Python share by local count: 47.95%, under the 48% floor (waived for this work).
- [ ] Part 2: live camera mirror with snap (`security.py` must allow `camera=(self)`).
- [ ] Part 3: landscape phones and a skippable "Turn your phone" screen; build on the media blocks at the end of
      `clash.css`; show the owner landscape Clash first.
- Not tested: real account, real database migration, a physical phone.

---

# HANDOFF: 2026-12-06 early, Clash comment step on the wall (uncommitted; session clash-comment-step-wall-layout)

- After a vote (real and tutorial): picked look in the brass mirror on the left, "Why ...?", tags, box, Send/Skip on the right, on the wall; no dark card.
- Owner: phones are landscape everywhere. This step has landscape-phone and upright-fallback blocks at the end of `src/clash.css`; build app-wide landscape on them (session clash-voting-landscape-mirror).
- Files: `views/battle.js` (`is-comment` on the arena), `clash.css`, `game.css`, `battle.css` (Skip selector; dead kbd and VS hairline styles removed), `lib/coachGuide.js` (`spotFor`: guide stays off Send and the tab bar).
- Checked headless demo, real and tutorial, 1024/1280/1400/1920 wide, 667x375, 844x390, 932x430, 390x844. Build ok; 772 pass, 1 known chapter-3 failure.
- Python share 48.001% by local count: almost no margin, recount before committing.
- Not checked: real account, physical phone, screen reader. Upright phone in the tutorial scrolls (mirror top off screen).
- Backup: `_to_delete/pre-comment-wall/`.

---

# HANDOFF: 2026-12-06 03:30, ALL SESSIONS recap (everything since 12-05 on `feature/room-redesign`)

Read this first; the older sections below hold the detail. Where they disagree, this section is newer.

## 1) GOALS
1. **Ship the room redesign** (Learn, Clash, Wardrobe, Me on desktop and phone, gold seal, tags, colours, Me card flip).
2. **C.L.O.S.E.T.:** flies instead of hanging; keeps his camp "evil gay stylist" character; compare the shader (default),
   the 2D art and the Blender 3D model; owner picks.
3. **New Clash rule (owner, 12-05 night):** Clash opens after **finishing Chapter I**, not at level 1. Players can still
   open the Clash tab and see the **locked page in the mockup design**.
4. **Easier tutorial and clash entry:** screen not blacked out; add a piece and search from the entry sheet.
5. **Chapter III "The Textile Mill":** images from the owner, then lesson text and wiring.
6. **Later:** curtain transition (`ui-redesign/CURTAIN_PROMPT.md`, owner will say), couture palette PR, Style Academy
   P1C onward.

## 2) STEPS

### Repo state
- [ ] **Nothing since `978ca6e` is committed.** The branch is not on the remote: 4 local commits ahead of `origin/main`
      (`2abd813` exam gate, a game rule change; `5430d99`; `47e259b`; `978ca6e`) plus about 70 changed or new paths.
- [x] Tests 761 pass, 1 known failure: `test_the_real_chapters_build_cleanly` (`lessons/src/chapter-3` has photos but no
      lesson content yet). It goes away when Chapter III is written. Build ok (run 12-06 00:0x).
- [ ] **Python share is about 48.0% by a local byte count, right at the floor.** Check before committing (the owner
      waived the floor for the 3D rig work only).

### Done, uncommitted
- [x] Desktop fixes, C.L.O.S.E.T. popup, phone UI and gold seal, Clash art (`src/clash.css`), tags, mockup colours,
      Me card flip, phone sizing.
- [x] C.L.O.S.E.T. flies (3D shader, SVG fallback, popup, clash stage, tutorial).
- [x] C.L.O.S.E.T. 2D art: the owner generated it; wired through `scripts/closet2d_assets.py`, `public/closet2d/`,
      `src/lib/closet2d.js` (details in the next section).
- [x] C.L.O.S.E.T. Blender 3D model behind `?closet=glb`, tentacle arms, motion, collar and jacket polish.
- [x] Clash entry sheet: search, category chips, "Add a piece" (rack kept).
- [x] Tutorial, from the other session's notes (not re-checked here): it no longer locks the page (only level-locked
      sections stay shut), tapping C.L.O.S.E.T. gets a line, curtain layer in front, Wardrobe holds still while the grid
      scrolls. This replaces the "veil still blocks taps" note further down.
- [x] Web icon (`public/favicon.png`, `public/apple-touch-icon.png`).
- [x] Locked Clash page matched closer to the mockups (12-06): desktop knobs and smaller padlock higher up, taller
      card with larger text; phone board higher and slimmer, larger card text (end of `src/clash.css`). Headless demo,
      level 0: Go to Learn works at 1024x768, 1280x650, 1400x791, 1920x1080, 360, 390, 430 (phone sizes re-run after the
      last tweak). Copy of the old file: session scratchpad only.
      Still different: board says "Fit Clash" (owner approved), no neighbouring rail and clothes rack at the desktop
      edges, wall and padlock tones.

### Next: Clash after Chapter I (planned, NOT built, waiting for "go")
Plan: `docs/superpowers/plans/2026-12-05-clash-after-chapter-1.md`.
- Owner decided: Chapter I (or a passed placement check) opens Clash; **no daily lesson limit in Chapter I**; creating
  a clash stays level 2 (500 AURA); **existing players keep Clash** (4 accounts, 105-175 AURA, none past the exam,
  read-only check 12-05). This replaces the earlier "level 2 at 130" idea.
- [ ] Owner: approve the new wording (table in the plan, now including the tab badge "L1" -> "Ch I") and two
      defaults: creating also needs Clash open; the tutorial's vote and enter steps wait for Clash.
- [ ] Then build (database, server, browser and demo). **Ask before `supabase db push`; push before merging.**

### Waiting on the owner
- [ ] Say "go" (or changes) on the Clash plan.
- [ ] Pick the robot: 3D shader (default), 2D, or `?closet=glb`; 2D guide for everyone in lessons or only without WebGL.
- [ ] Approve the three Me card texts; try the card flip and the robot on a real iPhone; OK the phone Wardrobe showing
      whole photos.
- [ ] **Chapter III images: 3 of 30 saved** (`lessons/CHAPTER_3_IMAGE_PROMPTS.md`). **Higgsfield unlimited ends today,
      6 Dec 5:48pm (GMT+8).** The owner generates; never generate for them.
- [ ] Say whether to commit, push and open a PR (stop before merging).
- [ ] Change the account password typed into chat on 2026-12-04.

### Not tested
Real account (including wardrobe signed URLs and saving a piece from the entry sheet), physical phone, screen reader.

### Running locally
`VITE_DEMO=1 npx vite --port 5250 --strictPort` (`?seed=1&aura=0` locked, `?seed=1&aura=600` open, `?seed=new`).
Browser checks run headless. Several sessions share this folder: use targeted edits.

### Standing rules
- No commit, push, merge, deploy, `supabase db push` or production write without asking; production queries `--read-only`.
- Ask before new `stylist.py` lines and lesson or practice images. Higgsfield: write prompts only.
- Never commit `higgsfield/`, `messy_to_clean/`, `graphify-out/graph.html`, `_to_delete/`, `.claude/`, `Claude outputs/`
  or env files.
- `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `AURA_JOB_SECRET` never get a `VITE_` prefix.

---

# HANDOFF: 2026-12-05 night, C.L.O.S.E.T. 2D art wired (uncommitted)

- Assets: `uv run --with pillow --with numpy --with imageio-ffmpeg scripts/closet2d_assets.py` builds `public/closet2d/` (32 files).
- Module `src/lib/closet2d.js`; `createGuide({ drawn, gasp })` in `coachGuide.js`. 2D guide only without WebGL;
  add `drawn: true` in `coachLesson` to use it for lessons for everyone (owner's call).
- 761 tests pass, 1 known failure (empty chapter-3 photos). Build ok. Headless Chromium and WebKit; no real iPhone.

---

# HANDOFF: 2026-12-05 evening, tags, mockup colours, Me card flip, phone sizing (session aura-fit-clash-77)

Brief: `ui-redesign/TAGS_COLOR_FLIP_PROMPT.md`, then the owner asked for phone display and sizes to follow
`ui-redesign/mockups/phone/`. **All uncommitted on `feature/room-redesign`. No commit, push or deploy until the owner says.
No curtain transition yet.** The robot session (closet-robot-2d) edits the same folder: use targeted edits.

## C.L.O.S.E.T. from the Blender model (2026-12-05, uncommitted, waiting for owner approval)

- `?closet=glb` draws him from `public/closet3d/closet.glb` with three.js; `?closet=shader` goes back (remembered in localStorage `aura.closet`). The shader is still the default.
- Files: `src/lib/closetGlb.js` (new), a small hook in `src/lib/closet3d.js`, `scripts/closet3d_blender.py` (rebuilds and copies the model), `three` in package.json. Pre-change copies: `_to_delete/pre-glb-backup/`.
- With the flag (2026-12-05 late): both arms are segmented "Doctor Octopus" tentacles with a thumb and three fingers; the guide points with his own left arm, body and arm rendered in one scene (`model.guide` in closetGlb.js, canvas `.coach-solid`). Motion: springs on the arm curve, arc fly-in, wind-up before the reach, head shake on a wrong tap, swinging hanger. Without the flag nothing changed (shader robot, SVG arm).
- Model: arms are grown in the browser; the Blender script builds hands, shoulder sockets and bakes contact shading into vertex colours (Blender's idle.png render therefore has no arms).
- Pre-change copies: `_to_delete/pre-tentacle-backup/`; after arms, before motion: `_to_delete/after-phase1/`.
- Cost with the flag only: 1.9 MB model + 635 KB script, uncompressed from our server. Default users fetch neither.
- If approved: stop creating the shader's WebGL context when the model is in use (two contexts today), consider compression, try on a real iPhone.

## Done
- Tags: `scripts/room_assets.py` builds `public/room/tag-{ivory,gold,burgundy,ring}.webp`, `tag-{ivory,gold}-short`
  (phone) and `tag-wide-{body,tab}`; `chain.webp` removed; title board and floor regraded.
- Colour: tokens in the room block of `src/tokens.css`; hard-coded creams and greys moved to tokens (styles,
  explore, room, profile, clash, arena, game css). Lesson art plates stay off-white.
- Me flip: `flipCard`/`unflipCards`/`EXPLAIN` in `src/views/profile.js`, `flip-card` action and Escape in
  `src/app.js`, styles in `profile.css`. Replaces the hover and press-and-hold hint. Status message for screen readers.
- Phone: Learn two columns of short tags with a wide exam board; Me two cards plus a leather streak panel; Clash
  and locked Clash resized; Wardrobe compact (`phone.css`, `clash.css`).
- Also fixed: "Create a clash" was nearly invisible on desktop.

## Waiting on the owner
1. Approve the three card texts (`EXPLAIN`):
   - AURA Meter: "Your lifetime AURA from lessons, mirror fits, votes, entries and wins. It is never spent. The bar fills toward your next level."
   - Daily Streak: "A new lesson, a passed exam or a mirror fit keeps the day and pays 5 AURA × your streak day, up to 35. Miss a whole day (UTC) and it drops to 0."
   - Best Look Rating: "The highest rating among your looks. Each starts at 1000 and a won vote takes points from the other look, more when the other look is rated higher. Ranked after 5 matches."
2. Phone Wardrobe now shows the whole photo (`contain`), not crop-to-fill; check with real pieces.
3. Try the card flip on an iPhone (Safari untested).
4. Optional: remove (x) on a Wardrobe card deletes without confirm (existing behaviour); 360x740 needs a short
   scroll on Learn and Wardrobe; fonts, Vote buttons and padlock still differ from the mockups.

## Checks and notes
- Last run of mine: build ok, 761 pass, 1 fails (`test_the_real_chapters_build_cleanly`: `lessons/src/chapter-3/`
  holds only an empty `photos/`; not from this work, do not delete).
- Headless screenshots in `ui-redesign/screenshots-tags/` (`compare-phone-*.png`). They predate the robot session's
  last edits (app.js, closet.js, wardrobe.js, state.js, closet.css, game.css, coachVeil.js): recheck before commit.
- Backup from before this work: `_to_delete/pre-tags-backup/`.

---

# HANDOFF: 2026-12-05 night (bright tutorial; add + search in the clash entry sheet; uncommitted)

- [x] Tutorial veil is clear (`game.css`); taps outside the lit target are still blocked and make him point and frown.
- [x] Entry sheet: search box, category chips, "Add a piece" (returns to the sheet, rack kept), also on an empty wardrobe.
      `views/closet.js`, `closet.css`, `app.js`, `state.js`, `views/wardrobe.js` (exports).
- [x] Headless 1400 and 390 in demo: filter, search, hang while filtered, Add then close, veil blocks. Build ok.
- [ ] **Not tested:** saving a piece from the sheet (the demo can't save), real account, physical phone.
- [x] Web icon: `public/favicon.png`, `public/apple-touch-icon.png` (index.html, landing.py, app.js notification).

---

# HANDOFF: 2026-12-05 evening (C.L.O.S.E.T. flies, built and uncommitted; 2D art is the owner's to generate)

**Owner rule (17:40ish):** "if you need to use higgsfield give me the prompt. dont make anything that you dont have
yourself." Do not generate on Higgsfield. Prompts: `ui-redesign/CLOSET_2D_PROMPTS.md`. **Unlimited ends 6 Dec 5:48pm (GMT+8).**
Already sent before the rule: green idle test (`aba9ac9c`, saved as `ui-redesign/assets/closet2d/green/idle.png`) and a
queued `hello` clip (`83e76081`). Use them only if the owner says so.

- [x] Both robots fly: hook and hanging rails gone (3D shader, SVG fallback, popup, clash stage, tutorial); glow, shadow,
      3s bob, fly-in from lower right, drag drifts, sulk then rise out. Files: `closet.css`, `closet3d.js`, `lib/closet.js`,
      `coachGuide.js`, `closetDay.js`, `game.css`. 762 tests, build ok. Headless: popup 1400 and 390, clash stage and tutorial arm at 1024.
- [x] Layout check (copy of `webcheck.js` with the served `state.js` URL, reduced motion, 921/1024/1280/1400/390): only
      failure is "lamps: only 19px showing" on the four desktop sizes, which `aura-fit-clash-77` says is by design.
- [ ] Not checked by eye: drag, poke, offended, reduced-motion tutorial.
- Note (from `aura-fit-clash-77`): `test_the_real_chapters_build_cleanly` now fails because `lessons/src/chapter-3` holds
  only an empty `photos/` folder. Not from the robot work.
- [ ] Owner: generate the art from the prompts into `ui-redesign/assets/closet2d/green/`.
- [ ] Then: `scripts/closet_frames.py`, `src/lib/closet2d.js` (`?closet=2d`), plug-in, `ui-redesign/CLOSET_2D_ART.md`.

---

# HANDOFF: 2026-12-05 (next: C.L.O.S.E.T. flies, 2D version animated on Higgsfield. Planned, waiting for "go")

**Deadline: Higgsfield unlimited expires 6 Dec 2026, 5:48pm (GMT+8). Generate first.** Credits are 1.06: every call
uses `use_unlim: true`; if unlimited is refused, stop and tell the owner.

## 1) Goals
- C.L.O.S.E.T. stops hanging: glow hover, for both the 3D and 2D robot.
- A 2D `<closet-2d>` whose stills and animations come from Higgsfield, to compare with 3D. 3D stays default.
- Master drawing: `~/Downloads/Keep-the-robot-exactly-identical-includ.png` (hand on chest, gold hanger, no hook).
  Keep its glossy look.

**Expressions already exist** (owner's Higgsfield, 4 Dec), downloaded to `ui-redesign/assets/closet2d/expressions/`,
mapped in `ui-redesign/assets/closet2d/expressions-by-mood.png`. This replaces most of the "Stills" step below.
- With brow: idle `10463e6c`, scanning `b0588c71`, mismatch `530d6b24`, retake/sulking `dc0ab44e`.
- No brow yet: approving `62e5de09`, proud `cfa8db79`, curious `51ecc140`, judging `fdb905dd`, pointing `931a8f3b`.
- Missing: hello (wave), blink (eye shut, hand on chest), reach (chest arm removed).

**Personality (owner):** C.L.O.S.E.T. keeps his "evil gay stylist" character: camp, catty, theatrical. Every pose
and clip should read that way: side-eye, slow blink, arched brow, limp-wrist flick, pearl clutch, chef's kiss,
dramatic hand over face. He judges the outfit, never the person. No new spoken lines without asking.
Add to every clip prompt: "He is a theatrical, catty fashion stylist: slow, precise, dramatic, never cute or bouncy."

### How he acts, mood by mood
Livelier means more theatrical, never cuter: slow, precise movement, then one sharp dramatic gesture.

| Mood | How he plays it | Motion in code | Art / clip |
|---|---|---|---|
| idle | slow unimpressed blink, odd side-eye | ~3s, 5px bob | blink clip (new) |
| hello (arrival) | lazy limp-wrist wave, as if you kept him waiting | flies in, slight tilt | wave clip (new), hanger swings |
| curious (ready) | one brow arches, looks you up and down | sideways lean, eye follows pointer | wider eye, brow raised one side |
| approving (verified) | grudging chef's kiss, then the OK ring | two slow nods, one gold sparkle | clip: OK ring flicks up, eye ring pulses once |
| proud (after) | chin up, eyes half shut, hand on chest: "I did that" | rises a little | happy curved eye, chest out |
| shocked (mismatch) | pearl clutch and recoil, eye blown wide | jumps back, short shake | clip: arms flare, hanger flies up |
| scanning | red beam sweeps the outfit slowly, head to toe | beam sweep | existing laser still |
| judging (retake) | narrowed side-eye, finger wag | slow lean in | eyelid lowers, hanger tap |
| sulking (sent off) | hand over face, turns a shoulder to you | droops, turns away, rises out | existing hand-over-face still |

### Making the expressions livelier
1. **Motion in code, every mood:** tilts, nods, recoil, lean, the brow moving on its own layer, glow shadow reacting,
   eye following the pointer. No generation needed.
2. **Clips only where real movement matters:** hello, shocked, approving, plus blink. Pilot hello and shocked first
   and let the owner judge the personality before the rest.
3. **Bolder stills if a mood still reads flat** (free while unlimited lasts).

Rules: reactions play once, under 1s, and end on the idle pose; only the bob and blink repeat. Reduced motion shows
still poses. Clips may drift off-model: reroll, or fall back to the still with code motion.

## 2) Steps (do not start until the owner says "go")
- [ ] Upload the master only. With GPT Image 2.6 make a transparent master and a flat `#00FF00` master: same square
      canvas, scale and position.
- [ ] Stills (transparent, edits of the master): idle, blink, hello, curious, approving, proud, shocked, scanning,
      judging, sulking, reach (chest arm removed, for the tutorial's drawn arm). Prompt: "Keep this robot exactly
      identical: same design, materials, lighting, size and position in the frame. Change only: <pose>."
- [ ] Clips (Seedance, start and end frame = green master, no audio). Pilot `hello` and `shocked` first. Prompt: "Keep the robot
      exactly identical. Locked camera, flat solid #00FF00 background, no shadow, no new objects. He stays centred
      and the same size. <action> in one precise, dramatic beat, then returns exactly to the first pose. He is a theatrical, catty fashion
      stylist: never cute or bouncy."
  - blink: slow, unimpressed blink
  - hello (arrival): lifts the chest hand into a lazy limp-wrist wave
  - curious (ready): one brow arches, eye looks the viewer up and down
  - approving (verified): grudging chef's kiss, then an OK ring, one brow lifts
  - proud (after): hand back on chest, chin up, eyelid half lowers
  - shocked (mismatch): pearl clutch and recoil, eye blown wide, hanger jolts
  - scanning: eye sweeps slowly down and up
  - judging (retake): narrowed side-eye, one finger wag
  - sulking (sent off): hand over face, turns a shoulder away
- [ ] `scripts/closet_frames.py` (cv2, numpy, PIL from server/.venv; no ffmpeg): about 15 frames per clip, green key
      with despill, one crop box, WebP sprite sheets (400px frames, under 400KB) in `public/room/closet2d/`.
      Sources in `ui-redesign/assets/closet2d/`.
- [ ] `src/lib/closet2d.js`: same interface as `<closet-3d>` (mood, reach, data-who, shoulder(), gaze,
      closet-offended, poke, drag), canvas frames, no WebGL. `?closet=2d` remembered. Plug into `views/closet.js`
      bot(), `coachGuide.js`, `closetDay.js` selectors.
- [ ] Fly, both robots: remove hanging rails in `closet.css` (keep `.closet-rail`, the clothes rack), remove the
      hook in the `closet3d.js` shader and the SVG fallback, fly-in instead of `closet-drop`/`enter()`, drag drifts.
- [ ] Tell `aura-fit-clash-77` which closet files will be edited first. Rewrite `ui-redesign/CLOSET_2D_ART.md`.

### UI/UX decisions (robot only, not the full design audit)
- Still warm glow and soft shadow; shadow tightens as he dips.
- Arrive: short arc from lower right, ~600ms, no bounce. Leave: sulk, rise out, 300ms.
- Idle: ~3s, 5px bob and an occasional blink; nothing else loops.
- Reactions under 1s, once, ending on the idle pose (see "How he acts"). Poke tips him; drag drifts and glides home; 3 pokes offend.
- Reduced motion: stills only, no bob, flight or clips; lines still shown.

### Checks
Headless only. Contact sheet of all stills and frames for owner approval; popup, clash entry, tutorial with 2D beside
3D at 1024x768, 1400x791, 390px; poke/offended/sulk/Escape/voice; `.playwright-mcp/webcheck.js`; `npm test`; build;
Python share >= 48%; `graphify update .`. No SQL/API/game-logic changes, no new lines, no commit or push unless asked.

Full plan: `~/.claude/plans/peppy-skipping-rainbow-of-df3b7a81-84bc-4685-8907-31d57f764d1c.md`

---

# HANDOFF: 2026-12-05 pm (Clash art applied on desktop and phone, uncommitted on feature/room-redesign)

- New `src/clash.css` owns Clash on all widths; `battle.js` (mirror spans, locked scene), `state.js` (Battle always opens), `app.js` (import, desktop locked Clash tab), old phone Clash CSS removed from `phone.css`, `scripts/room_assets.py` + six new `public/room` images, `clash-locked.webp` removed.
- 762 tests, build ok; headless demo checks at 1280x640, 1400x791, 1024x768, 390, 360. Screenshots in `.playwright-mcp/clashart/`.
- Open: called C.L.O.S.E.T. popup covers part of a look at 1024x768 and the Vote buttons at 390px (dismissible). Curtain transition (`ui-redesign/CURTAIN_PROMPT.md`) not started, owner will say.
- Not checked: real account, physical phone, screen reader. Don't commit without being asked; use explicit paths (web-fix work shares the tree).

---

# HANDOFF: 2026-12-05 (desktop fixes + C.L.O.S.E.T. popup built, uncommitted on feature/room-redesign)

## 1) Goals
- Follow `ui-redesign/WEB_FIX_AND_CLOSET_2D_PROMPT.md` (plan: `docs/superpowers/plans/2026-12-05-web-fix-closet-2d.md`).
- Clash page work belongs to session `aura-fit-clash-77` (new "apply Clash art" brief). Don't edit Clash layout here.
- Build the 2D robot only after the owner's art is in `ui-redesign/assets/closet2d/`.

## 2) Steps
- [x] Phone + gold seal committed locally: 978ca6e (not pushed).
- [x] Popup: bottom-right robot on a brass rail, ivory bubble and result card, speaker icon button.
- [x] Pages: Learn tags fit from 921px; wardrobe crops to fill (`src/lib/fit.js` shows real cut-outs whole);
      Me curtain on the left, tighter top on short windows; lamps lower (not Clash); sidebar "Level".
- [x] Headless check (`.playwright-mcp/webcheck.js`) green at 921, 1024, 1280, 1400, 390; 762 tests; build ok.
- [x] Art list: `ui-redesign/CLOSET_2D_ART.md`.
- [ ] Owner: look it over, decide on commit; check wardrobe crop with a real account (signed URLs untested).
- [ ] Owner: generate the 2D art (dark visor vs the poster's brass brow).
- [ ] Then C2: `<closet-2d>`, `?closet=2d`, side-by-side.

---

# HANDOFF: 2026-12-05 (phone UI and gold seal built and checked in demo, uncommitted on feature/room-redesign)

## 1) GOALS
1. **Phone display UI** (920px and narrower): Learn, Clash, Wardrobe and Me match `ui-redesign/mockups/phone/`. Briefs: `ui-redesign/PHONE_UI_PROMPT.md`, `ui-redesign/STREAK_SEAL_PROMPT.md`.
2. **Gold wax seal** on phone and desktop. This is the only desktop change.
3. No SQL, API, level-gate or game-logic changes for the phone work.
4. **Then:** ship the room redesign (commits, push and PR only when the owner asks).
5. **Later:** couture palette PR; Style Academy P1C → P2 → P3 → P4+ (Chapters III+ need approved content first).

## 2) STEPS

### Where the code is
- Main folder, branch `feature/room-redesign`. Local commits, **not pushed**: `2abd813` (a chapter opens only after the previous exam is passed), `5430d99` (room redesign), `47e259b` (merge of `main` with PR #74). 762 tests and build passed on that merge.
- **Uncommitted:** the phone and seal work: `scripts/room_assets.py`, new `src/phone.css`, `src/app.js`, `src/arena.css`, `src/lib/seal.js`, `src/lib/swing.js`, `src/room.css`, `src/state.js`, `src/views/{battle,modals,profile}.js`, `public/room/{chain,seal-gold,tag-gold,tag-ivory}.webp`.
- `public/favicon.svg` and `public/aura-logo.svg` were changed before this work; not part of it.

### Owner approved ("go", plan in `docs/superpowers/plans/2026-12-05-phone-ui.md`)
- Practice button in the phone streak panel only when there are mistakes; the two today pips are dropped on phones.
- The locked Clash board says "Fit Clash".
- Wardrobe: ordinary photos cropped to fill, cut-outs shown whole.

### Progress
- [x] Merge `main`; phone art in `public/room/`; gold seal (states, ~620ms stamp, none with reduced motion, hover and focus shine, "100" fits).
- [x] Phone frame, Learn, Clash (with the below-level-1 locked scene), Wardrobe and Me built and looked at in demo screenshots.
- [x] Demo checks: 360/390/430 at level 0 and level 2 with no sideways scroll or page errors; Vote records a pick; shared invite opens its clash below level 1; tutorial points at lesson 1, Add a piece, the Clash tab and the seal; a new player on the locked Clash page is sent to Learn; keyboard focus visible; tap targets 44px; clash search works.
- [x] Desktop matches the last commit pixel for pixel except the sidebar seal (1280 and 1400, new player, level 0, level 2). Below level 1 the desktop Clash entry still only shows "Reach level 1".
- [x] Clash data: the app loads one `/state` call for every page, so the locked scene fetches nothing extra.
- [x] 762 tests pass, build ok, Python 50.8% (local count), graph updated.
- [ ] Not checked: real account, physical phone, screen reader. Demo photos are placeholders.
- [ ] `DESIGN.md` not changed (it describes the landing page).
- [ ] **Owner:** look at it, then say whether to commit.

### Still open (outside this plan)
- [ ] The home next-move card does not suggest a due exam.
- [ ] Desktop Clash is not redesigned.
- [ ] **Owner: change the account password** typed into chat on 2026-12-04.

### Running locally
- Redesign demo: `VITE_DEMO=1 npx vite --port 5250 --strictPort` (`?seed=1&aura=600`, `?seed=new`).
- Older closet servers may still be on :8000 and :5173.
- Browser checks run headless (no windows): the owner disliked the visible tabs.

### Standing rules
- Don't commit, push, merge, deploy, `supabase db push` or write to production without asking. Production queries with `--read-only`.
- Minimum Python share is **48%** (the phone briefs still say 50%).
- Never commit `higgsfield/`, `messy_to_clean/`, `graphify-out/graph.html`, `_to_delete/`, `.claude/`, `Claude outputs/` or env files.

---

# HANDOFF: 2026-12-05 00:50 (room fixes after owner review, uncommitted on feature/room-redesign)

## 1) STEPS
- [x] Floor drawn in front of the page (`.room-front`; off on Clash and in lessons); long pages rise from behind it.
- [x] Lamps moved up to peek from the top edge, soft glow; on Learn they start right of the curtain.
- [x] Learn fits above the floor at 1400x791, 1280x640 and 395x700; narrow screens use one swipe rail.
- [x] Ring now sits in the tag's eyelet. Tags swing (`src/lib/swing.js`): mouse sweep, rail swipe, tap, focus; none with reduced motion.
- [x] Chapters after the one being studied are hidden (view only). 750 tests, build ok.
- [ ] Owner: generate art from `ui-redesign/TAG_PROMPTS.md`, save into `ui-redesign/assets/`; then wire through `scripts/room_assets.py`.
- [x] Owner decided: the exam must be passed before the next chapter. Done in `lessons.school_progress` (`open`), the lesson route (403 "Pass the last chapter's exam first."), demo and view; done lessons stay replayable. Game rule change inside the redesign branch.
- [ ] The home next-move card does not yet suggest a due exam.
- [ ] Owner decides: phone Learn as swipe rail (built) or the mockup's chained 2-column grid.
- [ ] Still different from the mockups: Clash not built; phone top bar and no phone curtain; wardrobe photo framing and side decorations; Me board overlaps the curtain on desktop, no badges.
- Only `impeccable` was run from the full design-skill pass.
- [x] Day-one level 1 is shipped: PR #73 merged as `86512fe` (by session `aura-fit-clash-77`), Render deploy success, health 200. Its steps in older sections are done.
- [ ] `main` now has `86512fe`; bringing it into this branch will likely conflict in `src/lib/demoStore.js`.
- [x] PRs #70 and #71 merged to `main` (`3a11ae2`, by session `aura-fit-clash-77`).
- [x] C.L.O.S.E.T. shipped: `closet_wears` migration in prod, PR #74 merged (`f83dc7f`) and deployed (by `aura-fit-clash-77`). Closet steps in older sections are done.
- [ ] Bring `main` into `feature/room-redesign`.
- [ ] Phone UI plan awaiting owner OK: `docs/superpowers/plans/2026-12-05-phone-ui.md`.

## 2) GOALS
Match the mockups page by page (Learn first, then Clash), ship day-one level 1, finish the C.L.O.S.E.T. robot.

---

# HANDOFF: 2026-12-05 (images live; day-one level 1 database change pushed, code not shipped yet)

## 1) STEPS

### Where the code is
| Branch | Where | State |
|---|---|---|
| `main` | GitHub | `205df81` (PR #72) |
| `feature/day1-level1` | `.claude/worktrees/day1` | off `main`, **uncommitted**, not pushed |
| `feature/closet-alive` | `.claude/worktrees/closet` | local only, **uncommitted** fixes |
| `feature/room-redesign` | main folder | **uncommitted** redesign and streak seal (next section) |
| `feature/ai-tidy-v2` (#70), `feature/closet-face` (#71) | GitHub | open |
| `feature/wire-images` | `.claude/worktrees/images` | merged; worktree can be removed |

### Images (done)
- [x] PR #72 merged as `205df81`; Render deploy success. 24 Chapter I photos and 12 practice looks match the committed files on the live site.
- [x] Live walk with the owner's account: I.3 plate and "Which coat fits?" load.
- [ ] Not seen live: a practice duel (Clash was locked), the other photo screens.

### Day-one level 1 (owner approved: +90 AURA with the first lesson, also for existing players)
- [x] Migration `supabase/migrations/20261204110000_first_lesson_bonus.sql`: `aura_grant_lesson` pays `starter:lesson` 90 with a first lesson; backfills players below level 1 who finished one.
- [x] Server, client, demo and tests updated (`rules.FIRST_LESSON_BONUS`).
- [x] 738 tests, build ok. Demo: first lesson gives 100 AURA, level 1, Wardrobe and Clash open, tutorial moves to the wardrobe piece; second lesson +10; replay 0.
- [x] Migration tested on a throwaway local Postgres (stub tables).
- [x] Dry run against production lists only this file. Live functions matched the repo; 4 profiles, all 4 qualify.
- [x] **Pushed to production 2026-12-05** (owner approved). Never push from the main folder: it would also push the closet migration.
- [x] Checked read-only: 4 `starter:lesson` rows; profiles 105, 105, 115, 140, all Stylist; function has the bonus; only service_role can execute; health ok.
- [ ] Then, asking each time: commit, push, PR, CI, merge, check the deploy by merge SHA.
- Note: a player who passes placement also gets the 90 with their first lesson.
- Note: the streak seal work also changes `demoLearn`; expect a conflict in `src/lib/demoStore.js`.

### C.L.O.S.E.T. (real backend test in progress)
- [x] `.claude/worktrees/closet/.env.local` set up; secret key checked read-only; `aura_wears` still missing.
- [x] App was left running: API :8000, web :5173 (from the closet worktree).
- [ ] **Owner:** sign in at localhost:5173, Wardrobe (now open: all accounts are level 1), robot, Dress me, "Wearing this". Expect "I can't remember outfits yet." until the table exists.
- [ ] Merge `main` (with `20261204110000`) into the closet branches **before** pushing `20261204120000_closet_wears.sql`, or the CLI refuses. Ask before that push.
- [ ] Commit the closet fixes. The uncommitted reduced-motion change in `src/lib/closet3d.js` is intentional (poke default, session aura-fit-clash-77, 2026-12-04: three pokes still show the line). Keep it.
- [ ] Merge #70 (merge commit, not squash), retarget #71 to `main`, merge, then a PR for `closet-alive`.

### Other
- [ ] **Owner: change the account password** that was typed into chat on 2026-12-04.
- [ ] Room redesign: Clash, DESIGN.md, a11y pass; bring in `main` and check the photo plates. Don't `git add .` in the main folder until it has the new `.gitignore`.
- [ ] Owner decides: wardrobe photos whole or cropped; C.L.O.S.E.T. art (`idle.png` first).
- [ ] `.webp` is served as a generic file type in production (fix is in the uncommitted redesign).

## 2) GOALS
1. **New players reach level 1 on day one:** ship the first-lesson bonus.
2. **C.L.O.S.E.T. robot working on the real backend:** wear history saved, branches shipped.
3. **Room redesign and streak seal:** one shared room for Learn, Clash, Wardrobe and Me.
4. **AI tidy v2 and the robot call button:** ship #70, then #71.
5. **Palette:** couture whole-app palette as its own PR (never show the Dior name, logo or shade names).
6. **Longer term (Style Academy):** P1C → P2 → P3 → P4+. Chapters III+ need approved content before images.

### Standing rules
- Minimum Python share on GitHub's language bar is **48%** (owner, 2026-12-05); older 50% notes are out of date.
- Commit or push only when asked. Ask before merging, deploying, `supabase db push`, any production write, new `stylist.py` lines, and lesson or practice images.
- Never commit `higgsfield/`, `messy_to_clean/`, `graphify-out/graph.html`, `_to_delete/`, `.claude/`, `Claude outputs/` or env files.
- Production queries always with `--read-only`.

---

# HANDOFF: 2026-12-04 pm (streak wax seal, uncommitted on feature/room-redesign)

- Brief `ui-redesign/STREAK_SEAL_PROMPT.md`, plan approved. New `src/lib/seal.js` (art, kept-today, stamp, shine); `.tab-star` is now `.tab-seal`; star CSS and `playStar` removed.
- Kept label is just "N day streak" (owner). Tutorial line: "Tap the seal."
- Demo only: `demoLearn` now pays the streak reward and marks today kept.
- 750 tests, build ok; demo checks at 390px, desktop, reduced motion, touch tap (L0 and L1), real demo mirror post, lesson 1 played through the UI (one stamp on the result screen, none on replay). Phone seal is 54px. Demo `?seed=new` no longer starts as already kept. Python about 51.4% by a local count. Not checked: real account, physical phone, screen reader.
- Open: after a lesson keeps the day, the Today's fit sheet still offers "Day N+1 · +AURA".

---

# HANDOFF: 2026-12-04 15:00 (full recap: C.L.O.S.E.T. tested in the demo; room redesign in progress)

## 1) GOALS
1. **C.L.O.S.E.T. robot, all functions working:** brief in `higgsfield/CLOSET_CLAUDE_CODE_PROMPT.md`. Demo is done; real backend and the wear-history table remain. Later: the owner's expression stills and idle video replace the drawn art.
2. **Room redesign:** one shared room for Learn, Clash, Wardrobe and Me (details in the next section).
3. **AI tidy v2 and the robot call button:** ship PR #70, then #71.
4. **Images:** put the owner's Higgsfield renders into Chapter I and the practice runway.
5. **Palette:** couture whole-app palette as its own PR (never show the Dior name, logo or shade names). Not rechecked against the room redesign.
6. **Longer term (Style Academy):** P1C → P2 → P3 → P4+.

## 2) STEPS

### Where the code is
| Branch | Where | State |
|---|---|---|
| `feature/ai-tidy-v2` (#70) | GitHub | open |
| `feature/closet-face` (#71, stacked on #70) | GitHub | open |
| `feature/closet-alive` | worktree `.claude/worktrees/closet` | 3 commits past #71's head, local only, plus **uncommitted** test-run fixes |
| `feature/room-redesign` | main folder | same commit as `closet-alive`, redesign **uncommitted** |

`higgsfield/CLOSET_CLAUDE_CODE_PROMPT.md` is out of date where it says the robot work is uncommitted on `feature/closet-face`.

### C.L.O.S.E.T. (done 2026-12-04)
- [x] 753 tests pass, build ok, 74 voice clips in `dist/voice/`.
- [x] Demo walk at 390px and desktop: panel, Dress me, Another, weather, Wearing this (panel and rack), rail entry, idle habits, doze and wake, poke, 3 pokes, drag, sulk, smug and dramatic, mismatch gasp, verified clap, tutorial hand, pointing on all five question types, hidden in lessons, exams and tutorial, voice after first tap, mute survives reload, reduced motion.
- [x] Fixed: lines with no recording requested a missing clip and logged a 404 (`src/lib/closetVoice.js`).
- [x] Added tests: 503 before the migration, exact 3-day mood limits, every fixed line has a clip.
- [x] `.gitignore` ignores `higgsfield/` (also added to `.git/info/exclude`, so every checkout is covered).
- [x] Production checked read-only: `aura_wears` and `aura_record_wear` don't exist; `20261204120000` is the only pending migration.
- [x] Python 52.55% on `closet-alive` with the fixes, counted as GitHub does (minified-looking files skipped).

### C.L.O.S.E.T. (to do)
1. [ ] **Owner:** create `.claude/worktrees/closet/.env.local` (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`).
2. [ ] Real backend (`npm run dev:api` + `npm run dev`; check ports are free). "Wearing this" must answer 503 "I can't remember outfits yet. Try again later." Signing in writes to production: **ask first**.
3. [ ] Show the migration, get a clear yes, `supabase db push`. Then verify read-only: RLS, read-own policy, grants, function grants and `security definer`, FK cascade on account erase.
4. [ ] Commit the fixes when asked (include `public/voice/`; not the worktree's `graphify-out/`), then bring them into `feature/room-redesign`. Expect a small `.gitignore` conflict.
5. [ ] Not checked: voice by ear, real location and weather, real account, real Gemini scan, physical phone, screen reader.

### Open questions for the owner
- ~~Reduced motion poke~~ Default chosen 2026-12-04, revert if unwanted: three pokes still show the offended line, no movement. In `closet3d.js`, uncommitted in the closet worktree; 753 tests, build and headless demo check at 390px ok. Voice not heard.
- Pointing arm crossing text: left as is until the owner has looked.
- His pointing arm sometimes crosses nearby text (e.g. part of the right answer's label). Adjust?
- **Desktop lesson ✕ is mostly covered by the top bar, on `main` too** (only its bottom edge clicks). Fix on a separate branch?
- `env.local` (no dot) is tracked and on `main`; it holds a publishable key only and the repo is private. Untrack and ignore it?

### Other work
1. [ ] Room redesign: see the next section.
2. [ ] **Ask before merging** #70 (merge commit, not squash), then retarget #71 to `main`.
3. [ ] **Owner:** regenerate `blazer-padded`, `oscars-02`, `street-02`, `street-03`, `runway-03` (prompts in `lessons/REDO_PROMPTS.md`); crop `oscars-03`; trim white edges on `wide-lug`, `wide-sandal`, `slim-loafer`.
4. [ ] Wire the images (separate branch): Chapter I photo support, practice manifest, `practice/README.md`, tests.
5. [ ] Owner art for C.L.O.S.E.T., `idle.png` first (see the am section).
6. [ ] Palette swatch boards, then P1C onward (older sections below).

### Standing rules
- Commit or push only when asked. Ask before merging, deploying, `supabase db push`, any production write, new `stylist.py` lines, and lesson/practice images.
- Never commit `higgsfield/`, `messy_to_clean/`, `graphify-out/graph.html`, `_to_delete/`, `.claude/`, `Claude outputs/` or env files.
- Always pass `--read-only` to production queries.

---

# HANDOFF: 2026-12-04 pm (room redesign: shared room, Learn, Wardrobe and Me built; Clash next)

- Branch chain: #70 → #71 → `feature/closet-alive` (local only; migration `20261204120000_closet_wears.sql` NOT pushed; voice clips in their own commit) → `feature/room-redesign` (**uncommitted**, checked out).
- Brief: `ui-redesign/CLAUDE_CODE_PROMPT.md` (originals gitignored). Approved plan: `docs/superpowers/plans/2026-12-04-room-redesign.md`. Mannequin loading screen: skipped.
- Done: `scripts/room_assets.py` → `public/room/`, `src/room.css`, `src/views/room.js`, tab slide, robot button, `.webp` MIME type, Learn as chapter rails, tutorial lesson step repointed. 750 tests, build ok; demo at 390px and desktop, L0 and L1+.
- Owner chose a swipeable lesson rail on phones (done). Wardrobe done: title board, search, sort, framed case, add tile; AI tag fix from #70 repeated here.
- Me done: name board (CSS leather), three cards on the rail, Weekly Style Diary (UTC week; older and second photos under "More fits"), Taste Match gone from the UI (server still counts it), "N to go" chip gone. Fixed: curtain classes collided with lesson `.is-right` (green line).
- Next: Clash, then DESIGN.md, full a11y pass. Python 52.1% (about 55 KB of non-Python room): delete the CSS each page replaces.
- Next after Clash: "Swinging tags" on Learn (added to the brief 14:04 on 12-04). It replaces the CSS tag-sway and hover rotation; must not block the phone swipe rail.
- Owner to decide: wardrobe photos are shown whole (all uploads are .webp) vs cropped to fill.
- Another session runs a demo server on port 5192 from its own worktree; use another port and kill by PID, never `pkill -f vite`.
- Not checked: real account, exam screen, Practice button with real misses, screen reader.
- Don't commit, push or merge unless asked.

---

# HANDOFF: 2026-12-04 am (C.L.O.S.E.T. call button + pointing hand)

## 1) GOALS
1. **C.L.O.S.E.T. as a character:** he appears for a job (clash entry, tutorial pointing, empty rack) and can be called from the top bar (owner chose this 2026-12-03/04). Later, swap the drawn SVG for the owner's expression stills and idle video.
2. **AI tidy v2:** ship PR #70.
3. **Images:** put the owner's Higgsfield renders into Chapter I and the practice runway.
4. **Longer term (Style Academy):** P1C → P2 → P3 → P4+. P1A, P1B and Chapter II photos are live (details in the older sections below).
5. **Palette:** couture whole-app palette as its own PR (owner picks between 2 swatch boards; never show the Dior name, logo or shade names).

## 2) STEPS
### Done since the last handoff
- [x] PR #68 C.L.O.S.E.T. entry (migration `20261203120000` pushed to prod) and PR #69 selfie check: merged and live.
- [x] PR #70 AI tidy v2: opened, CI green, mergeable. **Not merged.**
- [x] On `feature/closet-face` (stacked on #70, **uncommitted**):
  - new bot art with per-state eyelid and a full pose for an empty wardrobe (`src/lib/closet.js`, `src/closet.css`);
  - phone rack tags no longer collide;
  - tutorial arrow replaced by his pointing hand (`src/lib/coachVeil.js`, `src/game.css`);
  - top-bar call button and panel, hidden in lessons, exams and the tutorial (`src/views/closet.js`, `src/app.js`, `src/state.js`, `src/lib/ui.js`);
  - call lines, owner approved (`server/aura/stylist.py` → `src/lib/closetLines.json`, test added).
- [x] Checks: 737 tests pass, `npm run build` ok, demo browser check. **Not checked:** real account, screen reader, motion by eye, an exam, reduced motion on the tutorial hand.
- [x] 36 Higgsfield images downloaded: `lessons/src/chapter-1/photos/` (24) and `practice/renders/` (12). Prompts in `lessons/IMAGE_PROMPTS.md`.

### To do
1. [x] `feature/closet-face` committed; **PR #71** opened, stacked on #70 (`public/favicon.svg` left out). **Not merged.**
2. [x] **PR #70:** "AI" badge moved to bottom-left (86d41d6, pushed; checked in the demo at 390px). Still open: the AI/My photo choice is untested with a real key. **Ask before merging** #70, then #71 (retarget #71 to main). Merge #70 with a merge commit, **not a squash**, or #71 will conflict in `src/motion.css`.
   - CI is green on both (2026-12-04: 86d41d6 and c9b3ebe; runs started late because of a GitHub Actions incident).
3. [ ] **Owner:** regenerate `blazer-padded`, `oscars-02`, `street-02`, `street-03`, `runway-03`. Crop `oscars-03`; trim white edges on `wide-lug`, `wide-sandal`, `slim-loafer`.
4. [ ] **Wire the images** (separate branch): photo support for Chapter I in `server/aura/lessons.py` + `chapter.toml` (drawn chapters only emit SVG today); build the practice manifest (`python -m aura.practice build`); update `practice/README.md` (it says Adobe Firefly); tests and browser check.
5. [ ] **C.L.O.S.E.T. art (owner):** send `idle.png` first, to `~/Documents/matkul/final_i2p/closet/`; then ready, scanning, mismatch, retake, verified, point, `idle.mp4`. Stills go in `public/closet/` as WebP; video needs `ffmpeg` (not installed, ask first).
6. [ ] **Palette PR:** 2 swatch boards for the owner to pick.
7. [ ] **P1C onward:** see the older steps below.
8. [ ] Older follow-ups, not rechecked: prod `.webp` MIME type; calibration/placement walk with a prod test account (prod write, ask first).

### Standing rules
- Ask before any lesson/practice image or source, `supabase db push`, prod writes, merging or deploying. Commit or push only when asked.
- Never commit `graphify-out/graph.html`, `messy_to_clean/` (stock/watermarked photos) or `higgsfield/` (account-linked URLs).
- Commit messages end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

---

# HANDOFF: 2026-11-24 (Style Academy: P1A and Chapter II photos live; next is P1B)

## 1) GOALS
**Done: P1A, the lesson engine.** PR #64 merged as 4f08383. Migration 20261124160000 is pushed to prod (owner approved). Read-only prod check passed: aura_practice_votes has RLS on, the 3 functions are security definer with grants matching the migration, and the cap is in aura_grant_lesson. The first Render deploy FAILED: the Docker web stage lacked lessons/*.json. Fixed in #66 (78dcd08), and prod now serves the P1A bundle and the photos. No rewards were granted while old code ran against the new DB.
- Known and left alone: the tutorial coach veil blocks lessons after lesson 1 until Wardrobe is opened (pre-existing; P1B tutorial rework). Half and full hems look alike in the full figure.

**Done 2026-11-24: Chapter II photos (PR #65).** All 22 are in, and the colour exam is now the photo exam. Lessons 4 and 5 and c2-l5-q4-b were regenerated once. Still to do: practice looks and the Chapter I plates (prompt lists need owner approval first). Follow-up: prod serves .webp as application/octet-stream (pre-existing; images still render); add mimetypes.add_type('image/webp', '.webp') in main.py. Earlier plan was: **The owner generates them on Friday 2026-11-27** (Gemini app, or Higgsfield if its trial works over MCP; check credits first). The Chapter II prompts were given in chat 2026-11-24: one style block plus 22 prompts, and each B is made by editing its A. Files go in `lessons/src/chapter-2/photos/` (any format; the build crops to 3:4 900x1200 webp).
- The owner wants AI images for:
  - the Chapter II photo slots;
  - the practice looks;
  - the Chapter I art;
  - later chapters.
- The owner's "Gemini student plus" plan is the Gemini **app**, with no API access. I can't use it, and I must not drive their browser for it.
- **Waiting on the owner to choose:**
  - **(a)** I write exact prompts, the owner pastes them into the Gemini app and saves the files where I say; or
  - **(b)** the owner makes an AI Studio API key with Cloud billing on and puts `GEMINI_API_KEY=` in `.env.local`. Free keys can't make images. The repo already calls `gemini-3.1-flash-image` in `server/aura/ai/tidy_image.py`.
- **My advice:**
  - Keep the code-drawn SVG for the Chapter I **slider and Loupe** stages, which need exact, matching frames and hotspots.
  - Use AI images for the Chapter II photos, the practice looks, the concept plates and the exam looks.
  - Every prompt list needs **owner approval first** (standing rule).

**Overall: The Atelier Journey / Style Academy from the owner's spec,** in phased PRs P1A → P1B → P1C → P2 → P3 → P4+.
- **Approved plan, with the P0 findings:** `~/.claude/plans/read-handoff-md-and-proceed-abstract-quilt-of-3ac7f7d9-31c8-4bc7-aff6-e871f0595383.md`. Read it first.
- **The spec text:** the 3:28 PM prompt in `~/.claude/projects/-Users-angie-AURA-fit-clash/d289b612-602a-494b-815d-38c9fe1d66f0.jsonl`.
- **Chapter I content, APPROVED:** `lessons/CHAPTER_1_DRAFT.md`.

### Owner decisions (2026-11-24)
- **Gates:**
  - L0 sees only Learn and Me.
  - The Closet and the whole Clash tab open at L1.
  - The Chapter I Boss Practicum opens the Closet upload.
  - Duel creation opens at L2, replacing the Judge badge.
- **The Codex goes on the mirror-photo entry sheet;** the plates are on Me. No Outfit Studio.
- **Every account was deleted,** so there is no grandfathering.
- **Chapter I:**
  - the Synthesis Exam (lesson 7) pays **+10**;
  - the `hem` slider is added;
  - every plate uses one neutral mannequin.
- **Defaults:** chapters are gated by the previous boss; practice is not a streak day.
- **Standing rules:**
  - ask before ANY lesson image, source or prompt list;
  - propose wording first;
  - **ask before `supabase db push`**;
  - keep Python ≥50%;
  - show, don't tell, in UI copy;
  - never commit `graphify-out/graph.html`.

## 2) STEPS
### Done
- [x] PRs #61–#63 are merged and live.
- [x] The plan is approved.
- [x] **P0:** prod has no practice-vote table or functions (latent, since the practice manifest is empty). The live gates are `< 2` in `aura_create_challenge` and an exam reward in `aura_create_duel`.
- [x] The Chapter I content is approved.
- [x] **P1A code:**
  - **Migration `20261124160000_atelier_engine.sql`:**
    - 2 new lessons or exams a day, under a lock;
    - a replay pays 0 and is no streak day;
    - it creates the practice-vote table and its functions.
  - **New `server/aura/figures.py`:** the SVG mannequin.
  - **`lessons.py` v2:**
    - chapters, 3-stage lessons and the mechanics choice, loupe, slider and autopsy;
    - `stage_correct`, `new_left` and `newLeft`;
    - the TOML and CSV build writes `manifest.json` and `outline.json`.
  - **Server:**
    - `routes/school.py` returns a 429 at the cap;
    - `state.py`, `guide.py`, and `rules.py` (`EXAM_REWARD = 10`, `LESSONS_PER_DAY = 2`).
  - **Content:**
    - `lessons/src/chapter-1/chapter.toml`;
    - `unit-1` moved to `chapter-2`, with `c2-*` ids.
  - **Client:**
    - `src/lib/school.js` and `src/views/school.js`: the stage player, Practice from `aura.misses`, the "Tomorrow" lock, today pips;
    - `src/school.css`;
    - `src/lib/demoLessons.js`: the outline is bundled and the manifest is loaded lazily, only in the demo;
    - `src/lib/demoStore.js`.
  - Rebuild the lessons with `cd server && .venv/bin/python -m aura.lessons build ../lessons/src --out ../lessons`. The only errors are the 17 Chapter II rows still waiting for photos.
- [x] **Tests:**
  - `server/tests/test_lessons.py` is rewritten for v2: mechanics, the SVG safety check, the 429 and replay paths, the TOML and CSV build, a check that the checked-in manifest is fresh, and SQL/rules parity.
  - New `server/tests/test_figures.py`.
  - The full suite passes (635) and `npx vite build` passes.

### To do
1. [x] **Demo browser check** (done; fixes are in PR #64) (`VITE_DEMO=1 npm run dev`):
   - Chapters I and II show;
   - play c1-l1 through l6: the Loupe, the sliders turning gold at ⅓, the hem slider, the autopsy swaps;
   - the 3rd new lesson shows "Tomorrow";
   - Practice appears after a miss;
   - the exam shows drawn looks;
   - check at 390px and with the keyboard.

   Polish the wide seam in c1-l3 B if it reads weakly, and the half and full hems, which look alike.
2. [x] Run `graphify update .` and check the language bar: `gh api repos/kay221288/AURA-fit-clash/languages`.
3. [x] Fix the paths in `lessons/CONTENT_GUIDE.md` (`unit-1` → `chapter-2`, `u1-` → `c2-`).
4. [x] **Commit and PR "Style Academy P1A: lesson engine".** PR #64 is merged, the db is pushed and the deploy is live.
   - End the commit message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
   - Wait for CI, then **ASK the owner** before `supabase db push`.
   - Do a read-only prod check (the 3 practice objects, and the cap in `aura_grant_lesson`), merge, then hit `/api/health`.
5. [ ] **Gemini images,** once the owner picks (a) or (b) above. Write prompt lists for the owner to approve, in this order:
   1. the 22 Chapter II photos: the shot list in `CONTENT_GUIDE.md`, at 3:4, 900×1200 or larger, whole outfit, plain background, no faces needed;
   2. the practice looks (`practice/README.md` format);
   3. the Chapter I concept plates and exam looks, which need a consistent illustrated style.

   Generated files go in `lessons/src/chapter-N/photos/` and are rebuilt with the command above. For (b), add a small Python generator, `server/aura/ai/lesson_images.py`, that reuses `ai/gemini.py`.
6. [ ] **P1B (one PR):**
   - New `aura_level_for` and `aura_rank_for`; re-map the live `< 2` gate.
   - `aura_create_duel` gated at L2, with the Judge badge removed.
   - Reward kinds `placement` and `boss`.
   - Calibration (columns, RPCs, `routes/onboarding.py`, and `src/views/calibration.js` replacing `welcome.js`).
   - `state.unlocks`, a 403 below L1, `mobileTabs` locks, and the tutorial rework.
   - `test_parity.py`.
   - Placement items p1–p3.
   - **Owner answered (2026-11-24):**
     - Shared links DO bypass the L0 gate: a player arriving from an invite link can see and vote on that clash at any level.
     - A dress DOES count as top plus bottom for the two-piece rule.
7. [ ] **P1C:** Boss Practicum I (`aura_grant_boss`, `/api/practicum/c1`, and the practicum view).
8. [ ] **P2, economy.**
   - First read the live `aura_cast_vote`: +2 per vote, capped at 15, and taste +25.
   - **Ask the owner:**
     - Should vote batches have a daily cap?
     - Do upsets count in themed clashes?
     - Should the critique, entry, starter and photo pay be removed?
9. [ ] **P3:** the Codex on the entry sheet, and plates on Me.
10. [ ] **P4+:** Chapters II–VIII, one PR each after the owner approves the content and images.
11. [ ] **Every phase:** tests, `vite build`, a demo browser check and `graphify update .`; then PR → CI → **ask** → db push → read-only prod check → merge.

## P1B status (2026-11-25): SHIPPED
- PR #67 merged (2d923a0); migration pushed and verified on prod; Render deploy success; live probe ok; live bundle leak check clean.
- Still open: walk /api/calibration + /api/placement with a real test account on prod (a prod write; ask first). Webp MIME follow-up. Judge badge + Then vs Now kept as is (owner, 2026-11-25).

### Pre-ship notes
- Branch `feature/style-academy-p1b`, local commit da034c0, NOT pushed. Migration `20261125120000_atelier_levels.sql` NOT pushed.
- Verified: 697 tests; local Postgres smoke (scratchpad sqlcheck.py, with Supabase default grants) 41/41; prod bundle check; Docker web-stage replay; demo walk at 390px (both paths).
- Prod read-only 2026-11-25: 0 users/profiles/items, so no grandfathering needed for the 100-Aura L1 gate.
- Waiting on owner: UI wording (COPY object at top of src/views/calibration.js), keep the skill-level sentences or not, Judge leftovers (Learn header badge, Then vs Now on Me).
- Order when approved: push branch + PR → CI → ask → `supabase db push` → read-only verify (incl. has_function_privilege authenticated on aura_record_placement = false) → merge → deploy check by merge SHA + live probe. New code needs the new columns, so never merge before the push.
- Untested against the real server: /api/calibration and /api/placement (needs the push; a test-account walk is a prod write, ask first).

## 2026-12-05 late: five owner fixes (uncommitted)

- Tutorial no longer locks the page: `coachVeil.js` has no veil, only the pointer. Level-locked tabs still lock. Calling C.L.O.S.E.T. mid-tutorial hides the pointing one and the tutorial bar.
- Tap C.L.O.S.E.T. (called, entry rack, tutorial guide): typed-out line, voiced; reuses recorded lines only (`lib/closetDay.js` `pokeLine`).
- Curtains are their own front layer (`.room-drape`, z 22); lamps stay on the wall. Which pages show a curtain is unchanged.
- Wardrobe: page fixed, only `.wardrobe-grid` scrolls (windows at least 560px tall).
- 3D collar is one surface (`collar()` in `scripts/closet3d_blender.py`), bow rebuilt with a wrapped knot; GLB 1.5 MB. On desktop Me the curtain is narrower so it clears the avatar. Still behind `?closet=glb`.
- Not tried: a real iPhone (keyboard over the wardrobe search, touch scroll feel).
- Backup of the edited files: `_to_delete/pre-ui5-backup/`.
