# C.L.O.S.E.T.: more alive and more useful (design, 2026-12-04, awaiting owner approval)

## Intent
The owner wants him to feel alive and to help with real dressing. Chosen ideas: 1, 2, 3, 5, 6, 7, 9, 10, 12.
Chosen data source for memory: **A, a "Wearing this" button.**

## Goals / non-goals / anti-goals
- Goals: he moves and reacts on his own; he suggests an outfit from pieces the player owns; he remembers
  what was worn; he helps in lessons.
- Non-goals: voice (idea 4), clash rescue (8), photo checks (11), AI-written lines, shopping links.
- Anti-goals: jokes about bodies or identity; interrupting a task or an exam; pushing purchases;
  inventing wear history.

## Approaches
1. **Python decides, the browser performs (chosen, builder's call):** instant, free, testable, helps the
   Python share. Suggestions are rule-based, so less clever.
2. All in the browser: fewer requests, but breaks the 50% Python requirement.
3. An AI model picks outfits and writes lines: richer, but costs per call, needs a key, and lines
   could not be pre-approved.

## Behaviour
| # | What happens |
|---|---|
| 1 Idle | Every 8-20 s of quiet: polish lens, straighten bow tie, or twirl hanger. After 60 s he dozes; a tap wakes him with a start. |
| 2 Reactions | Gasp on a mismatch; slow clap on a verified look; sulk (turned away, one line) if dismissed within 1.5 s of speaking. |
| 3 Touch | Poke: swing. Three pokes in 3 s: offended. Drag: slides along his rail, then returns. |
| 6 Moods | Streak of 3+ days: smug. Away 3+ days: dramatic greeting, once. |
| 7 Today | "Dress me" in his called panel: one legal outfit (`rules.rack_issues`), a one-line reason, "Another" and "Wearing this". Uses Home-page weather when known (cold adds outerwear; rain is mentioned); works without it. |
| 9 Forgotten | Today's outfit favours a piece unworn for 21+ days (and owned that long). With no history yet he says nothing about neglect. |
| 5 Memory | A piece worn 3 times in 7 days earns a remark. |
| 12 Gap | Counts legal outfits; names the one category whose extra piece would add the most. Category only, since colour is optional free text. |
| 10 Lesson coach | After a wrong answer his arm points at the right spot (loupe), option (choice) or value (slider). Never in exams or placement. |

## Data and server
- New table `aura_wears(user_id, worn_on date, item_ids uuid[], primary key (user_id, worn_on))`, RLS
  read-own, written only by the server. One record per day; pressing again replaces it.
  **Ask before `supabase db push`.** Account erase must remove it.
- `server/aura/closet.py`: pure functions for suggestion, forgotten, memory, gap and mood.
- `GET /api/closet/today` (optional weather and "another" turn), `POST /api/wears` (own item ids only).
- Without the table (not yet pushed) the app keeps working and memory features stay quiet.

## Constraints
- Python must stay at least 50% of the code (now 50.04%). Idle, touch and the lesson coach are mostly
  JavaScript, so the Python part is built first and the share is checked after each batch.
- Reduced motion: no idle habits or gestures; the information stays.
- New lines live in `stylist.py` and **need owner approval** before release.
- Demo mode (`VITE_DEMO=1`) gets sample data for the new panel.
- Commit, push, merge and deploy only when the owner asks.

## Build order
A. Server brain, table, tests (5, 7, 9, 12). B. Today panel and "Wearing this", also offered on the rack.
C. Idle, reactions, touch, moods (1, 2, 3, 6). D. Lesson coach (10).

## Left to the builder
Gesture timing and poses, panel layout within the current style, tie-breaking between equal outfits.
