-- Indexes for the columns the app filters and sorts on. Production had only primary keys on these
-- tables (checked 2026-12-11), so /api/state, voting and the minute-by-minute pg_cron jobs scan whole tables.
-- Harmless on today's tiny tables; they matter once there are thousands of players.

create index if not exists items_user_created_idx on public.items(user_id, created_at desc);
create index if not exists outfits_user_created_idx on public.outfits(user_id, created_at desc);
create index if not exists submissions_clash_idx on public.submissions(clash_id);
create index if not exists clashes_open_idx on public.clashes(status, ends_at) where is_active;
create index if not exists aura_duel_votes_clash_idx on public.aura_duel_votes(clash_id);
create index if not exists aura_duel_votes_winner_idx on public.aura_duel_votes(winner_submission_id);
create index if not exists aura_duel_votes_loser_idx on public.aura_duel_votes(loser_submission_id);
create index if not exists aura_vote_critiques_user_idx on public.aura_vote_critiques(user_id);
