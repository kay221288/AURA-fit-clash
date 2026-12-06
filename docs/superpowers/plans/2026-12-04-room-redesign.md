# Room redesign: plan (awaiting owner OK)

Brief: `ui-redesign/CLAUDE_CODE_PROMPT.md`. Mockups are guides. No SQL, API, gate or game-logic changes.
The detailed task plan (superpowers:writing-plans) follows the OK.

## 0. Git
- Commit the uncommitted closet-alive work (with its unpushed migration `20261204120000_closet_wears.sql`) to
  `feature/closet-alive` off `feature/closet-face`. Not part of PR #71.
- CLAUDE.md trim: its own commit. `public/favicon.svg`: left uncommitted.
- Redesign branch `feature/room-redesign` off `feature/closet-alive`. Add `ui-redesign/` (53 MB) to `.gitignore`.
- Stage explicit paths; re-check `git status` before any switch.

## 1. Shared room
- `scripts/room_assets.py` (Pillow): trim, defringe, split rail and ring, resize to display size, WebP into `public/room/`.
- `src/room.css` + wall tokens in `tokens.css` (new names; `--bg` is left alone so /about and sheets don't shift).
- Wall: warm ivory built in CSS with grain; only the floor band comes from `room-bg` (recoloured).
- Built in CSS: brass mirror frames, VS medallion, swing tags, sewing buttons.
- Room layer is never re-created by `render()`, so images don't flash on realtime refresh.
- One sidebar and colour set. Order Learn, Clash, Wardrobe, Me. 600ms slide by tab order (also on Back);
  none with reduced motion; sub-views cross-fade. Curtain on the two end sections only.
- Robot button image replaces the hanger icon; same behaviour and hidden places.
- `.webp` MIME type in `server/aura/main.py`.

## 2. Learn
One board + rail per chapter (I and II). Tag states: done, current, locked, tomorrow, coming soon; exam tag.
Streak panel: Mon–Sun buttons, Practice, today's two lesson pips. Judge badge stays (owner, 2026-11-25).

## 3. Wardrobe
Title board, search, category filters, new client-side sort (Newest, Name, Most looks), Add a piece, equal frames,
add tile. Keep saving cards, empty states, AI tag, remove button; piece count becomes screen-reader only. Locked below L1.

## 4. Me
Name board (rank from level data), quote, badges, Edit profile; rail with AURA Meter, Daily Streak, Best Look Rating
("Rate my first look" → Clash if open, else Learn); diary Mon–Sun, older photos, Then vs Now, history, looks, sign out,
erase account. Remove Taste Match chip, auto modal and toast label. Remove the "N to go" AURA chip.

## 5. Clash
- Open: THEME board, two arched mirrors, VS, Vote buttons, Sample tag, swipe, ←/→, critique, open clashes, sub-views.
- Below L1: tab navigates (keeps L1 badge) to the locked scene. Order: clash open → shared link (that clash only) →
  locked scene. The scene reads only the level; its board says a fixed word, not a real theme.
  Challenges, Leaderboard, Vote History stay gated.

## Rules for every step
- Delete the CSS each page replaces. Python floor is 48% (owner, 2026-12-05); re-measure per page.
- Per page: `npm test`, `npm run build`, demo screenshots at L0 and L1+, desktop and 390px, keyboard check.
- End: `graphify update .`, DESIGN.md and tokens.css updated. No commit, push or merge unless asked.

## Phone (390px)
Wall and floor stay; no side curtains or spotlights beyond two; bottom tab bar as now.
Learn tags: one swipeable rail per chapter, opening on the current lesson (owner, 2026-12-04). Clash: two mirrors side by side, Vote under each.
Wardrobe: 2-column frames, filters scroll sideways. Me: board stacks, three rail cards stack, diary scrolls sideways.
Shown for review after Learn, before the other pages.

## Facts and limits
- Only one badge exists in the data: Judge. At level 0 the badge row is empty.
- The game day is UTC. In GMT+8, before 08:00 "today" is still yesterday.
- No per-weekday history: streak buttons light the last N days of the current streak.
- `/api/state` still sends clash rows below L1; the locked scene doesn't read them.
