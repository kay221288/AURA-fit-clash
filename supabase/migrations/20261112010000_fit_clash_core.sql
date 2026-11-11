-- AURA Fit & Clash uses the existing profiles, items, outfits, clashes, and
-- submissions tables. This migration is additive: it keeps existing columns
-- and data, and adds the transactional voting and activity records.

alter table public.profiles
  add column if not exists daily_streak integer not null default 0,
  add column if not exists last_activity_on date,
  add column if not exists avatar_path text;

alter table public.profiles
  alter column style_xp set default 0,
  alter column stylist_rank set default 'Style Seeker',
  alter column aura_points set default 0,
  alter column is_judge set default false,
  alter column dynamic_title set default 'AURA member',
  alter column aura_glitch_level set default 0;

alter table public.clashes
  add column if not exists title text,
  add column if not exists challenge_type text not null default 'community',
  add column if not exists status text not null default 'open',
  add column if not exists max_entries integer not null default 24,
  add column if not exists created_by uuid references auth.users(id) on delete set null,
  add column if not exists winner_submission_id uuid,
  add column if not exists settled_at timestamptz;

alter table public.submissions
  add column if not exists outfit_name text,
  add column if not exists entry_items jsonb not null default '[]'::jsonb,
  add column if not exists match_count integer not null default 0,
  add column if not exists created_at timestamptz not null default now();

update public.clashes
set title = coalesce(title, theme),
    challenge_type = coalesce(challenge_type, 'community'),
    max_entries = coalesce(max_entries, 24)
where title is null;

