# Clash opens after Chapter I Implementation Plan

> **Updated 2026-12-06 (owner).** Voting and practice voting are open to everyone from level 0; only entering and
> creating a clash wait for Chapter I. The Clash tab is never locked: the padlock card is now a sheet shown on entry,
> and the shared-link vote bypass is gone. The `unlocks.clash` key stays and means "may enter". Where the text below
> says Clash is locked or voting returns 403, this note wins. Built; see `HANDOFF.md`.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Clash opens when a player finishes Chapter I, with no daily lesson limit inside Chapter I.

**Architecture:** One Python check, `rules.clash_open`, replaces the level-1 Clash gate. A profile column grandfathers current players. The daily limit skips Chapter I in SQL, Python and the demo.

**Tech Stack:** Postgres (Supabase), FastAPI, vanilla JS, pytest.

**Spec:** owner's answers, 2026-12-05 (below).

## Global Constraints

- Clash (vote, enter, practice) opens on: Chapter I exam passed, or placement check passed, or grandfathered.
- No daily limit in Chapter I; "2 new a day" starts at Chapter II.
- Levels are unchanged. Wardrobe stays at level 1 (100 AURA). Creating a clash stays at level 2 (500 AURA).
- Anyone at level 1 or higher when this ships keeps Clash. Read-only on 2026-12-05: 4 players at 105, 105, 140, 175 AURA, none past the Chapter I exam, so all 4 are kept.
- A shared invite link still lets a locked player vote in that clash only.
- Defaults to confirm: creating a clash also needs Clash open; the first tutorial shows the Wardrobe step at level 1 and holds its vote and enter steps until Clash opens.
- Ask before `supabase db push`. Push the migration before merging (the server selects the new column). Python share >= 48%. Commit only when asked, by explicit path.
- Tell session `aura-fit-clash-77` before editing `state.js`, `battle.js`, `tutorial.js`, `demoStore.js`, `app.js`.

## New wording (needs the owner's OK)

| Where | Now | New |
|---|---|---|
| locked Clash board (`battle.js`) | Reach Level 1 to unlock Clash | Finish Chapter I to unlock Clash |
| pop-up when a locked Clash page or action is opened another way (the tab itself opens the locked board) | Reach level 1 | Finish Chapter I (Wardrobe keeps "Reach level 1") |
| tutorial bar (`tutorial.js`) | Clash opens at level 1. | Clash opens after Chapter I. |
| How to play foot (`calibration.js`) | Level 1 opens the Wardrobe and Clash. Level 2 lets you start your own clash. | Level 1 opens the Wardrobe. Chapter I opens Clash. Level 2 lets you start your own clash. |
| lock badge on the Clash tab (`app.js`; Wardrobe keeps L1) | L1 | Ch I |
| level-1 reward sheet | Wardrobe and Clash unlocked | Wardrobe unlocked |
| Chapter I reward sheet | (none) | Clash unlocked |
| server 403s | Reach level 1 to judge clashes. / to enter a clash. | Finish Chapter I to judge clashes. / to enter a clash. |
| ways to earn (`state.py`) | once per lesson, 2 new a day | once per lesson, 2 new a day after Chapter I |

## Review Focus

- A player who passed placement (no `exam:c1` row) has Clash.
- `c10` refs are not treated as Chapter I.
- A level 1 player without Chapter I can use the Wardrobe and is never pointed at a locked Clash.
- A grandfathered player keeps Clash with Chapter I unfinished.
- `?seed=1&aura=600` still opens Clash in the demo.

---

### Task 1: Database

**Files:** Create `supabase/migrations/20261205120000_clash_after_chapter_one.sql`. Test `server/tests/test_parity.py`.

**Produces:** column `profiles.clash_grandfathered boolean not null default false`; `rules.CHAPTER_ONE_REF = r"^(lesson:c1-l[0-9]+|exam:c1)$"`.

- [ ] Read the live `profiles` columns and `aura_grant_lesson` body with `supabase db query --remote --read-only`; stop if they differ from `20261204110000`.
- [ ] Failing test `test_sql_daily_cap_skips_chapter_one`: the newest `aura_grant_lesson` body contains `rules.CHAPTER_ONE_REF`.
- [ ] Failing test `test_sql_grandfathers_level_one`: the new migration sets `clash_grandfathered = true where` `aura_points >= 100`, and grants no UPDATE on profiles.
- [ ] Write the migration: add the column; backfill; recreate `aura_grant_lesson` from `20261204110000` so Chapter I refs skip the cap check and are not counted in `fresh`. Keep its revoke and grant lines.
- [ ] In `test_parity.py`, point the first-lesson bonus check at `CLOSET_MIN_LEVEL`.
- [ ] Run the migration on a throwaway local Postgres with stub tables; `npm test`.

### Task 2: Server

**Files:** Modify `server/aura/rules.py`, `lessons.py`, `state.py`, `routes/common.py`, `routes/arena.py`, `routes/school.py`, `guide.py`. Tests in `server/tests/`.

**Produces:** `rules.clash_open(profile: Mapping, paid_refs: Iterable[str]) -> bool`; `common.require_clash(db, player, what: str) -> None` raising 403 `Finish Chapter I to <what>.`

- [ ] Failing tests: `clash_open` true for `["exam:c1"]`, for `{"placement_passed": True}`, for `{"clash_grandfathered": True}`; false for six `lesson:c1-*` refs alone.
- [ ] Failing tests: `new_left(["lesson:c1-l1", "lesson:c1-l2", "lesson:c1-l3"]) == 2`; two `c2` refs give 0; two `c10` refs give 0. A third Chapter I lesson in a day is accepted; a third Chapter II lesson returns 429.
- [ ] Failing tests: below the gate, vote, practice vote and entry return 403; the shared-link vote still passes; creating a duel at level 2 without Clash returns 403.
- [ ] Implement. `CLASH_MIN_LEVEL` is removed; `state.py` selects `clash_grandfathered` and sets `unlocks["clash"]` from `clash_open`; `clashMinLevel` is dropped from the state reply.
- [ ] `guide.py`: the piece step needs the closet; vote and enter need Clash; `nextMove` never points at Clash while it is closed. Test with a level 1 store without Clash.
- [ ] `npm test`.

### Task 3: Browser and demo

**Files:** Modify `src/lib/demoLessons.js`, `src/lib/demoStore.js`, `src/state.js`, `src/app.js`, `src/views/battle.js`, `tutorial.js`, `calibration.js`.

**Consumes:** `unlocks.clash`; unchanged `school.newLeft`.

- [ ] Demo: same three-way check; Chapter I outside the daily limit; seeds with aura >= 100 are grandfathered.
- [ ] Apply the approved wording; separate the Wardrobe and Clash locked text.
- [ ] Show "Clash unlocked" when the Chapter I exam passes (`S.clashJustOpened`); level 1 now says "Wardrobe unlocked".
- [ ] Keep the first tutorial open until its vote and enter steps can show.
- [ ] Hide the Learn page's today pips while the current chapter is Chapter I.
- [ ] `npm run build`; headless demo at 1400 and 390: new player (Clash locked, six lessons and the exam in one sitting, Clash opens with the sheet), level 1 grandfathered seed, shared link.

### Task 4: Ship (each step asked first)

- [ ] `graphify update .`, Python share, commit.
- [ ] `supabase db push` (dry run first: only this file), read-only check of the column, the 4 backfilled rows and the function grants.
- [ ] Merge, check the Render deploy by merge SHA, live probe.
