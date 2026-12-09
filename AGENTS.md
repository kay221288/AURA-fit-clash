# AGENTS.md: how to work in this repo

For any coding agent (Codex, Gemini, Cursor, Copilot, Claude Code). Facts about the code are in `CLAUDE.md`
(commands, architecture, images, AI-optional rule); read it first. This file is about how the owner wants work done.
Session status lives in `HANDOFF.md` (newest section first); read only the newest top section (e.g., `head -n 60 HANDOFF.md`)
before starting, and only read further down if investigating a past regression.

## Working style
- Report results, decisions the owner must make, and blockers. No play-by-play. Never paste code, diffs or CSS into
  replies unless asked; describe changes in plain words.
- When you raise a concern, say the concrete consequence. If the owner accepts it, do it and don't repeat it.
- Don't spend effort on work that costs more than it saves: small edits go straight in; delegate only fully specified,
  multi-file steps.
- Several sessions can share this folder. Use targeted edits, commit only your own files by explicit path (never
  `git add .` / `-A`), and leave other sessions' uncommitted changes alone.

## Ask first (hard to undo or outward-facing)
- Commit, push, merge, deploy: only when asked. Open a PR when asked; stop before merging unless told "merge".
- `supabase db push` and any production write. Production queries use `supabase db query --remote --read-only`.
  Production has constraints not in the migrations: read the live schema first. Run a dry run before a push.
- New lesson or practice images, new C.L.O.S.E.T. (`stylist.py`) lines, and any content source. Propose first.
- Generated image & voice assets (Higgsfield / generative AI): never generate them yourself; whenever a task needs a
  generated asset (or the owner asks if one is needed), automatically write the ready-to-paste prompt, exact target
  filename/path, and format/aspect ratio for the owner.
- Never commit: `higgsfield/`, `messy_to_clean/`, `graphify-out/graph.html`, `_to_delete/`, `.claude/`,
  `Claude outputs/`, `ui-redesign/` (gitignored), env files. Keys (`SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`,
  `AURA_JOB_SECRET`) never get a `VITE_` prefix.

## Checks before calling something done
- Run targeted tests (`server/.venv/bin/pytest server/tests/test_<module>.py -q --tb=short`) while iterating, and run
  `npm test` and `npm run build` once before finishing.
- UI changes: look at them. Run the demo (`VITE_DEMO=1 npx vite --port 5250 --strictPort`) and check 2 viewports:
  desktop (`1400x791`) and phone (`390x844`). Browser checks run **headless** (a Node script with `playwright-core`);
  the owner dislikes windows opening. Check horizontal overflow and element bounds with JS assertions inside the script,
  save screenshots as compressed `.webp` instead of `.png`, and capture/inspect screenshots once when a UI task is
  complete rather than after every intermediate step. Show the owner screenshots of finished UI.
- Not tested without a real account, phone or camera: say so, don't imply otherwise.
- After a merge: confirm the Render deploy for the **merge commit SHA** (`gh pr view N --json mergeCommit`), then probe
  the live site (`/api/health`, plus something only the new build has). Green CI does not prove the Docker build works.
- After code changes run `graphify update .`; use `graphify query "<question>"` for architectural or cross-module
  questions, and use `rg` directly for exact string, CSS selector, or symbol lookups.
- Python share of the repo must stay at or above 48% (GitHub language bar). Put new logic in Python where it fits.
  The owner has waived it for specific PRs (3D rig, room redesign); don't assume a waiver.
- For a bug: find the cause before editing (reproduce, then fix).

## Product and design rules
- Show, don't tell: minimal UI words, icons/counts/buttons explain. Keep only short actionable errors and AI disclosures.
- C.L.O.S.E.T. (the robot stylist) is camp, catty and theatrical, never cute or bouncy. He judges the outfit, not the
  person.
- The game stays portrait on phones (landscape was tried and dropped, 2026-12-06).
- Clash opens (entering and creating) after Chapter I; voting is open to everyone.
- AI is optional everywhere: an outage must never block an upload.
- Game rules live in Postgres migrations; mirror constants in `server/aura/rules.py`. Update both.

## Writing HANDOFF.md
When the owner says "write HANDOFF.md", add a new section at the top with these six parts, in this order, even if a
part is "none": 1) Goal, 2) Where we are right now, 3) Files being worked on (including another session's uncommitted
edits), 4) What changed, 5) What was tried but failed, 6) What comes next. Note which older boxes it overrides.

## Commits and PRs
- Commit messages end with `Co-Authored-By: <the model that wrote it>`; PR bodies end with the tool attribution.
- Merge PRs with a merge commit, not a squash, when branches are stacked.
