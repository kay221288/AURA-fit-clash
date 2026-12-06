# Desktop room fixes, C.L.O.S.E.T. popup and 2D robot: plan (awaiting owner OK)

Brief: `ui-redesign/WEB_FIX_AND_CLOSET_2D_PROMPT.md`. No SQL, API, level-gate or game-logic changes. No commit,
push or merge unless asked.

## 0. Protect the phone work
`room.css`, `phone.css`, `app.js` and `closet.css` get edited, and they hold uncommitted phone and seal work.
Recommended: commit that work first as a local checkpoint (explicit paths, no push). Otherwise: save a patch and
copies of the untracked files before editing.

## A. Popup (`views/closet.js`, `closet.css`, `closetVoice.js`, `closet3d.js`)
- No black card. A transparent dock at the **bottom right**: [Dress me result card] [ivory bubble with a tail,
  smaller "Dress me" under it] [robot under a short brass rail and ring, from `public/room`], close and speaker
  buttons beside him. Robot 200px desktop, 140px phone (phone: above the bottom bar, result card above the bubble).
- Reason for the dock: at 1024x768 the board and tags fill y=84-420, so a 200px robot under the top-right button
  cannot avoid them. The lower wall is free. At 1280x640 he overlaps the right end of the streak panel, and on
  Clash and Wardrobe he overlaps content at the right, never a title or a lesson tag.
- He drops in from above (new entrance for `data-who="called"` only; reduced-motion branch untouched).
- Speaker icon button: `aria-label` + `aria-pressed`; `toggleMute` stops rewriting the text.
- Result card is ivory, laid out wide and low so it stays under the tags; scrolls inside if needed.
- Clash entry `.closet-stage`: both steel rails become brass.
- Kept: live region, Escape, greeting, sulk, offended, `.closet-called closet-3d` and `.closet-line` selectors.
- Proof: automated rectangle-overlap test of every popup piece against tags, boards, headings, at 1024x768,
  1280x640, 1400x791 and 390px, with and without the result card. Rerun after part B.

## B. Pages (920px and wider)
- **Learn:** remove the 921-1040px swipe rail that causes the clipping. Tags shrink to fit (7 is the most in a
  chapter); below a minimum width they wrap to a second row with its own rail. Taller tags at 768 and up use the
  empty lower wall.
- **Clash:** dark panel hugs the two looks; floor turned back on (it is hidden on Clash today) with the cards sized to
  sit above it at 640 and 768 tall; photos fill (`cover`, biased to the top for faces) and the blurred filler goes.
  Waiting, empty, all-judged, critique and hint text keep a dark backing. Sample label, expand, swipe, keys unchanged.
- **Wardrobe:** crop to fill by default. Show whole only for `/catalog/` images, AI-tidy photos, or photos whose edge
  pixels are really transparent (checked on a separate hidden copy, so the shown image can never break; result
  cached by storage path). Same rule on phones. **Not provable in the demo**: real photos are cross-origin signed
  URLs. If the check is blocked there, everything simply crops. Needs one look with a real account.
- **Me:** move the curtain to the left side so it no longer sits under the robot button. The diary already scrolls
  clear of the floor; tighten the top at short heights so more shows at first, and test the end of scroll.
- **Lamps:** lower them so the lamp body shows; solved together with the Clash search box and robot button.
- **Sidebar:** "Level" label above the big number, in its own element.

## C1. Art list, then stop
Write `ui-redesign/CLOSET_2D_ART.md`: per layer (hook, head, visor, eye, upper and lower lids at 4 positions, bow tie,
body, upper arm, forearm, hand) the canvas size, pivot in pixels, parent layer, poses and an image prompt.

## C2. After the art arrives (not now)
`<closet-2d>` plugs into: `bot()` in `views/closet.js`; `coachGuide` element creation and its WebGL check (2D must
not need WebGL); selectors in `closetDay`; pose memory by `data-who`; poke/drag, `reach` early return, offended line
under reduced motion. "Hello" plays on arrival. `?closet=2d` is remembered; 3D stays default.

## Checks after each part
Headless only. Screenshots 1024x768, 1280x640, 1400x791, 390px; `npm test`; `npm run build`; Python share against
48% (HANDOFF) and 50% (PRODUCT.md), now 50.8%; `graphify update .`. C2 may push it under 50%.

## Not in this brief
`ui-redesign/CLASH_PROMPTS.md` and the new `mirror-frame.png`, `vs-medallion.png`, `vote-button.png` are not wired.
