# Style School content guide (Unit 1: Color)

**Status: approved 2026-11-24. Live with swatch questions only.** No photos have been sourced yet. The team shoots or supplies every photo below.

## How it works
- Unit 1 has 5 lessons. Each lesson is **1 rule card** followed by **5 questions**, then the unit ends with a **5-outfit exam**.
- Rule cards and colour-swatch questions are drawn in code, so they need **no photos**. That covers 3 of the 5 questions in lessons 1 to 4, and 2 in lesson 5.
- The other questions need outfit photos. Until a question's photo arrives, the build reports it and leaves the question out; the lesson still runs with its swatch questions.
- **The exam is palette-only for now** (5 swatch items in `questions.csv`, approved 2026-11-24). The photo exam is parked in `lessons/src/unit-1/exam-photos.csv` with the same ids `u1-x1` to `u1-x5`. When its 5 photos arrive, replace the 5 exam rows in `questions.csv` with the rows from that file and rebuild. Players who already passed keep their Judge badge.
- **22 photos** in total: 17 for lesson questions and 5 for the photo exam.
- The questions live in `lessons/src/unit-1/questions.csv`. Edit that file to change any wording. Then build with:

```
cd server && .venv/bin/python -m aura.lessons build ../lessons/src/unit-1 --out ../lessons
```

## Photo rules
- **Shape:** 3:4 portrait, at least 900×1200, jpg/png/webp.
- **Framing:** the whole outfit from head to shoes. Faces can be cropped out. Use a plain background and daylight.
- **Who:** your own photos, with consent from anyone pictured. No brand campaigns, runway shots or images from the web unless the owner approves that source first.
- **Files:** name each file exactly as in the table and put it in `lessons/src/unit-1/photos/`.
- **Pairs:** in a "pick" pair, **A is always the right answer** in the sheet. The app shuffles the sides, so don't stage A to look better (better light, nicer model). Only the colours should differ.

## Shot list

| File | Lesson question | What the photo must show |
|---|---|---|
| u1-l1-q4.jpg | Neutrals: "Which outfit has a neutral base?" (A) | white tee, navy trousers, camel coat, plus **one** bright piece (e.g. a red scarf) |
| u1-l1-q4-b.jpg | same (B) | three brights, no neutral: e.g. orange top, green trousers, purple bag |
| u1-l1-q5.jpg | Neutrals: "What's missing?" | bright top + bright bottom + bright shoes, all different colours, nothing neutral |
| u1-l2-q4.jpg | Monochrome: "Which all-beige look feels richer?" (A) | all beige/cream, mixed textures: chunky knit + suede + cotton |
| u1-l2-q4-b.jpg | same (B) | all beige, one flat fabric throughout (e.g. a matching jersey set) |
| u1-l2-q5.jpg | Monochrome: "What would lift this look?" | head-to-toe one identical mid shade (e.g. mid-green), same fabric, looks flat |
| u1-l3-q4.jpg | Colour wheel: "Calm Sunday brunch?" (A) | neighbouring colours: sage, olive, cream |
| u1-l3-q4-b.jpg | same (B) | opposites at full strength: cobalt blue + bright orange |
| u1-l3-q5.jpg | Colour wheel: "What's off?" | bright red top + bright green trousers, roughly half and half |
| u1-l4-q4.jpg | 60-30-10: "One statement colour?" (A) | navy suit/jacket, white shirt, **one** red accent (tie or scarf) |
| u1-l4-q4-b.jpg | same (B) | navy jacket with red shirt and red trousers: red dominates |
| u1-l4-q5.jpg | 60-30-10: "Best 10% accent?" | beige trousers + white top + beige shoes, no accent at all |
| u1-l5-q3.jpg | Occasion: "Job interview?" (A) | navy blazer, white shirt, grey trousers |
| u1-l5-q3-b.jpg | same (B) | neon pink top, lime skirt or trousers |
| u1-l5-q4.jpg | Occasion: "Night-out party?" (A) | deep emerald (or another jewel tone) satin piece + a gold accent |
| u1-l5-q4-b.jpg | same (B) | beige office cardigan + khakis |
| u1-l5-q5.jpg | Occasion: "Job interview. What's off?" | grey suit with a neon orange shirt and neon sneakers |
| u1-x1.jpg | Exam: no neutral anchor | three different brights head to toe (a different outfit from u1-l1-q5) |
| u1-x2.jpg | Exam: flat tonal | all one mid-grey, one fabric, no texture or shade change |
| u1-x3.jpg | Exam: opposites 50/50 | bright red top + bright green trousers at equal strength (a different outfit from u1-l3-q5) |
| u1-x4.jpg | Exam: too many accents | navy suit with a red tie, red socks, red shoes **and** a red bag |
| u1-x5.jpg | Exam: wrong colour for the occasion | an outfit for a job interview in neon colours (a different outfit from u1-l5-q5) |

## Quality bar
Each question must have one right answer a stylist would agree on. If two people on the team disagree on a row, cut it or reshoot it.
