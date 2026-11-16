-- Practice duels: AI-generated event looks (see practice/README.md) that a new
-- player judges while fewer than two real duels are open. A practice vote pays
-- like a real vote (same 2 AURA, same daily cap of 15) plus the first-vote
-- starter reward, but never touches Elo or any submission.
create table if not exists public.aura_practice_votes (
  id uuid primary key default gen_random_uuid(),
  voter_id uuid not null references public.profiles(id) on delete cascade,
  pair_key text not null,
  winner text not null,
  loser text not null,
  created_at timestamptz not null default now(),
  unique (voter_id, pair_key)
);
alter table public.aura_practice_votes enable row level security;
drop policy if exists "practice votes: read own" on public.aura_practice_votes;
create policy "practice votes: read own" on public.aura_practice_votes
  for select to authenticated using (voter_id = auth.uid());
-- No insert policy: rows are written only by aura_cast_practice_vote.

-- Server-only: the API checks the ids against the practice manifest and passes the
-- user id from the validated token, so players cannot call it with made-up looks.
create or replace function public.aura_cast_practice_vote(p_user_id uuid, p_left text, p_right text, p_winner text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := p_user_id;
  pair text;
  loser text;
  new_id uuid;
begin
  if uid is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if p_left !~ '^[a-z]+-[0-9]{2}$' or p_right !~ '^[a-z]+-[0-9]{2}$'
     or p_left = p_right or p_winner not in (p_left, p_right) then
    raise exception 'Choose one of the two looks.';
  end if;
  pair := least(p_left, p_right) || ':' || greatest(p_left, p_right);
  loser := case when p_winner = p_left then p_right else p_left end;
  begin
    insert into public.aura_practice_votes(voter_id, pair_key, winner, loser)
    values (uid, pair, p_winner, loser)
    returning id into new_id;
  exception when unique_violation then
    raise exception 'You have already voted on this pair.' using errcode = '23505';
  end;
  perform public.aura_record_daily_activity(uid, null);
  perform public.aura_grant(uid, 'vote', 'practice:' || new_id::text, 2, 15);
  perform public.aura_grant(uid, 'starter', 'starter:vote', 10);
  return jsonb_build_object('id', new_id, 'pair_key', pair);
end;
$$;
revoke all on function public.aura_cast_practice_vote(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.aura_cast_practice_vote(uuid, text, text, text) to service_role;

-- The crowd split for one practice pair, only after the caller has voted on it.
create or replace function public.aura_practice_split(p_pair_key text)
returns jsonb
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
  select winner into mine from public.aura_practice_votes where voter_id = auth.uid() and pair_key = p_pair_key;
  if mine is null then raise exception 'Vote on this pair first.'; end if;
  select count(*), count(*) filter (where winner = mine) into total, same
    from public.aura_practice_votes where pair_key = p_pair_key;
  return jsonb_build_object('picked', same, 'total', total);
end;
$$;
revoke all on function public.aura_practice_split(text) from public, anon;
grant execute on function public.aura_practice_split(text) to authenticated;