create or replace function public.aura_handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  begin
    insert into public.profiles(id, username)
    values (new.id, coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'), ''), split_part(new.email, '@', 1)))
    on conflict (id) do nothing;
  exception when unique_violation then
    insert into public.profiles(id, username)
    values (new.id, left(coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'), ''), split_part(new.email, '@', 1)), 32) || '-' || left(new.id::text, 5))
    on conflict (id) do nothing;
  end;
  return new;
end;
$$;

drop trigger if exists aura_auth_user_created on auth.users;
create trigger aura_auth_user_created
  after insert on auth.users
  for each row execute function public.aura_handle_new_user();

create table if not exists public.aura_duel_votes (
  id uuid primary key default gen_random_uuid(),
  voter_id uuid not null references auth.users(id) on delete cascade,
  clash_id uuid not null references public.clashes(id) on delete cascade,
  submission_a uuid not null references public.submissions(id) on delete cascade,
  submission_b uuid not null references public.submissions(id) on delete cascade,
  winner_submission_id uuid not null references public.submissions(id) on delete cascade,
  loser_submission_id uuid not null references public.submissions(id) on delete cascade,
  pair_key text not null,
  history_visible_until timestamptz not null default (now() + interval '7 days'),
  created_at timestamptz not null default now(),
  constraint aura_vote_distinct_entries check (submission_a <> submission_b),
  constraint aura_vote_valid_winner check (winner_submission_id in (submission_a, submission_b)),
  constraint aura_vote_valid_loser check (loser_submission_id in (submission_a, submission_b) and loser_submission_id <> winner_submission_id),
  constraint aura_vote_once_per_voter unique (voter_id, pair_key)
);

create index if not exists aura_duel_votes_pair_idx on public.aura_duel_votes(pair_key);
create index if not exists aura_duel_votes_history_idx on public.aura_duel_votes(voter_id, created_at desc);

create table if not exists public.aura_vote_critiques (
  id uuid primary key default gen_random_uuid(),
  vote_id uuid not null references public.aura_duel_votes(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  tags text[] not null default '{}',
  body text,
  created_at timestamptz not null default now(),
  constraint aura_critique_once_per_vote unique (vote_id, user_id),
  constraint aura_critique_tags check (tags <@ array['color','fit','theme']::text[])
);

create table if not exists public.aura_daily_activity (
  user_id uuid not null references auth.users(id) on delete cascade,
  activity_on date not null default current_date,
  activity_image_url text,
  created_at timestamptz not null default now(),
  primary key (user_id, activity_on)
);

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('aura-media', 'aura-media', false, 8388608, array['image/jpeg','image/png','image/webp']::text[])
on conflict (id) do update set public = false, file_size_limit = 8388608,
  allowed_mime_types = array['image/jpeg','image/png','image/webp']::text[];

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
begin
  insert into public.aura_daily_activity(user_id, activity_on, activity_image_url)
  values (p_user_id, today, p_image_url)
  on conflict (user_id, activity_on) do update set activity_image_url = coalesce(excluded.activity_image_url, aura_daily_activity.activity_image_url);
  if not found then return; end if;

  select last_activity_on, daily_streak
    into previous_day, current_streak
    from public.profiles where id = p_user_id for update;
  update public.profiles
     set daily_streak = case
       when previous_day = today - 1 then coalesce(current_streak, 0) + 1
       when previous_day = today then coalesce(current_streak, 1)
       else 1
     end,
     last_activity_on = today
   where id = p_user_id;
end;
$$;

create or replace function public.aura_log_daily_activity()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare result integer;
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  perform public.aura_record_daily_activity(auth.uid(), null);
  select daily_streak into result from public.profiles where id = auth.uid();
  return coalesce(result, 0);
end;
$$;

create or replace function public.aura_update_profile(p_username text, p_avatar_path text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if nullif(trim(p_username), '') is null then raise exception 'Choose a display name.'; end if;
  update public.profiles
     set username = trim(p_username),
         avatar_path = coalesce(p_avatar_path, avatar_path)
   where id = auth.uid();
  if not found then raise exception 'Profile not found.'; end if;
end;
$$;

create or replace function public.aura_add_item(p_name text, p_category text, p_color text default null, p_image_url text default null)
returns public.items
language plpgsql
security definer
set search_path = public
as $$
declare result public.items;
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if nullif(trim(p_name), '') is null then raise exception 'Give this piece a name.'; end if;
  if p_category not in ('top','bottom','dress','shoes','outerwear','accessory') then
    raise exception 'Choose a valid wardrobe category.';
  end if;
  insert into public.items(user_id, name, category, color, image_url)
  values (auth.uid(), trim(p_name), p_category, nullif(trim(p_color), ''), p_image_url)
  returning * into result;
  perform public.aura_record_daily_activity(auth.uid(), p_image_url);
  return result;
end;
$$;

create or replace function public.aura_save_outfit(p_name text, p_item_ids uuid[])
returns public.outfits
language plpgsql
security definer
set search_path = public
as $$
declare result public.outfits;
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if coalesce(cardinality(p_item_ids), 0) = 0 then raise exception 'Choose at least one item from your wardrobe.'; end if;
  if exists (
    select 1 from unnest(p_item_ids) as chosen(item_id)
    left join public.items i on i.id = chosen.item_id and i.user_id = auth.uid()
    where i.id is null
  ) then raise exception 'Outfits can only use pieces in your own wardrobe.'; end if;
  insert into public.outfits(user_id, name, item_ids, original_creator_id)
  values (auth.uid(), coalesce(nullif(trim(p_name), ''), 'Untitled look'), p_item_ids, auth.uid())
  returning * into result;
  perform public.aura_record_daily_activity(auth.uid(), (select i.image_url from public.items i where i.user_id=auth.uid() and i.id=any(p_item_ids) and i.image_url is not null limit 1));
  return result;
end;
$$;

create or replace function public.aura_create_challenge(p_title text, p_theme text, p_ends_at timestamptz)
returns public.clashes
language plpgsql
security definer
set search_path = public
as $$
declare result public.clashes;
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if p_ends_at <= now() then raise exception 'Choose an end time in the future.'; end if;
  insert into public.clashes(theme, title, is_active, ends_at, challenge_type, max_entries, created_by)
  values (trim(p_theme), trim(p_title), true, p_ends_at, 'duel', 2, auth.uid())
  returning * into result;
  return result;
end;
$$;

drop function if exists public.aura_submit_challenge_entry(uuid, uuid);
create or replace function public.aura_submit_challenge_entry(
  p_clash_id uuid,
  p_outfit_id uuid default null,
  p_item_ids uuid[] default null,
  p_outfit_name text default null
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
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  select * into clash_row from public.clashes where id = p_clash_id for update;
  if not found or not clash_row.is_active or (clash_row.ends_at is not null and clash_row.ends_at <= now()) then
    raise exception 'This challenge has ended.';
  end if;
  if exists (select 1 from public.submissions where clash_id = p_clash_id and user_id = auth.uid()) then
    raise exception 'You already entered this challenge.';
  end if;
  select count(*) into entry_total from public.submissions where clash_id = p_clash_id;
  if entry_total >= coalesce(clash_row.max_entries, 24) then raise exception 'This challenge is full.'; end if;
  if p_outfit_id is null then
    if coalesce(cardinality(p_item_ids), 0) = 0 then raise exception 'Choose at least one piece from your wardrobe.'; end if;
    if exists (
      select 1 from unnest(p_item_ids) as chosen(item_id)
      left join public.items i on i.id = chosen.item_id and i.user_id = auth.uid()
      where i.id is null
    ) then raise exception 'Only clothes from your own wardrobe can be entered.'; end if;
    insert into public.outfits(user_id, name, item_ids, original_creator_id)
    values (auth.uid(), coalesce(nullif(trim(p_outfit_name), ''), 'Challenge look'), p_item_ids, auth.uid())
    returning * into outfit_row;
  else
    select * into outfit_row from public.outfits where id = p_outfit_id and user_id = auth.uid();
    if not found then raise exception 'Choose an outfit you built from your own wardrobe.'; end if;
  end if;
  if coalesce(cardinality(outfit_row.item_ids), 0) = 0 then raise exception 'Choose at least one wardrobe piece.'; end if;
  if exists (
    select 1 from unnest(outfit_row.item_ids) as chosen(item_id)
    left join public.items i on i.id = chosen.item_id and i.user_id = auth.uid()
    where i.id is null
  ) then raise exception 'Only clothes from your own wardrobe can be entered.'; end if;
  insert into public.submissions(clash_id, outfit_id, user_id, elo_rating, win_streak, outfit_name, match_count, entry_items)
  values (p_clash_id, outfit_row.id, auth.uid(), 1000, 0, outfit_row.name, 0,
    coalesce((select jsonb_agg(jsonb_build_object('name', i.name, 'category', i.category, 'color', i.color, 'image_path', i.image_url) order by i.category, i.name)
              from public.items i where i.id=any(outfit_row.item_ids) and i.user_id=auth.uid()), '[]'::jsonb))
  returning * into result;
  if entry_total + 1 >= coalesce(clash_row.max_entries, 24) then
    update public.clashes set status = 'voting' where id = p_clash_id;
  end if;
  return result;
end;
$$;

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
  insert into public.aura_duel_votes(voter_id, clash_id, submission_a, submission_b, winner_submission_id, loser_submission_id, pair_key)
  values (auth.uid(), left_entry.clash_id, p_left, p_right, winner_entry.id, loser_entry.id, pair)
  returning * into result;

  expected_score := 1.0 / (1.0 + power(10.0, (coalesce(loser_entry.elo_rating, 1000) - coalesce(winner_entry.elo_rating, 1000))::double precision / 400.0));
  delta := greatest(1, round(32.0 * (1.0 - expected_score))::integer);
  update public.submissions set elo_rating = coalesce(elo_rating, 1000) + delta, match_count = coalesce(match_count, 0) + 1 where id = winner_entry.id;
  update public.submissions set elo_rating = coalesce(elo_rating, 1000) - delta, match_count = coalesce(match_count, 0) + 1 where id = loser_entry.id;
  return result;
exception when unique_violation then
  raise exception 'You have already voted on this pair.' using errcode = '23505';
end;
$$;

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
  return result;
end;
$$;

create or replace function public.aura_settle_due_challenges()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare due public.clashes; winning_submission uuid; winner_user uuid; settled integer := 0;
begin
  for due in select * from public.clashes where is_active and ends_at is not null and ends_at <= now() for update skip locked loop
    winning_submission := null;
    winner_user := null;
    select s.id, s.user_id into winning_submission, winner_user
    from public.submissions s
    left join public.aura_duel_votes v on v.winner_submission_id = s.id
    where s.clash_id = due.id
    group by s.id, s.user_id, s.elo_rating
    order by count(v.id) desc, s.elo_rating desc, s.created_at asc
    limit 1;
    update public.clashes set is_active = false, status = 'settled', winner_submission_id = winning_submission, settled_at = now() where id = due.id;
    if winner_user is not null then update public.profiles set aura_points = mod(coalesce(aura_points, 0) + 25, 100) where id = winner_user; end if;
    settled := settled + 1;
  end loop;
  return settled;
end;
$$;

create or replace function public.aura_public_vote_totals()
returns table(submission_id uuid, vote_count bigint)
language sql
security definer
set search_path = public
as $$
  select counted.submission_id, count(*)::bigint
  from (
    select winner_submission_id as submission_id from public.aura_duel_votes
    union all
    select loser_submission_id as submission_id from public.aura_duel_votes
  ) counted
  group by counted.submission_id;
$$;

create or replace function public.aura_taste_match()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare cast_total integer; eligible_total integer; matched_total integer;
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  select count(*) into cast_total from public.aura_duel_votes where voter_id = auth.uid();
  if cast_total < 20 then return jsonb_build_object('unlocked', false, 'votes', cast_total); end if;
  with eligible as (
    select pair_key, count(*) as total, count(*) filter (where winner_submission_id = (
      select v2.winner_submission_id from public.aura_duel_votes v2
      where v2.pair_key = v.pair_key group by v2.winner_submission_id
      order by count(*) desc, v2.winner_submission_id asc limit 1
    )) as crowd_winner_votes
    from public.aura_duel_votes v
    group by pair_key
    having count(*) >= 3
  )
  select coalesce(sum((select count(*) from public.aura_duel_votes mine where mine.voter_id = auth.uid() and mine.pair_key = e.pair_key and mine.winner_submission_id = (
            select v2.winner_submission_id from public.aura_duel_votes v2 where v2.pair_key=e.pair_key group by v2.winner_submission_id order by count(*) desc, v2.winner_submission_id asc limit 1
          ))),0), coalesce(sum((select count(*) from public.aura_duel_votes mine where mine.voter_id = auth.uid() and mine.pair_key = e.pair_key)),0)
    into matched_total, eligible_total from eligible e;
  return jsonb_build_object('unlocked', true, 'votes', cast_total, 'eligible_votes', eligible_total,
    'match_percent', case when eligible_total = 0 then null else round(100.0 * matched_total / eligible_total)::integer end);
end;
$$;

-- Owner-only profile and wardrobe reads; voting feeds expose only active entries.
alter table public.profiles enable row level security;
alter table public.items enable row level security;
alter table public.outfits enable row level security;
alter table public.clashes enable row level security;
alter table public.submissions enable row level security;
alter table public.aura_daily_activity enable row level security;
alter table public.aura_duel_votes enable row level security;
alter table public.aura_vote_critiques enable row level security;
alter table storage.objects enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='profiles' and policyname='aura_profiles_read') then
    create policy aura_profiles_read on public.profiles for select to authenticated using (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='profiles' and policyname='aura_profiles_update_self') then
    create policy aura_profiles_update_self on public.profiles for update to authenticated using (id=auth.uid()) with check (id=auth.uid());
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='items' and policyname='aura_items_read_self') then
    create policy aura_items_read_self on public.items for select to authenticated using (user_id=auth.uid());
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='items' and policyname='aura_items_delete_self') then
    create policy aura_items_delete_self on public.items for delete to authenticated using (user_id=auth.uid());
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='outfits' and policyname='aura_outfits_read_self') then
    create policy aura_outfits_read_self on public.outfits for select to authenticated using (user_id=auth.uid());
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='clashes' and policyname='aura_clashes_read') then
    create policy aura_clashes_read on public.clashes for select to authenticated using (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='submissions' and policyname='aura_submissions_read') then
    create policy aura_submissions_read on public.submissions for select to authenticated using (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='aura_duel_votes' and policyname='aura_votes_read_self') then
    create policy aura_votes_read_self on public.aura_duel_votes for select to authenticated using (voter_id=auth.uid());
  end if;
  drop policy if exists aura_votes_feed_read on public.aura_duel_votes;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='aura_vote_critiques' and policyname='aura_critiques_read_self') then
    create policy aura_critiques_read_self on public.aura_vote_critiques for select to authenticated using (user_id=auth.uid());
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='aura_daily_activity' and policyname='aura_daily_read_self') then
    create policy aura_daily_read_self on public.aura_daily_activity for select to authenticated using (user_id=auth.uid());
  end if;
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='aura_media_upload_self') then
    create policy aura_media_upload_self on storage.objects for insert to authenticated with check (bucket_id='aura-media' and (storage.foldername(name))[1]=auth.uid()::text);
  end if;
  drop policy if exists aura_media_read_signed on storage.objects;
  create policy aura_media_read_signed on storage.objects for select to authenticated using (
    bucket_id='aura-media' and (
      (storage.foldername(storage.objects.name))[1]=auth.uid()::text
      or exists (
        select 1 from public.submissions s
        where s.user_id::text=(storage.foldername(storage.objects.name))[1]
          and s.entry_items @> jsonb_build_array(jsonb_build_object('image_path', storage.objects.name))
      )
    )
  );
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='aura_media_delete_self') then
    create policy aura_media_delete_self on storage.objects for delete to authenticated using (bucket_id='aura-media' and (storage.foldername(name))[1]=auth.uid()::text);
  end if;
