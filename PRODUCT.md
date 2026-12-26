# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Fashion-curious adults, roughly 18–35, who are into style and want honest feedback on what they already own. They often arrive on a phone, from a link a friend shared, and they decide in seconds whether to stay.

## Product Purpose
AURA Fit & Clash turns style into a game. Players build a digital wardrobe from photos of their own clothes, style looks from those pieces, and enter 1v1 duels and weekly themed challenges. Other players vote, and the winners earn AURA points, levels and streaks. Success means a new player votes, builds a first look, and comes back to defend it.

## Positioning
Style as a game you play with real people: duels, votes, levels and streaks. Votes are on real outfits, because every entry is built only from pieces in the player's wardrobe and shown in a worn mirror photo that an AI check compares with those pieces.

## Operating Context
- Mostly mobile web, often inside social apps' in-app browsers when opened from a shared link.
- Players use the app in short sessions: a few votes, a mirror photo for the daily streak, then checking whether a duel has been won.
- A first-run tutorial teaches the loop: add a piece, build a look, vote in a practice clash, enter a challenge.

## Capabilities and Constraints
- **Wardrobe & Clean Fit AI Regeneration:** photos are validated, EXIF is stripped, and players can regenerate messy garment photos into clean 3:4 studio cutouts via the **paid Google Gemini Image API** (`gemini-2.5-flash-image`, 1 Clean Fit Coin per garment — 1 free daily + paid packs, auto-refunded on failure), while keeping the original photo for Fit-Check (with optional FashionCLIP catalog suggestions). The AI is optional; an outage never blocks an upload.
- **Fair entries:** an entry needs a worn photo, which is checked against the chosen pieces. Only a clear AI "fail" rejects an entry.
- **Voting:** Elo-rated duels. Voting is free, and critique tags pay small AURA rewards.
- **Duels:** creating one needs level 3. Themed challenges are generated weekly.
- **Erasing a saved look** hides it; its clash entries and votes stay.
- **Stack:** vanilla JS + Vite front end; a Python FastAPI server that serves the API and the built site; Supabase Postgres with every rule in SQL. The project must stay at least 50% Python on GitHub.

## Brand Commitments
- Name: "AURA Fit & Clash" (AURA is also the points currency).
- Voice: show, don't tell. Minimal words; icons, counts, bars and buttons carry the meaning. Keep only short, actionable errors and brief AI or third-party disclosures (Google Gemini, remove.bg).
- Existing assets: the sparkle mark (favicon), the self-hosted Playfair Display font, and the torn-paper artwork in `public/media` (`bolt`, `hat`, `grey`, `burg`).

## Evidence on Hand
- **None to show:** no player counts, testimonials, press or partner logos. None may be invented.
- **Usable imagery:** Pexels-licensed photos in `public/media` (hero, inset) and `public/tutorial` (six sample looks, labelled as samples, not players' entries). Credits are in `public/media/CREDITS.md`.
- Real players' photos are private (signed URLs) and must not appear on public pages.

## Product Principles
1. Play before explaining: let people vote or tap first, then reveal the rule.
2. Real outfits only: never imply a catalog, shopping, or styled photoshoots.
3. Rules live where they can't be cheated: the browser displays, the server and database decide.
4. AI helps and never gatekeeps: it degrades quietly and is always disclosed.
5. Few words: if a screen needs a paragraph, the design isn't done.

## Accessibility & Inclusion
- Every gesture (swipe, double-tap) has a visible button equivalent.
- `prefers-reduced-motion` is honored everywhere.
- Text meets WCAG AA contrast on the burgundy palette, and pages work at 375px with no horizontal scroll.
