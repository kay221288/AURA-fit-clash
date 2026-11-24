# Chapter I: The Cutting Room — content draft

**Status: APPROVED by the owner on 2026-11-24.**
- The exam pays +10, like a lesson.
- The `hem` slider control is added.
- Every plate uses one neutral mannequin.

Nothing here is wired into the build yet. In P1B it moves to `lessons/src/chapter-1/chapter.toml`.

## Ground rules for this draft
- **Art:** all of it is drawn in code as SVG by `server/aura/figures.py`. It's one faceless line-drawn mannequin with flat-fill garments, on a cream plate with hairline labels. **No photos and no outside sources.**
- **Every lesson has 3 stages:**
  1. a Concept Plate: one diagram plus a caption of 12 words or fewer;
  2. a Diagnostic, using the Loupe, Slider or Autopsy;
  3. a Transfer, which applies the same rule to a new look.
- **Copy:** each prompt is 6 words or fewer. Each "why" is one sentence, shown after the answer.
- **Pay:** +10 per lesson, at most 2 new lessons a day. Replays pay 0.
- **Loupe hotspot coordinates** are 0–1 fractions of the plate, given as x,y with radius r. The answer is the hotspot marked ✓.
- **Slider ratio:** `upper` is the shoulder-line-to-waist-break distance divided by the shoulder-line-to-floor distance. The target is 1/3, so 0.33 ± 0.03.

---

## c1-l1 · Plate I.1 "The Canvas" (vertical lines)
- **Concept plate:** two mannequins in the same navy column.
  - Left: an open long coat makes two unbroken vertical edges, marked with hairline arrows ↕.
  - Right: a wide contrast belt plus a horizontal-stripe top cuts the figure in pieces.
  - Caption: *"Long verticals lengthen. Hard horizontals cut."*
- **Diagnostic, Loupe:**
  - **A:** an open camel coat over a tonal column.
  - **B:** the same coat, buttoned, with a wide white belt.
  - Prompt: *"Tap what makes A taller."*
  - Hotspots on A:
    - `coat-edge` ✓ (0.42, 0.55, r 0.07)
    - `collar` (0.50, 0.20, r 0.06)
    - `cuff` (0.30, 0.58, r 0.05)
    - `shoe` (0.50, 0.94, r 0.05)
  - Why: *"The open front draws two lines from shoulder to hem."*
- **Transfer, Choice:**
  - **A:** a tonal grey top and grey trousers ✓.
  - **B:** a white top and black trousers, split at the hip.
  - Prompt: *"Which reads taller?"*
  - Why: *"One tone keeps the eye moving up and down."*

## c1-l2 · Plate I.2 "Thirds" (1/3 · 2/3)
- **Concept plate:**
  - Left: an untucked shirt ending mid-hip, a ½ · ½ split, marked ✕.
  - Right: a front tuck at the natural waist, a ⅓ · ⅔ split, marked ✓.
  - Hairlines at ⅓ and ½.
  - Caption: *"Break the body at a third, not at half."*
- **Diagnostic, Slider (`tuck`):**
  - The shirt hem starts at 0.50. Range 0.25–0.55, step 0.01, target **0.33 ± 0.03**.
  - The grid lights up when it's in range.
  - Prompt: *"Tuck to the third."*
  - Why: *"A short top half makes the legs read longer."*
- **Transfer, Slider (`rise`):**
  - The shirt is already tucked, but the low-rise trousers drop the break to 0.46. Range 0.28–0.50, start 0.46, target **0.33 ± 0.03**.
  - Prompt: *"Raise the rise."*
  - Why: *"The waistband sets the break, wherever the shirt ends."*

## c1-l3 · Plate I.3 "The Seam" (shoulder anatomy)
- **Concept plate:** four shoulder close-ups, each labeled.
  - **Natural:** the seam is on the shoulder bone.
  - **Padded:** a squared line.
  - **Raglan:** the seam runs diagonally to the collar.
  - **Drop:** the seam sits below the shoulder.
  - Caption: *"Tailored seams end where the shoulder bone ends."*
- **Diagnostic, Loupe:**
  - **A:** a blazer with the seam at the bone.
  - **B:** the same blazer with the seam 3 cm past, plus a sleeve divot.
  - Prompt: *"Tap why A fits."*
  - Hotspots on A:
    - `shoulder-seam` ✓ (0.33, 0.24, r 0.06)
    - `lapel` (0.45, 0.33, r 0.06)
    - `button` (0.50, 0.47, r 0.05)
    - `cuff` (0.28, 0.60, r 0.05)
  - Why: *"Sleeves hang clean only from the bone."*
- **Transfer, Choice:**
  - Three topcoats: natural seam ✓, seam past the bone, seam pulled in.
  - Prompt: *"Which coat fits?"*
  - Why: *"Same rule, heavier cloth."*
  - **Drop shoulders are only shown on the plate, never as a wrong answer, because they're a valid relaxed style.**

## c1-l4 · Plate I.4 "The Break" (hem breaks)
- **Concept plate:** five trouser hems over a shoe, from left to right: no break, slight, half, full, puddle.
  - The first two are marked "slim cuts".
  - Caption: *"The hem should kiss the shoe, not pile on it."*
