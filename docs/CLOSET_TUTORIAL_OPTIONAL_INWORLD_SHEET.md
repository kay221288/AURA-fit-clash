# C.L.O.S.E.T. Optional Hardcoded Tutorial & Replay Voice Sheet — Inworld Portal

**Character direction:** Camp, catty, and theatrical — never cute or bouncy. Judges the outfit, not the person.
**Export format:** `.mp3` (mono, 44.1 kHz).
**Target folder:** `public/voice/`
**Source:** Hardcoded tutorial, duel-tutorial, and "How to play" replay prompts in `src/views/tutorial.js`.

---

## Optional Tutorial & Replay Lines (27 lines)

| # | Target File | Ready-to-Paste Inworld Text (with Expression Tag) | Delivery | Speed |
|---|---|---|---|---|
| 1 | `5i5o8l.mp3` | `[crisp, inviting] Take lesson one—tap the glowing tag.` | More Stable | `1.00x` |
| 2 | `yw194n.mp3` | `[brisk, poised] Add a piece—photograph something you own.` | More Stable | `1.00x` |
| 3 | `h7clbd.mp3` | `[sharp, poised] Keep your streak—tap the seal.` | More Stable | `1.00x` |
| 4 | `db9qvx.mp3` | `[crisp, commanding] Enter a clash—rack, then mirror.` | More Stable | `1.00x` |
| 5 | `184ujp6.mp3` | `[grand, theatrical] Welcome to Practice Clash, darling. Same-style looks go head-to-head—tap the one you'd wear to earn AURA.` | Balanced | `0.98x` |
| 6 | `cfg4c.mp3` | `[focused, dry] Checking your fit…` | More Stable | `0.92x` |
| 7 | `1pmygwf.mp3` | `[firm, catty] Finish Chapter One to enter a clash, darling.` | Balanced | `0.98x` |
| 8 | `vcpnrm.mp3` | `[approving, brisk] Wardrobe done—tap Clash to try Practice Clash.` | Balanced | `1.00x` |
| 9 | `cn4cwm.mp3` | `[brisk, neutral] Tap Learn to go there.` | More Stable | `1.02x` |
| 10 | `knetxg.mp3` | `[brisk, neutral] Tap Wardrobe to go there.` | More Stable | `1.02x` |
| 11 | `11nurbh.mp3` | `[brisk, neutral] Tap Clash to go there.` | More Stable | `1.02x` |
| 12 | `2o0y1h.mp3` | `[energized, brisk] Tap Clash to start your own clash.` | Balanced | `1.00x` |
| 13 | `1loo6gs.mp3` | `[dry, amused] Your clash is full, darling.` | Balanced | `0.95x` |
| 14 | `1d52iea.mp3` | `[crisp, commanding] Tap Create a duel. Pick a theme, players, and length.` | More Stable | `1.00x` |
| 15 | `jfbsvj.mp3` | `[brisk, poised] Your look and a mirror shot.` | More Stable | `1.00x` |
| 16 | `1y6cvwt.mp3` | `[pleased, poised] Lesson done! Tap Me to inspect your profile and Winner's Cabinet.` | Balanced | `0.98x` |
| 17 | `1xwpjdq.mp3` | `[energized, smug] Your clash settled! Tap Leaderboard to see your Rating.` | Balanced | `0.98x` |
| 18 | `1afs5v3.mp3` | `[brisk, encouraging] Tap here to snap today's fit and keep your streak.` | More Stable | `1.00x` |
| 19 | `5ok19b.mp3` | `[poised, inviting] Tap Closet to post today's fit and keep your streak.` | More Stable | `1.00x` |
| 20 | `fqcro5.mp3` | `[crisp, scholarly] Tap a hanging garment tag to take a two-minute Style School lesson.` | More Stable | `1.00x` |
| 21 | `8isgzz.mp3` | `[poised, instructive] Tap Add a piece to photograph garments and build your digital archive.` | More Stable | `1.00x` |
| 22 | `140fg3t.mp3` | `[poised, warm] Tap the wax seal anytime to snap today's fit and keep your streak alive.` | Balanced | `0.98x` |
| 23 | `5jfptn.mp3` | `[poised, warm] Tap here anytime to snap today's fit and keep your streak alive.` | Balanced | `0.98x` |
| 24 | `vmy0b7.mp3` | `[smooth, regal] Tap Closet to open my stylist tools, soundtrack, and voice control.` | Balanced | `0.98x` |
| 25 | `1g99v8y.mp3` | `[crisp, instructive] Tap a look twice to choose the winner, then tag why it won for bonus AURA.` | More Stable | `1.00x` |
| 26 | `1tkn08f.mp3` | `[commanding, crisp] Tap Verify to open the Inspection Rack and Fit-Check room.` | More Stable | `0.98x` |
| 27 | `1mpk2xy.mp3` | `[crisp, poised] Tap Create a duel to pick a theme, player count, and clash length.` | More Stable | `1.00x` |

---

## Next Steps After Recording
1. Drop the `.mp3` files into `public/voice/` using the exact filenames above.
2. Register the recorded lines in `server/aura/stylist.py` (and regenerate `src/lib/closetLines.json`) or add them to `EXTRA_CLIPS` in `src/lib/closetVoice.js` so they play automatically.
