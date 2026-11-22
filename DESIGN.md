---
name: AURA Fit & Clash
description: Style as a game, played on burgundy fields and a cream sheet, in Playfair and DM Sans.
colors:
  burgundy-field: "#5e0b24"
  crimson: "#8b1436"
  crimson-bright: "#b8304f"
  bone: "#f8efe9"
  cream-sheet: "#f2e4dd"
  tile: "#e9d8d0"
  hair: "#dcc9bf"
  ink-band: "#151010"
  sidebar-ink: "#130e0f"
  muted: "#6e5f59"
  gold: "#b48a4e"
  gold-ink: "#7d5c2a"
  gold-light: "#ecd3a2"
typography:
  display:
    fontFamily: "Playfair Display, Georgia, serif"
    fontSize: "clamp(2.75rem, 12.5vw, 6rem)"
    fontWeight: 700
    lineHeight: 0.92
    letterSpacing: "-0.03em"
  manifesto:
    fontFamily: "Playfair Display, Georgia, serif"
    fontSize: "clamp(2.5rem, 11vw, 6rem)"
    fontWeight: 800
    lineHeight: 0.95
    letterSpacing: "-0.03em"
  headline:
    fontFamily: "Playfair Display, Georgia, serif"
    fontSize: "clamp(2rem, 7vw, 3.5rem)"
    fontWeight: 600
    lineHeight: 1.04
    letterSpacing: "-0.02em"
  phrase:
    fontFamily: "Playfair Display, Georgia, serif"
    fontSize: "clamp(1.75rem, 6vw, 3rem)"
    fontWeight: 500
    lineHeight: 1.4
  body:
    fontFamily: "DM Sans, Arial, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.5
  button:
    fontFamily: "DM Sans, Arial, sans-serif"
    fontSize: "15px"
    fontWeight: 700
    lineHeight: 1
  label:
    fontFamily: "DM Sans, Arial, sans-serif"
    fontSize: "12px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.16em"
rounded:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "18px"
  pill: "999px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "24px"
  "6": "32px"
  "7": "48px"
  "8": "72px"
  "9": "112px"
components:
  pill-header:
    backgroundColor: "{colors.bone}"
    textColor: "{colors.burgundy-field}"
    rounded: "{rounded.pill}"
    height: "44px"
    padding: "0 24px"
  pill-header-hover:
    backgroundColor: "{colors.gold-light}"
  cta-final:
    backgroundColor: "{colors.burgundy-field}"
    textColor: "{colors.bone}"
    rounded: "{rounded.pill}"
    height: "56px"
    padding: "0 32px"
  cta-final-hover:
    backgroundColor: "{colors.crimson}"
  cta-sticky:
    backgroundColor: "{colors.sidebar-ink}"
    textColor: "{colors.bone}"
    rounded: "{rounded.pill}"
    height: "52px"
  pick-card:
    backgroundColor: "{colors.crimson}"
    textColor: "{colors.bone}"
    rounded: "{rounded.lg}"
  pick-tag:
    backgroundColor: "{colors.sidebar-ink}"
    textColor: "{colors.bone}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "6px 8px"
  ticker-toggle:
    backgroundColor: "{colors.ink-band}"
    textColor: "{colors.bone}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    height: "44px"
    padding: "0 16px"
---

# Design System: AURA Fit & Clash

## Overview

**Creative North Star: "The Round Before the Rules"**

The public /about page is a round of the game, not a description of it: the visitor judges two sample looks before reading a word. Deep burgundy fields carry bone type, a cream sheet carries ink, an ink band carries the phrase ticker, and champagne gold appears only as accent. The surface feel is editorial and game-like at once: big Playfair lines, tiny opened-up DM Sans caps, grain over everything, and photo slabs as the main content.

The shared parts (tokens, radii, shadows, grain, Playfair, the sparkle mark) come from the app; the landing adds the burgundy-field roles and the spacing scale on top of them. Words are minimal on purpose: icons, counts and buttons carry meaning.

**Key Characteristics:**
- Three surface roles: burgundy field (bone type), cream sheet (ink type), ink band (bone type).
- Gold is an accent, never body text.
- One display face for lines, one UI face for labels and controls.
- Pill buttons, 18px photo slabs, square mosaic tiles.
- Motion is short and expo-eased; only the crown overshoots.

## Colors

A burgundy-and-bone palette: wine fields, warm paper, near-black bands, champagne foil.

