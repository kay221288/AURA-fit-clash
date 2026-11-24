-- Style Academy engine (P1A).
-- 1. aura_grant_lesson: at most 2 new lessons a day (lessons and exams together), and a replay
--    pays nothing and no longer counts as a streak day.
-- 2. Practice votes: the table and the two functions the server already calls
--    (routes/arena.py, state.py). They never reached production: written against the live
--    schema of 2026-11-24, which has neither.

-- ---------------------------------------------------------------------------
-- 1. Lessons: pay once, 2 new a day. p_ref is 'lesson:<lesson id>' or 'exam:<chapter id>'.
-- Returns {"paid", "streak", "replay", "left"}; "left" is the new lessons still open today.
-- ---------------------------------------------------------------------------

create or replace function public.aura_grant_lesson(p_user_id uuid, p_ref text, p_amount integer)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  today date := (now() at time zone 'utc')::date;
  daily_new constant integer := 2; -- rules.LESSONS_PER_DAY
  fresh integer;
  paid integer;
  new_streak integer;
begin
  if p_user_id is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if p_ref is null or p_ref !~ '^(lesson|exam):[a-z0-9-]+$' then
    raise exception 'That is not a lesson.';
  end if;
  if p_amount is null or p_amount not between 1 and 50 then
    raise exception 'That reward is out of range.';
  end if;
  -- The profile lock serialises a player's grants, so two tabs cannot both take the last slot.
  perform 1 from public.profiles where id = p_user_id for update;
  select count(*) into fresh from public.aura_rewards
   where user_id = p_user_id and kind in ('lesson', 'exam') and reward_day = today;
  if exists (select 1 from public.aura_rewards where user_id = p_user_id and ref = p_ref) then
    return json_build_object(
      'paid', 0, 'replay', true, 'left', greatest(0, daily_new - fresh),
      'streak', (select daily_streak from public.profiles where id = p_user_id));
  end if;
  if fresh >= daily_new then
    raise exception 'Two new lessons a day. More tomorrow.';
  end if;
  paid := public.aura_grant(p_user_id, split_part(p_ref, ':', 1), p_ref, p_amount);
  new_streak := public.aura_bump_streak(p_user_id);
  return json_build_object('paid', paid, 'replay', false, 'streak', new_streak, 'left', greatest(0, daily_new - fresh - 1));
end;
$$;
revoke all on function public.aura_grant_lesson(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.aura_grant_lesson(uuid, text, integer) to service_role;

-- ---------------------------------------------------------------------------
-- 2. Practice votes: pairs of AI-made looks (practice/manifest.json) for new players.
-- Look ids are manifest ids, not rows, so the server checks them before calling in.
-- ---------------------------------------------------------------------------

create table if not exists public.aura_practice_votes (
  id uuid primary key default gen_random_uuid(),
  voter_id uuid not null references auth.users(id) on delete cascade,
  left_id text not null,
  right_id text not null,
  winner_id text not null,
  pair_key text not null,
  created_at timestamptz not null default now(),
  constraint aura_practice_vote_once unique (voter_id, pair_key),
  constraint aura_practice_vote_distinct check (left_id <> right_id),
  constraint aura_practice_vote_winner check (winner_id in (left_id, right_id)),
  constraint aura_practice_vote_ids check (left_id ~ '^[A-Za-z0-9_-]{1,64}$' and right_id ~ '^[A-Za-z0-9_-]{1,64}$')
);
create index if not exists aura_practice_votes_pair on public.aura_practice_votes(pair_key);

alter table public.aura_practice_votes enable row level security;
drop policy if exists "Players read their own practice votes" on public.aura_practice_votes;
create policy "Players read their own practice votes" on public.aura_practice_votes
  for select to authenticated using (voter_id = auth.uid());
revoke insert, update, delete on public.aura_practice_votes from anon, authenticated;

-- Same pay and daily cap as a real vote (rules.VOTE_REWARD, rules.VOTE_DAILY_CAP).
create or replace function public.aura_cast_practice_vote(p_user_id uuid, p_left text, p_right text, p_winner text)
returns public.aura_practice_votes
language plpgsql
security definer
set search_path = public
as $$
declare
  result public.aura_practice_votes;
  pair text := least(p_left, p_right) || ':' || greatest(p_left, p_right);
begin
  if p_user_id is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if p_left is null or p_right is null or p_left = p_right or p_winner not in (p_left, p_right) then
    raise exception 'Choose one of the two practice looks.';
  end if;
  begin
    insert into public.aura_practice_votes(voter_id, left_id, right_id, winner_id, pair_key)
    values (p_user_id, p_left, p_right, p_winner, pair)
    returning * into result;
  exception when unique_violation then
    raise exception 'You have already voted on this pair.' using errcode = '23505';
  end;
  perform public.aura_record_daily_activity(p_user_id, null);
  perform public.aura_grant(p_user_id, 'vote', 'practice:' || result.id::text, 2, 15);
  return result;
end;
$$;
revoke all on function public.aura_cast_practice_vote(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.aura_cast_practice_vote(uuid, text, text, text) to service_role;

-- How everyone else picked on a practice pair, after the player has voted on it.
create or replace function public.aura_practice_split(p_pair_key text)
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  mine text;
  total integer;
  same integer;
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  select winner_id into mine from public.aura_practice_votes where voter_id = auth.uid() and pair_key = p_pair_key;
  if mine is null then raise exception 'Vote on this pair first.'; end if;
  select count(*), count(*) filter (where winner_id = mine) into total, same
    from public.aura_practice_votes where pair_key = p_pair_key;
  return json_build_object('picked', same, 'total', total);
end;
$$;
revoke all on function public.aura_practice_split(text) from public, anon;
grant execute on function public.aura_practice_split(text) to authenticated;
