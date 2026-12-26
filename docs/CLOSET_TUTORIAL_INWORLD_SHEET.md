# C.L.O.S.E.T. 4-Act Tutorial Voice Sheet — Inworld Portal

**Character direction:** Camp, catty, and theatrical — never cute or bouncy. Judges the outfit, not the person.
**Export format:** `.mp3` (mono, 44.1 kHz).
**Target folder:** `public/voice/`

---

## 4-Act Tutorial Lines (21 lines)

| # | Key | Target File | Ready-to-Paste Inworld Text (with Expression Tag) | Delivery | Speed |
|---|---|---|---|---|---|
| 1 | `verify_plaque` | `18rifct.mp3` | `[commanding, poised] Tap the red plaque, darling. Pick a clash first.` | Balanced | `0.98x` |
| 2 | `verify_rack` | `91cycd.mp3` | `[sharp, catty] Hang at least two pieces on my rail. No half-looks.` | Balanced | `0.98x` |
| 3 | `verify_mirror` | `1rovekh.mp3` | `[crisp, exacting] Now the mirror shot. Head to toe, no mystery shoes.` | More Stable | `0.98x` |
| 4 | `verify_submit` | `13q9mqw.mp3` | `[smug, theatrical] Hit Run Fit-Check. My laser sees everything.` | More Creative | `0.95x` |
| 5 | `menu_stylist` | `1stxaph.mp3` | `[poised, brisk] My atelier tools: Dress me, Weather, Audit, Color critic, Diary.` | More Stable | `0.98x` |
| 6 | `menu_atelier` | `1jfa18l.mp3` | `[smooth, inviting] Music sets the mood. Tap Voice and just say, "Hey Closet."` | Balanced | `0.98x` |
| 7 | `coins_pill` | `kl275q.mp3` | `[crisp, approving] One free Clean Fit coin daily—turns messy uploads into studio pieces.` | More Stable | `1.00x` |
| 8 | `coins_tidy` | `15z9aj4.mp3` | `[polished, encouraging] Tap Tidy photo to press this piece into studio perfection.` | Balanced | `0.98x` |
| 9 | `school_exam` | `1y3eg6o.mp3` | `[authoritative, dramatic] The chapter exam. Spot the flaw, fix it, and unlock Clash entries.` | Balanced | `0.96x` |
| 10 | `school_practice` | `awb6r5.mp3` | `[dry, scholarly] Missed a detail? Practice drills your weak spots.` | More Stable | `0.98x` |
| 11 | `clash_tags` | `16zztay.mp3` | `[crisp, sharp] Tag why it won—Color, Fit, Silhouette—for bonus AURA.` | More Stable | `1.00x` |
| 12 | `clash_mirror` | `y76qz8.mp3` | `[breezy, encouraging] No duels waiting? Open the mirror and shoot your own fit.` | Balanced | `0.98x` |
| 13 | `clash_invite` | `1cnh189.mp3` | `[teasing, theatrical] Waiting on a rival? Tap here to invite a challenger.` | Balanced | `0.98x` |
| 14 | `lb_podium` | `my0d9o.mp3` | `[grand, poised] The podium. Every look starts at one thousand Rating and climbs on votes.` | Balanced | `0.96x` |
| 15 | `lb_standing` | `duat1y.mp3` | `[crisp, matter-of-fact] Your standing lives down here. Five matches puts you on the board.` | More Stable | `1.00x` |
| 16 | `profile_cabinet` | `qzvmen.mp3` | `[regal, approving] Your Winner's Cabinet. Win a Clash to claim a gilt niche.` | Balanced | `0.95x` |
| 17 | `profile_stats` | `ziqlyr.mp3` | `[poised, informative] Track your Look Rating, past looks, and seven-day vote history here.` | More Stable | `1.00x` |
| 18 | `profile_edit` | `3yknaz.mp3` | `[breezy, crisp] Edit your name, avatar, or Clash division anytime.` | More Stable | `1.00x` |
| 19 | `diary_call` | `h2up0b.mp3` | `[inviting, theatrical] Tap me, darling. Your Weekly Style Diary is waiting inside.` | Balanced | `0.96x` |
| 20 | `diary_btn` | `11ljvgh.mp3` | `[poised, brisk] Tap Style diary. Every daily fit lives in this book.` | More Stable | `0.98x` |
| 21 | `diary_book` | `18yzt2i.mp3` | `[smug, amused] Your Weekly Style Diary. Flip back anytime—[dry] receipts never lie.` | More Creative | `0.95x` |

---

## Next Steps After Recording
1. Drop all 21 `.mp3` files into `public/voice/` using the exact filenames above.
2. Clear `PENDING_TUTORIAL_VOICE` in `server/aura/stylist.py` and regenerate `src/lib/closetLines.json` (`python3 -m aura.stylist > src/lib/closetLines.json` from `server/`).