- **Diagnostic, Slider (`hem`, a new control):**
  - Slim trousers start at puddle. Stages 0–4 (no break → puddle), start 4, target **stage 1 (slight)**, tolerance 1 stage.
  - Prompt: *"Hem to a slight break."*
  - Why: *"Slim legs show a clean line with little or no fold."*
- **Transfer, Loupe:**
  - **A:** a suit with a slight break.
  - **B:** the same suit puddling.
  - Prompt: *"Tap where A wins."*
  - Hotspots on A:
    - `hem` ✓ (0.48, 0.90, r 0.06)
    - `lapel` (0.45, 0.30, r 0.06)
    - `cuff` (0.28, 0.58, r 0.05)
    - `belt` (0.50, 0.44, r 0.05)
  - Why: *"Fabric piled at the ankle shortens the leg."*

## c1-l5 · Plate I.5 "Volume" (volume contrast)
- **Concept plate:** three mannequins.
  - Big top + slim bottom ✓.
  - Slim top + big bottom ✓.
  - Big top + big bottom ✕.
  - Caption: *"Pair one volume with one slim line."*
- **Diagnostic, Autopsy:**
  - Losing card: an oversized hoodie + wide cargo trousers, with critique chip **proportion**.
  - Rack: slim straight jeans ✓, wide-leg trousers, baggy joggers.
  - Prompt: *"Swap one piece to rescue it."*
  - Why: *"A slim leg gives the big top a frame."*
- **Transfer, Choice:**
  - Flowing wide-leg trousers, with two tops: a fitted, tucked tee ✓ or an oversized puffer.
  - Prompt: *"Which top balances it?"*
  - Why: *"Volume below, so keep the top close."*

## c1-l6 · Plate I.6 "Weight" (footwear visual weight)
- **Concept plate:** a scale diagram.
  - Wide hem + lug-sole shoe = balanced.
  - Wide hem + thin sandal = tips over.
  - Slim hem + sleek shoe = balanced.
  - Caption: *"Heavy hems need heavy shoes."*
- **Diagnostic, Loupe:**
  - **A:** wide wool trousers + a chunky boot.
  - **B:** the same trousers + a ballet flat lost under the hem.
  - Prompt: *"Tap what balances A."*
  - Hotspots on A:
    - `shoe` ✓ (0.50, 0.94, r 0.06)
    - `hem` (0.50, 0.86, r 0.05)
    - `waist` (0.50, 0.42, r 0.05)
    - `collar` (0.50, 0.20, r 0.05)
  - Why: *"The shoe anchors the weight of the leg."*
- **Transfer, Autopsy:**
  - Losing card: heavy wide-leg trousers + thin flip-flops, with critique chip **proportion**.
  - Rack: lug-sole loafer ✓, strappy sandal, thin slide.
  - Prompt: *"Swap the shoe."*
  - Why: *"Match the shoe's weight to the hem's."*

## c1-l7 · Plate I.7 "Synthesis" (Synthesis Exam)
- **5 judged looks.** For each one, pick the issue and then the fix, using the existing exam engine (`grade_exam`, key issue/fix/why). **Pass at 4 of 5.** The keys stay on the server.
- **Issue list for every item:**
  - Broken vertical
  - Halves, not thirds
  - Seam off the shoulder
  - Puddling hem
  - Volume everywhere
  - Shoe too light

| Item | Look | Issue ✓ | Fix ✓ |
|---|---|---|---|
| c1-x1 | a long untucked shirt + low-rise trousers | Halves, not thirds | Front-tuck at the waist |
| c1-x2 | a blazer seam 3 cm past the shoulder | Seam off the shoulder | Size down or tailor the shoulder |
| c1-x3 | slim trousers piled on the shoe | Puddling hem | Hem to a slight break |
| c1-x4 | an oversized knit + wide trousers | Volume everywhere | Swap to slim straight trousers |
| c1-x5 | heavy wide trousers + a thin sandal | Shoe too light | Swap to a lug-sole loafer |

- **Pay:** +10 (`exam:c1`). A pass unlocks the Boss Practicum.

## Boss Practicum I: "First Fitting"
- **Brief, on screen:** *"Three pieces. One balanced fit."*
- **Steps:**
  1. Upload a **top**, a **bottom** and **shoes** in the add-item sheet, which is open at L0 inside the practicum only.
  2. Arrange them on the mannequin with the ⅓ grid on.
  3. Self-check three ticks:
     - *Thirds*
     - *One volume*
     - *Shoe weight*
- **Pay:** +50 and plate I.★, with a streak bump.

## Placement check (skills 03/04 only, one attempt, keys on the server)
| Item | Topic | Shows | Answer |
|---|---|---|---|
| p1 | Rule of Thirds | two mannequins in the same outfit, A tucked at ⅓, B untucked at ½ | A |
| p2 | Undertone Harmony | **A:** swatches camel · cream · olive · gold. **B:** camel · icy blue-grey · cream · silver | A (one warm undertone) |
| p3 | High-Low Texture | two all-oat looks. **A:** a chunky-knit pattern over a satin-sheen skirt. **B:** flat jersey top and skirt | A |

- **Prompt for all three:** *"Which works?"*
- **Result:** 3/3 pays +100 (`placement`), skips Chapter I and opens L1. Anything less starts Chapter I, with no message beyond the score.