### Primary
- **Burgundy Field** (#5e0b24, `--crimson-deep`, aliased `--field`): header, hero, manifesto, final CTA fill. Carries bone type (`--on-field`).
- **Crimson** (#8b1436): pick-card backing, selection, final CTA hover.
- **Crimson Bright** (#b8304f): focus ring on the cream sheet.

### Secondary
- **Champagne Gold** (#b48a4e, `--gold`): ticker stars, rules, seals, rewards.
- **Gold Light** (#ecd3a2, `--gold-light`, aliased `--accent-on-field`): wordmark, shared-challenge line, hint, crown disc, pill hover. The accent for any small text on burgundy.
- **Gold Ink** (#7d5c2a): the darker gold for use on light paper.

### Neutral
- **Bone** (#f8efe9, `--on-field`): type on fields and bands.
- **Cream Sheet** (#f2e4dd, `--bg`): the page body; ink type sits on it.
- **Tile** (#e9d8d0) and **Hair** (#dcc9bf): mosaic tile ground, footer rule.
- **Ink Band** (#151010, `--ink`): ticker band and body text. **Sidebar Ink** (#130e0f): sticky CTA, Sample tag.
- **Muted** (#6e5f59): trust line and footer.

### Named Rules
**The Gold Size Rule.** `--gold` on burgundy field is for 24px+ text or non-text marks only (the ticker stars qualify). Anything smaller on burgundy uses `--gold-light`.
**The Field Rule.** Burgundy fields take bone type, the cream sheet takes ink, and gold never sets body text on light paper.

## Typography

**Display Font:** Playfair Display (Georgia, serif), self-hosted variable woff2, 400-900 plus italic.
**Body Font:** DM Sans (Arial, sans-serif) for UI, labels and buttons.

**Character:** a high-contrast editorial serif at poster scale against small, wide-tracked sans caps.

### Hierarchy
- **Display** (700, clamp 2.75rem/12.5vw/6rem, 0.92, -0.03em): the hero "Which look wins?".
- **Manifesto** (800, clamp 2.5rem/11vw/6rem, 0.95, -0.03em, uppercase, max 14ch): the one-line manifesto on burgundy.
- **Headline** (600, clamp 2rem/7vw/3.5rem, 1.04): the loop line on cream.
- **Phrase** (italic 500, clamp 1.75rem/6vw/3rem): ticker phrases; shared-challenge line (italic 500, 1.25rem); verdict (italic 600, 1.35rem).
- **Body** (400, 16px, 1.5): everything else; buttons are 700 at 15-18px.
- **Label** (700, 12px, 0.16em, uppercase): bracket wordmark, Sample tag, Pause/Play, trust line, footer.

### Named Rules
**The Tracking Scale Rule.** Headlines are tight (-0.015em default, -0.03em at poster size), UI text near neutral (0.02em), caps open (0.1em, 0.16em). Use the `--track-*` tokens.

## Layout

Mobile first at 375px, no horizontal scroll, 16px side gutters. Spacing is one 4px-based scale, `--space-1` to `--space-9` (4, 8, 12, 16, 24, 32, 48, 72, 112); marketing pages use only these steps. At 900px and up, gutters become 72px and the hero becomes two columns: headline left, the round (cards, hint, verdict, CTA) reading down a 600px right column, minimum height of the viewport minus the header. Mosaic goes from 3 to 6 columns. Touch targets are at least 44px. Safe-area insets pad the header, sticky bar and footer.

## Elevation & Depth

Tonal layering first (field, sheet, band), with soft, warm-tinted shadows only on photo slabs, the crown and the sticky CTA (`--shadow-1/2/3`, all warm-dark, blurred, never offset hard). A fixed film-grain overlay (5% multiply) sits over the whole page.

## Shapes

Pills (999px) for every button and tag; 18px for pick cards; 4px for focus-ring corners; mosaic tiles are square with no radius and a 4px gap. Photos are cropped with `object-fit: cover`; the torn-paper cutouts (bolt, hat) sit `contain` with 4% padding.

## Components

### Buttons
Pill, 44px minimum height (hero CTA 52px, final CTA 56px). Header pill: bone fill, burgundy text, gold-light on hover. Final CTA: burgundy fill, crimson on hover. Sticky CTA: Sidebar Ink fill, bone text, shadow-3. Press scales to 0.97 in 160ms.

### Pick Card (signature)
Crimson-backed 18px photo slab (3:4.6 on mobile, 3:4 desktop) with a Sample tag top left. The winner gets a 44px gold-light crown disc, a 2px gold-light ring and 1.03 scale; the loser dims to 55% and greyscales.

### Phrase Ticker
Ink band with crimson hairlines, italic Playfair phrases separated by gold stars, a 60s linear loop. A Pause/Play pill sits at the left with a fade into the band. Hover or keyboard focus pauses it unless the visitor pressed Play; it also pauses offscreen.

### Mosaic
Square tiles in a tight 4px grid; the first tile spans 2x2. One reveal on first view: a top-down clip-path wipe staggered 40ms per tile.

### Navigation
Header on burgundy: bracket wordmark `[ AURA FIT & CLASH ]` in gold-light caps (the long part hides at 420px and below), a text link, and the header pill. Focus rings are bone on fields and bands.

### Do's and Don'ts

### Do:
- **Do** let the duel be the primary action; Start playing lives in the header, then the sticky bar.
- **Do** use `--space-*`, `--r-*`, `--track-*` and the `--field` roles, not literals.
- **Do** keep the sticky CTA hidden while the hero or final CTA is on screen.
- **Do** show, don't tell: minimal words, with meaning carried by icons, counts, crowns and buttons. Keep only actionable errors and brief AI or third-party disclosures.
- **Do** label sample photos as Sample; no invented players, counts or testimonials.

### Don't:
- **Don't** use `--gold` for text under 24px on burgundy, or for any body text on light paper.
- **Don't** overshoot anything except the crown.
- **Don't** open with a centred headline, a phone mockup, a three-card feature row or a testimonials strip.
- **Don't** use hard offset shadows or real players' photos on public pages.

## Motion

Durations: 160ms (exit, press, fades), 280ms (deal-in, sticky-bar enter), 520ms (crown, card settle, mosaic wipe). Easing is `--ease-expo` (cubic-bezier .16, 1, .3, 1); the sticky bar leaves on a 200ms ease-in. The crown is the only overshoot (cubic-bezier .34, 1.56, .64, 1, the same curve as the app's `--ease-stamp`). The crowned state holds 1100ms between rounds (520ms after the last) so the win registers. Under `prefers-reduced-motion` every transition and animation drops to zero, the ticker stops and wraps as static centred text with no toggle, and the mosaic shows at once.

**The One Overshoot Rule.** Crown only; everything else eases out and stops.
