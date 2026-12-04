# C.L.O.S.E.T. alive and useful: plan

Spec: docs/superpowers/specs/2026-12-04-closet-alive-design.md (owner said "build", 2026-12-04).
Executed inline, no commits (owner rule).

- [x] A. `server/aura/closet.py` (candidates, today, forgotten, memory, gap, mood) with `server/tests/test_closet.py`;
      lines in `stylist.py` (`DAY_LINES`, in `closetLines.json` as `day`); migration `20261204120000_closet_wears.sql`;
      `GET /api/closet/today`, `POST /api/wears`; `closet` mood in `/api/state`.
- [x] B. Called panel: "Dress me", "Another", "Wearing this", "Check weather"; "Wearing this" on the rack; demo data.
- [x] C. Idle habits, gasp, slow clap, poke, offended, drag, sulk, smug/dramatic.
- [x] D. Lesson coach: the stretching arm points at the right answer (never in exams or placement).

Review focus: no wear history or history younger than 21 days (no neglect talk); table not pushed yet
(app keeps working); wardrobe with no legal outfit; other people's item ids in `/api/wears`; reduced motion.