end $$;

revoke all on function public.aura_record_daily_activity(uuid,text) from public, authenticated;
revoke all on function public.aura_public_vote_totals() from public;
revoke all on function public.aura_add_item(text,text,text,text) from public, anon;
revoke all on function public.aura_save_outfit(text,uuid[]) from public, anon;
revoke all on function public.aura_create_challenge(text,text,timestamptz) from public, anon;
revoke all on function public.aura_submit_challenge_entry(uuid,uuid,uuid[],text) from public, anon;
revoke all on function public.aura_cast_vote(uuid,uuid,uuid) from public, anon;
revoke all on function public.aura_add_vote_critique(uuid,text[],text) from public, anon;
revoke all on function public.aura_settle_due_challenges() from public, anon;
revoke all on function public.aura_taste_match() from public, anon;
revoke all on function public.aura_log_daily_activity() from public, anon;
revoke all on function public.aura_update_profile(text,text) from public, anon;
revoke update on public.profiles from authenticated;
grant select on public.profiles, public.items, public.outfits, public.clashes, public.submissions,
  public.aura_duel_votes, public.aura_vote_critiques, public.aura_daily_activity to authenticated;
grant delete on public.items to authenticated;
grant execute on function public.aura_add_item(text,text,text,text) to authenticated;
grant execute on function public.aura_save_outfit(text,uuid[]) to authenticated;
grant execute on function public.aura_create_challenge(text,text,timestamptz) to authenticated;
grant execute on function public.aura_submit_challenge_entry(uuid,uuid,uuid[],text) to authenticated;
grant execute on function public.aura_cast_vote(uuid,uuid,uuid) to authenticated;
grant execute on function public.aura_add_vote_critique(uuid,text[],text) to authenticated;
grant execute on function public.aura_settle_due_challenges() to authenticated;
grant execute on function public.aura_taste_match() to authenticated;
grant execute on function public.aura_log_daily_activity() to authenticated;
grant execute on function public.aura_update_profile(text,text) to authenticated;
grant execute on function public.aura_public_vote_totals() to authenticated;

do $$
declare target text;
begin
  if not exists (select 1 from pg_publication where pubname='supabase_realtime') then return; end if;
  foreach target in array array[
    'public.profiles','public.items','public.outfits','public.clashes','public.submissions',
    'public.aura_duel_votes','public.aura_vote_critiques','public.aura_daily_activity'
  ] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname='supabase_realtime' and schemaname=split_part(target,'.',1) and tablename=split_part(target,'.',2)
    ) then
      execute format('alter publication supabase_realtime add table %s', target);
    end if;
  end loop;
end $$;
