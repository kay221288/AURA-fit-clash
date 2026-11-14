-- AURA progression: lifetime XP with levels, paid from an idempotent ledger.
--
-- Before: the only reward was +25 for winning a challenge, capped at 100, so
-- four wins ended progression and the core loop (voting) paid nothing.
-- After: votes, critiques, entries, daily streaks, unlocking Taste Match and
-- wins all pay AURA, with daily caps. aura_points is the lifetime total and
-- always equals the sum of aura_rewards. Levels and ranks are derived from it
-- (server/aura/rules.py holds the same numbers and the level curve).

-- Colour and photo are optional in the add-piece form and aura_add_item
-- stores them as null when blank, but the live columns were NOT NULL, so
-- adding a piece without a colour or a photo failed.
alter table public.items alter column color drop not null;
alter table public.items alter column image_url drop not null;

-- ---------------------------------------------------------------------------
-- Ledger
-- ---------------------------------------------------------------------------

create table if not exists public.aura_rewards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('vote', 'critique', 'entry', 'streak', 'taste', 'win', 'legacy')),
  amount integer not null check (amount > 0),
  ref text not null,
  reward_day date not null default ((now() at time zone 'utc')::date),
  created_at timestamptz not null default now(),
  unique (user_id, ref)
);
create index if not exists aura_rewards_daily on public.aura_rewards(user_id, kind, reward_day);
create index if not exists aura_rewards_recent on public.aura_rewards(user_id, created_at desc);

alter table public.aura_rewards enable row level security;
drop policy if exists aura_rewards_read_self on public.aura_rewards;
create policy aura_rewards_read_self on public.aura_rewards for select to authenticated using (user_id = auth.uid());
revoke all on public.aura_rewards from anon, authenticated;
grant select on public.aura_rewards to authenticated;

-- ---------------------------------------------------------------------------
-- Levels: level n -> n+1 costs least(400, 50 * n - 20): 30, 80, 130 ... 400
-- ---------------------------------------------------------------------------

create or replace function public.aura_level_for(p_total integer)
returns integer
language plpgsql
immutable
set search_path = public
as $$
declare remaining integer := greatest(0, coalesce(p_total, 0)); lvl integer := 1;
begin
  while remaining >= least(400, 50 * lvl - 20) loop
    remaining := remaining - least(400, 50 * lvl - 20);
    lvl := lvl + 1;
  end loop;
  return lvl;
end;
$$;

create or replace function public.aura_rank_for(p_level integer)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when p_level >= 15 then 'Fashion Legend'
    when p_level >= 10 then 'Style Icon'
    when p_level >= 6 then 'Tastemaker'
    when p_level >= 3 then 'Trendsetter'
    else 'Style Seeker'
  end;
$$;

