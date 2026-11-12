# AURA Fit & Clash

A fashion community app for building a digital wardrobe, styling looks from owned pieces, joining 1v1 challenges, and voting on outfits.

## Run locally

1. Install Node.js 20 or newer.
2. Copy `.env.example` to `.env.local` and add your Supabase publishable key.
3. In the Supabase SQL Editor for the AURA project, run the files in [`supabase/migrations/`](supabase/migrations) in date order: [`20261112010000_fit_clash_core.sql`](supabase/migrations/20261112010000_fit_clash_core.sql) adds the app's activity, voting, and challenge rules to the existing AURA tables, then [`20261112175121_aura_win_reward.sql`](supabase/migrations/20261112175121_aura_win_reward.sql) credits the AURA win reward.
4. In Supabase Storage, create a **private** `aura-media` bucket with an 8 MB limit and JPEG, PNG, and WebP allowed. Add authenticated upload and delete policies limited to the user's own folder. Add an authenticated read policy for the user's own folder and for image paths included in a submitted look. Supabase manages the `storage.objects` table through its Storage controls, separately from the SQL migration.
4. Run `npm install`, then `npm run dev`.

Do not put a database password or service-role key in the frontend. `.env.local` is ignored by Git.

## Competition entries

Players can select individual clothes from their own wardrobe when entering a challenge, or reuse a saved outfit. The database checks wardrobe ownership, the challenge deadline, duplicate entries, and remaining capacity as one transaction. Outfit photos are not sent to a CV or verification service. Selected wardrobe photos appear to signed-in voters as part of the submitted look.

Voting is swipe-first: swipe left for the left look and right for the right look. The X and sparkle buttons and keyboard arrow keys provide the same choices. Vote recording and zero-sum Elo updates happen in one database transaction.

## App rules

- Winners earn 25 AURA points; the meter caps at 100, so a win at the cap holds at 100 instead of wrapping back to 0.
- Taste Match unlocks after 20 votes. A pair needs at least three distinct community votes before it contributes a percentage.
- Vote history is visible for seven days.
- Every account starts at 0 AURA and 0 streak days; daily activity from adding a wardrobe item or saving an outfit advances the streak.

The QR code on the home screen uses the current deployed app URL. It shows a deployment reminder while running locally.
