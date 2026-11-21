-- The daily streak grows only from a mirror outfit photo (owner decision 2026-11-22).
-- A photo counts if it is a "Today's fit" upload (POST /api/mirror, aura_record_mirror)
-- or the mirror shot of a clash entry (the trigger below). Votes and wardrobe pieces
-- still log activity but no longer keep the streak or pay the streak bonus.
-- There is no AI check: any photo counts once it passes images.prepare_upload.
-- Creating a duel now needs level 3 (it was level 2: players got there on day one).
-- server/aura/rules.py mirrors DUEL_MIN_LEVEL, streak_after and streak_now.

-- ---------------------------------------------------------------------------
-- Mirror photos: the profile gallery, and the only thing that moves the streak.
-- ---------------------------------------------------------------------------

alter table public.profiles add column if not exists last_mirror_on date;

create table if not exists public.aura_mirror_photos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  image_path text not null unique,
  taken_on date not null default (now() at time zone 'utc')::date,
  created_at timestamptz not null default now(),
  constraint aura_mirror_photos_own_folder check (image_path like user_id::text || '/worn/%')
);
create index if not exists aura_mirror_photos_user_idx on public.aura_mirror_photos(user_id, created_at desc);

alter table public.aura_mirror_photos enable row level security;
drop policy if exists aura_mirror_photos_read_self on public.aura_mirror_photos;
create policy aura_mirror_photos_read_self on public.aura_mirror_photos
  for select to authenticated using (user_id = auth.uid());
-- Rows are written only by aura_record_mirror (security definer).
revoke all on public.aura_mirror_photos from public, anon, authenticated;
grant select on public.aura_mirror_photos to authenticated;

-- ---------------------------------------------------------------------------
-- One mirror photo: save it, move the streak, pay the day's bonus once.
-- Server-only: the server passes the user id from the validated token.
-- Returns the streak after this photo.
-- ---------------------------------------------------------------------------

create or replace function public.aura_record_mirror(p_user_id uuid, p_image_path text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  today date := (now() at time zone 'utc')::date;
  previous_day date;
  current_streak integer;
  new_streak integer;
begin
  if p_user_id is null or p_image_path is null or p_image_path not like p_user_id::text || '/worn/%' then
    raise exception 'That photo is not in your mirror folder.';
  end if;
  insert into public.aura_mirror_photos(user_id, image_path, taken_on)
  values (p_user_id, p_image_path, today)
  on conflict (image_path) do nothing;

  select last_mirror_on, daily_streak into previous_day, current_streak
    from public.profiles where id = p_user_id for update;
  new_streak := case
    when previous_day = today then greatest(coalesce(current_streak, 1), 1)
    when previous_day = today - 1 then coalesce(current_streak, 0) + 1
    else 1
  end;
  update public.profiles set daily_streak = new_streak, last_mirror_on = today where id = p_user_id;
  -- The ref makes this once a day, whatever else happened today.
  perform public.aura_grant(p_user_id, 'streak', 'streak:' || today::text, 5 * least(greatest(new_streak, 1), 7));
  return new_streak;
end;
$$;
revoke all on function public.aura_record_mirror(uuid, text) from public, anon, authenticated;
grant execute on function public.aura_record_mirror(uuid, text) to service_role;

-- A clash entry's mirror shot counts too.
create or replace function public.aura_mirror_from_entry()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.worn_photo_path like new.user_id::text || '/worn/%' then
    perform public.aura_record_mirror(new.user_id, new.worn_photo_path);
  end if;
  return null;
end;
$$;
revoke all on function public.aura_mirror_from_entry() from public, anon, authenticated;

drop trigger if exists aura_entry_mirror on public.submissions;
create trigger aura_entry_mirror after insert on public.submissions
  for each row when (new.worn_photo_path is not null)
  execute function public.aura_mirror_from_entry();

-- ---------------------------------------------------------------------------
-- Votes and pieces keep calling this; it now only logs the day.
-- ---------------------------------------------------------------------------

create or replace function public.aura_record_daily_activity(p_user_id uuid, p_image_url text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare today date := (now() at time zone 'utc')::date;
begin
  insert into public.aura_daily_activity(user_id, activity_on, activity_image_url)
  values (p_user_id, today, p_image_url)
  on conflict (user_id, activity_on) do update set activity_image_url = coalesce(excluded.activity_image_url, aura_daily_activity.activity_image_url);
end;
$$;

-- ---------------------------------------------------------------------------
-- Duels: level 3 to create one. Otherwise unchanged from 20261121120000_clash_duration.sql.
-- ---------------------------------------------------------------------------

create or replace function public.aura_create_duel(
  p_title text,
  p_theme text,
  p_duration_hours integer default 24,
  p_max_entries integer default 2
)
returns public.clashes
language plpgsql
security definer
set search_path = public
as $$
declare result public.clashes;
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if public.aura_level_for((select aura_points from public.profiles where id = auth.uid())) < 3 then
    raise exception 'Reach level 3 to create a duel.';
  end if;
  if p_max_entries is null or p_max_entries < 2 or p_max_entries > 10 then
    raise exception 'A duel takes 2 to 10 players.';
  end if;
  if p_duration_hours is null or p_duration_hours not in (1, 6, 24, 72, 168) then
    raise exception 'Choose a clash length: 1h, 6h, 24h, 3 days or 7 days.';
  end if;
  insert into public.clashes(theme, title, is_active, ends_at, entries_close_at, duration, challenge_type, max_entries, created_by)
  values (trim(p_theme), trim(p_title), true, null, now() + interval '7 days',
          make_interval(hours => p_duration_hours), 'duel', p_max_entries, auth.uid())
  returning * into result;
  return result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Backfill: every entry's mirror shot joins the gallery, and each streak is
-- rebuilt from mirror days alone. No AURA is paid or taken back.
-- ---------------------------------------------------------------------------

insert into public.aura_mirror_photos(user_id, image_path, taken_on, created_at)
select user_id, worn_photo_path, (created_at at time zone 'utc')::date, created_at
  from public.submissions
 where worn_photo_path like user_id::text || '/worn/%'
on conflict (image_path) do nothing;

with days as (
  select distinct user_id, taken_on from public.aura_mirror_photos
), runs as (
  select user_id, taken_on, taken_on - (row_number() over (partition by user_id order by taken_on))::integer as run
    from days
), latest as (
  select distinct on (user_id) user_id,
         max(taken_on) over (partition by user_id, run) as last_day,
         count(*) over (partition by user_id, run) as length
    from runs
   order by user_id, taken_on desc
)
update public.profiles p
   set last_mirror_on = latest.last_day, daily_streak = latest.length
  from latest
 where p.id = latest.user_id;

update public.profiles set daily_streak = 0
 where last_mirror_on is null and daily_streak <> 0;