-- Pay one reward. Returns the amount paid: 0 when this ref was already paid
-- or the kind's daily cap is used up. Never callable by players.
create or replace function public.aura_grant(
  p_user_id uuid, p_kind text, p_ref text, p_amount integer, p_daily_cap integer default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare today date := (now() at time zone 'utc')::date; paid integer; total integer;
begin
  if p_user_id is null or p_amount <= 0 then return 0; end if;
  -- One lock per player serialises their grants, so caps cannot be raced.
  perform 1 from public.profiles where id = p_user_id for update;
  if p_daily_cap is not null and (
    select count(*) from public.aura_rewards where user_id = p_user_id and kind = p_kind and reward_day = today
  ) >= p_daily_cap then
    return 0;
  end if;
  insert into public.aura_rewards(user_id, kind, amount, ref, reward_day)
  values (p_user_id, p_kind, p_amount, p_ref, today)
  on conflict (user_id, ref) do nothing;
  get diagnostics paid = row_count;
  if paid = 0 then return 0; end if;
  update public.profiles
     set aura_points = coalesce(aura_points, 0) + p_amount
   where id = p_user_id
  returning aura_points into total;
  update public.profiles set stylist_rank = public.aura_rank_for(public.aura_level_for(total)) where id = p_user_id;
  return p_amount;
end;
$$;

-- ---------------------------------------------------------------------------
-- Daily activity pays the streak bonus: 5 x streak day, up to 35 a day.
-- ---------------------------------------------------------------------------

create or replace function public.aura_record_daily_activity(p_user_id uuid, p_image_url text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  today date := (now() at time zone 'utc')::date;
  previous_day date;
  current_streak integer;
  new_streak integer;
  first_today boolean;
begin
  first_today := not exists (select 1 from public.aura_daily_activity where user_id = p_user_id and activity_on = today);
  insert into public.aura_daily_activity(user_id, activity_on, activity_image_url)
  values (p_user_id, today, p_image_url)
  on conflict (user_id, activity_on) do update set activity_image_url = coalesce(excluded.activity_image_url, aura_daily_activity.activity_image_url);

  select last_activity_on, daily_streak into previous_day, current_streak
    from public.profiles where id = p_user_id for update;
  new_streak := case
    when previous_day = today - 1 then coalesce(current_streak, 0) + 1
    when previous_day = today then coalesce(current_streak, 1)
    else 1
  end;
  update public.profiles set daily_streak = new_streak, last_activity_on = today where id = p_user_id;
  if first_today then
    perform public.aura_grant(p_user_id, 'streak', 'streak:' || today::text, 5 * least(greatest(new_streak, 1), 7));
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Votes: +2 for the first 15 a day, +25 once on unlocking Taste Match.
-- Voting now also keeps the daily streak.
-- ---------------------------------------------------------------------------

create or replace function public.aura_cast_vote(p_left uuid, p_right uuid, p_winner uuid)
returns public.aura_duel_votes
language plpgsql
security definer
set search_path = public
as $$
declare
  left_entry public.submissions;
  right_entry public.submissions;
  winner_entry public.submissions;
  loser_entry public.submissions;
  result public.aura_duel_votes;
  pair text;
  delta integer;
  expected_score double precision;
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if p_left = p_right or p_winner not in (p_left, p_right) then raise exception 'Choose one of the two looks.'; end if;
  -- Lock rows in stable order so concurrent votes cannot lose Elo updates.
  perform id from public.submissions where id in (p_left, p_right) order by id for update;
  select * into left_entry from public.submissions where id = p_left;
  select * into right_entry from public.submissions where id = p_right;
  if left_entry.id is null or right_entry.id is null or left_entry.clash_id <> right_entry.clash_id then
    raise exception 'These looks are not in the same challenge.';
  end if;
  if not exists (select 1 from public.clashes c where c.id = left_entry.clash_id and c.is_active and c.status = 'voting' and (c.ends_at is null or c.ends_at > now())) then
    raise exception 'This challenge is no longer accepting votes.';
  end if;
  if left_entry.user_id = auth.uid() or right_entry.user_id = auth.uid() then raise exception 'You cannot vote on your own look.'; end if;
  pair := least(p_left::text, p_right::text) || ':' || greatest(p_left::text, p_right::text);
  winner_entry := case when p_winner = p_left then left_entry else right_entry end;
  loser_entry := case when p_winner = p_left then right_entry else left_entry end;
  begin
    insert into public.aura_duel_votes(voter_id, clash_id, submission_a, submission_b, winner_submission_id, loser_submission_id, pair_key)
    values (auth.uid(), left_entry.clash_id, p_left, p_right, winner_entry.id, loser_entry.id, pair)
    returning * into result;
  exception when unique_violation then
    raise exception 'You have already voted on this pair.' using errcode = '23505';
  end;

  expected_score := 1.0 / (1.0 + power(10.0, (coalesce(loser_entry.elo_rating, 1000) - coalesce(winner_entry.elo_rating, 1000))::double precision / 400.0));
  delta := greatest(1, round(32.0 * (1.0 - expected_score))::integer);
  update public.submissions set elo_rating = coalesce(elo_rating, 1000) + delta, match_count = coalesce(match_count, 0) + 1 where id = winner_entry.id;
  update public.submissions set elo_rating = coalesce(elo_rating, 1000) - delta, match_count = coalesce(match_count, 0) + 1 where id = loser_entry.id;

  perform public.aura_record_daily_activity(auth.uid(), null);
  perform public.aura_grant(auth.uid(), 'vote', 'vote:' || result.id::text, 2, 15);
  if (select count(*) from public.aura_duel_votes where voter_id = auth.uid()) >= 20 then
    perform public.aura_grant(auth.uid(), 'taste', 'taste', 25);
  end if;
  return result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Critiques: +1 for the first 10 a day, only when they say something.
-- ---------------------------------------------------------------------------

create or replace function public.aura_add_vote_critique(p_vote_id uuid, p_tags text[], p_body text default null)
returns public.aura_vote_critiques
language plpgsql
security definer
set search_path = public
as $$
declare result public.aura_vote_critiques;
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if not exists (select 1 from public.aura_duel_votes where id = p_vote_id and voter_id = auth.uid()) then
    raise exception 'Vote first before leaving a critique.';
  end if;
  insert into public.aura_vote_critiques(vote_id, user_id, tags, body)
  values (p_vote_id, auth.uid(), coalesce(p_tags, '{}'), nullif(trim(p_body), ''))
  returning * into result;
  if coalesce(cardinality(result.tags), 0) > 0 or result.body is not null then
    perform public.aura_grant(auth.uid(), 'critique', 'critique:' || p_vote_id::text, 1, 10);
  end if;
  return result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Entries: +10 for the first 3 a day. Entering also keeps the streak.
-- ---------------------------------------------------------------------------

create or replace function public.aura_submit_verified_entry(
  p_user_id uuid,
  p_clash_id uuid,
  p_outfit_id uuid default null,
  p_item_ids uuid[] default null,
  p_outfit_name text default null,
  p_worn_photo_path text default null,
  p_verification jsonb default null
)
returns public.submissions
language plpgsql
security definer
set search_path = public
as $$
declare
  result public.submissions;
  outfit_row public.outfits;
  clash_row public.clashes;
  entry_total integer;
begin
  if p_user_id is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if p_worn_photo_path is not null and p_worn_photo_path not like p_user_id::text || '/worn/%' then
    raise exception 'That photo does not belong to this player.';
  end if;
  select * into clash_row from public.clashes where id = p_clash_id for update;
  if not found or not clash_row.is_active or (clash_row.ends_at is not null and clash_row.ends_at <= now()) then
    raise exception 'This challenge has ended.';
  end if;
  if clash_row.status <> 'open'
     or (clash_row.entries_close_at is not null and clash_row.entries_close_at <= now()) then
    raise exception 'Entries for this challenge are closed.';
  end if;
  if exists (select 1 from public.submissions where clash_id = p_clash_id and user_id = p_user_id) then
    raise exception 'You already entered this challenge.';
  end if;
  select count(*) into entry_total from public.submissions where clash_id = p_clash_id;
  if entry_total >= coalesce(clash_row.max_entries, 24) then raise exception 'This challenge is full.'; end if;
  if p_outfit_id is null then
    if coalesce(cardinality(p_item_ids), 0) = 0 then raise exception 'Choose at least one piece from your wardrobe.'; end if;
    if exists (
      select 1 from unnest(p_item_ids) as chosen(item_id)
      left join public.items i on i.id = chosen.item_id and i.user_id = p_user_id
      where i.id is null
    ) then raise exception 'Only clothes from your own wardrobe can be entered.'; end if;
    insert into public.outfits(user_id, name, item_ids, original_creator_id)
    values (p_user_id, coalesce(nullif(trim(p_outfit_name), ''), 'Challenge look'), p_item_ids, p_user_id)
    returning * into outfit_row;
  else
    select * into outfit_row from public.outfits where id = p_outfit_id and user_id = p_user_id;
    if not found then raise exception 'Choose an outfit you built from your own wardrobe.'; end if;
  end if;
  if coalesce(cardinality(outfit_row.item_ids), 0) = 0 then raise exception 'Choose at least one wardrobe piece.'; end if;
  if exists (
    select 1 from unnest(outfit_row.item_ids) as chosen(item_id)
    left join public.items i on i.id = chosen.item_id and i.user_id = p_user_id
    where i.id is null
  ) then raise exception 'Only clothes from your own wardrobe can be entered.'; end if;
  insert into public.submissions(clash_id, outfit_id, user_id, elo_rating, win_streak, outfit_name, match_count,
                                 entry_items, worn_photo_path, verification)
  values (p_clash_id, outfit_row.id, p_user_id, 1000, 0, outfit_row.name, 0,
    coalesce((select jsonb_agg(jsonb_build_object('name', i.name, 'category', i.category, 'color', i.color, 'image_path', i.image_url) order by i.category, i.name)
              from public.items i where i.id = any(outfit_row.item_ids) and i.user_id = p_user_id), '[]'::jsonb),
    p_worn_photo_path, p_verification)
  returning * into result;
  if entry_total + 1 >= coalesce(clash_row.max_entries, 24) then
    update public.clashes set status = 'voting' where id = p_clash_id;
  end if;
  perform public.aura_record_daily_activity(p_user_id, null);
  perform public.aura_grant(p_user_id, 'entry', 'entry:' || result.id::text, 10, 3);
  return result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Settlement: a winner needs 2+ entries and 2+ votes in the challenge, and
-- earns 30 + 5 per look in it (up to 10 looks): 40 for a duel, 80 at most.
-- ---------------------------------------------------------------------------

create or replace function public.aura_settle_due_challenges()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare due public.clashes; winning_submission uuid; winner_user uuid; entry_total integer; vote_total integer; settled integer := 0;
begin
  for due in select * from public.clashes where is_active and ends_at is not null and ends_at <= now() for update skip locked loop
    winning_submission := null;
    winner_user := null;
    select count(*) into entry_total from public.submissions where clash_id = due.id;
    select count(*) into vote_total from public.aura_duel_votes v
      join public.submissions s on s.id = v.winner_submission_id where s.clash_id = due.id;
    if entry_total >= 2 and vote_total >= 2 then
      select s.id, s.user_id into winning_submission, winner_user
      from public.submissions s
      left join public.aura_duel_votes v on v.winner_submission_id = s.id
      where s.clash_id = due.id
      group by s.id, s.user_id, s.elo_rating
      order by count(v.id) desc, s.elo_rating desc, s.created_at asc
      limit 1;
    end if;
    update public.clashes set is_active = false, status = 'settled', winner_submission_id = winning_submission, settled_at = now() where id = due.id;
    if winner_user is not null then
      perform public.aura_grant(winner_user, 'win', 'win:' || due.id::text, 30 + 5 * least(entry_total, 10));
    end if;
    settled := settled + 1;
  end loop;
  return settled;
end;
$$;

-- ---------------------------------------------------------------------------
-- Backfill: existing AURA becomes a legacy ledger row; ranks are recomputed.
-- ---------------------------------------------------------------------------

insert into public.aura_rewards(user_id, kind, amount, ref)
select id, 'legacy', aura_points, 'legacy' from public.profiles where coalesce(aura_points, 0) > 0
on conflict (user_id, ref) do nothing;
update public.profiles set stylist_rank = public.aura_rank_for(public.aura_level_for(coalesce(aura_points, 0)));

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function public.aura_grant(uuid,text,text,integer,integer) from public, anon, authenticated;
revoke all on function public.aura_record_daily_activity(uuid,text) from public, anon, authenticated;
revoke all on function public.aura_submit_verified_entry(uuid,uuid,uuid,uuid[],text,text,jsonb) from public, anon, authenticated;
grant execute on function public.aura_submit_verified_entry(uuid,uuid,uuid,uuid[],text,text,jsonb) to service_role;
revoke all on function public.aura_settle_due_challenges() from public, anon, authenticated;
grant execute on function public.aura_settle_due_challenges() to service_role;
revoke all on function public.aura_cast_vote(uuid,uuid,uuid) from public, anon;
grant execute on function public.aura_cast_vote(uuid,uuid,uuid) to authenticated;
revoke all on function public.aura_add_vote_critique(uuid,text[],text) from public, anon;
grant execute on function public.aura_add_vote_critique(uuid,text[],text) to authenticated;
grant execute on function public.aura_level_for(integer) to authenticated;
grant execute on function public.aura_rank_for(integer) to authenticated;
