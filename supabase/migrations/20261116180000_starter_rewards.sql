-- Starter rewards and the crowd split.
-- (server/aura/rules.py mirrors STARTER_REWARDS.)
--
-- Additive only: no existing function is replaced and no existing reward changes.

-- ---------------------------------------------------------------------------
-- Starter rewards: +10 first vote, +15 first wardrobe piece, +25 first look.
-- ---------------------------------------------------------------------------
-- Each is one ledger row of kind 'starter' with a fixed ref, so the ledger's
-- unique (user_id, ref) pays it once per player, ever: deleting a piece and
-- adding it again pays nothing. Players from before this change have no
-- starter rows, so they collect each bonus on their next vote, piece or look.

alter table public.aura_rewards drop constraint if exists aura_rewards_kind_check;
alter table public.aura_rewards add constraint aura_rewards_kind_check
  check (kind in ('vote', 'critique', 'entry', 'streak', 'taste', 'win', 'legacy', 'starter'));

-- Votes, pieces and looks are only ever inserted by the game's own functions
-- (aura_cast_vote, aura_add_item, aura_submit_verified_entry), each for
-- the signed-in player, so a row trigger sees exactly the first of each.
-- aura_grant locks the player's profile row; the vote and entry functions
-- already take their submission locks before this fires, the same order as today.
create or replace function public.aura_pay_starter()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_table_name = 'aura_duel_votes' then
    perform public.aura_grant(new.voter_id, 'starter', 'starter:vote', 10);
  elsif tg_table_name = 'items' then
    perform public.aura_grant(new.user_id, 'starter', 'starter:piece', 15);
  elsif tg_table_name = 'submissions' then
    perform public.aura_grant(new.user_id, 'starter', 'starter:look', 25);
  end if;
  return null;
end;
$$;
revoke all on function public.aura_pay_starter() from public, anon, authenticated;

drop trigger if exists aura_starter_vote on public.aura_duel_votes;
create trigger aura_starter_vote after insert on public.aura_duel_votes
  for each row execute function public.aura_pay_starter();

drop trigger if exists aura_starter_piece on public.items;
create trigger aura_starter_piece after insert on public.items
  for each row execute function public.aura_pay_starter();

drop trigger if exists aura_starter_look on public.submissions;
create trigger aura_starter_look after insert on public.submissions
  for each row execute function public.aura_pay_starter();

-- ---------------------------------------------------------------------------
-- The crowd split: how many voters picked the same look as you on one pair.
-- ---------------------------------------------------------------------------
-- Votes are read-self only, so this is the one way to see a pair's totals, and
-- it only answers after the caller has voted on that pair: voting stays blind.
create or replace function public.aura_pair_split(p_left uuid, p_right uuid)
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  pair text := least(p_left::text, p_right::text) || ':' || greatest(p_left::text, p_right::text);
  mine uuid;
  total integer;
  same integer;
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  select winner_submission_id into mine
    from public.aura_duel_votes where voter_id = auth.uid() and pair_key = pair;
  if mine is null then raise exception 'Vote on this pair first.'; end if;
  select count(*), count(*) filter (where winner_submission_id = mine) into total, same
    from public.aura_duel_votes where pair_key = pair;
  return json_build_object('picked', same, 'total', total);
end;
$$;
revoke all on function public.aura_pair_split(uuid, uuid) from public, anon;
grant execute on function public.aura_pair_split(uuid, uuid) to authenticated;
