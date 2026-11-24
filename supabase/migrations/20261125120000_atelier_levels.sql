-- Atelier levels (owner decision 2026-11-24): six levels from lifetime AURA, a calibration quiz
-- and a one-attempt placement check that can skip Chapter I.
--   L0 Observer 0, L1 Stylist 100, L2 Curator 500, L3 Contender 1300, L4 Editorialist 2500, L5 Style Icon 4500.
-- server/aura/rules.py (LEVELS, REWARD_KINDS, PLACEMENT_*) and src/lib/demoStore.js (DEMO_LEVELS)
-- mirror these numbers; server/tests/test_parity.py keeps all three in step.
-- Players have no UPDATE grant on profiles, and this migration adds none: the new profile columns are
-- written only by aura_set_calibration (the player) and aura_record_placement (the server).

-- ---------------------------------------------------------------------------
-- 1-2. The level and rank of a lifetime AURA total.
-- ---------------------------------------------------------------------------

create or replace function public.aura_level_for(p_total integer)
returns integer
language sql
immutable
set search_path = public
as $$
  select case
    when coalesce(p_total, 0) >= 4500 then 5
    when coalesce(p_total, 0) >= 2500 then 4
    when coalesce(p_total, 0) >= 1300 then 3
    when coalesce(p_total, 0) >= 500 then 2
    when coalesce(p_total, 0) >= 100 then 1
    else 0
  end;
$$;

create or replace function public.aura_rank_for(p_level integer)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when p_level >= 5 then 'Style Icon'
    when p_level >= 4 then 'Editorialist'
    when p_level >= 3 then 'Contender'
    when p_level >= 2 then 'Curator'
    when p_level >= 1 then 'Stylist'
    else 'Observer'
  end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Existing players move to the new scale.
-- ---------------------------------------------------------------------------

alter table public.profiles alter column stylist_rank set default 'Observer';
update public.profiles set stylist_rank = public.aura_rank_for(public.aura_level_for(coalesce(aura_points, 0)));

-- ---------------------------------------------------------------------------
-- 4. Ledger kinds: the placement prize and (later) the chapter boss.
-- ---------------------------------------------------------------------------

alter table public.aura_rewards drop constraint if exists aura_rewards_kind_check;
alter table public.aura_rewards add constraint aura_rewards_kind_check
  check (kind in ('vote', 'critique', 'entry', 'streak', 'taste', 'win', 'legacy', 'starter', 'lesson', 'exam', 'photo',
                  'placement', 'boss'));

-- ---------------------------------------------------------------------------
-- 5. Calibration and placement columns. Nullable: nobody has answered yet.
-- ---------------------------------------------------------------------------

alter table public.profiles add column if not exists skill_level smallint;
alter table public.profiles add column if not exists motivation text;
alter table public.profiles add column if not exists aesthetic text;
alter table public.profiles add column if not exists daily_goal text;
alter table public.profiles add column if not exists calibrated_at timestamptz;
alter table public.profiles add column if not exists placement_taken_at timestamptz;
alter table public.profiles add column if not exists placement_passed boolean;

alter table public.profiles drop constraint if exists profiles_skill_level_check;
alter table public.profiles add constraint profiles_skill_level_check check (skill_level between 1 and 4);
alter table public.profiles drop constraint if exists profiles_motivation_check;
alter table public.profiles add constraint profiles_motivation_check
  check (motivation in ('duels', 'eye', 'wardrobe', 'voter'));
alter table public.profiles drop constraint if exists profiles_aesthetic_check;
alter table public.profiles add constraint profiles_aesthetic_check
  check (aesthetic in ('minimalist', 'retro90s', 'cyberstreet', 'editorial'));
alter table public.profiles drop constraint if exists profiles_daily_goal_check;
alter table public.profiles add constraint profiles_daily_goal_check
  check (daily_goal in ('casual', 'regular', 'runway'));

-- ---------------------------------------------------------------------------
-- 6. The player's calibration answers. Again later is allowed; the first time is kept.
-- ---------------------------------------------------------------------------

create or replace function public.aura_set_calibration(p_skill smallint, p_motivation text, p_aesthetic text, p_goal text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  update public.profiles
     set skill_level = p_skill,
         motivation = p_motivation,
         aesthetic = p_aesthetic,
         daily_goal = p_goal,
         calibrated_at = coalesce(calibrated_at, now())
   where id = auth.uid();
end;
$$;
revoke all on function public.aura_set_calibration(smallint, text, text, text) from public, anon;
grant execute on function public.aura_set_calibration(smallint, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. The placement result. Server-only: the server grades, this records and pays.
-- One attempt, only for skill 3 or 4, and never after Chapter I work has been paid.
-- Returns the AURA paid (100 on a pass, otherwise 0).
-- ---------------------------------------------------------------------------

create or replace function public.aura_record_placement(p_user_id uuid, p_passed boolean)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare skill smallint; taken timestamptz;
begin
  select skill_level, placement_taken_at into skill, taken
    from public.profiles where id = p_user_id for update;
  if not found then raise exception 'No such player.'; end if;
  if coalesce(skill, 0) < 3 then raise exception 'The placement check is for skill 3 and 4.'; end if;
  if taken is not null then raise exception 'You already took the placement check.'; end if;
  if exists (
    select 1 from public.aura_rewards
     where user_id = p_user_id and (ref like 'lesson:c1-%' or ref like 'exam:c1-%')
  ) then
    raise exception 'The placement check is for players who have not started Chapter I.';
  end if;
  update public.profiles
     set placement_taken_at = now(), placement_passed = coalesce(p_passed, false)
   where id = p_user_id;
  if coalesce(p_passed, false) then
    return public.aura_grant(p_user_id, 'placement', 'placement', 100);
  end if;
  return 0;
end;
$$;
revoke all on function public.aura_record_placement(uuid, boolean) from public, anon, authenticated;
grant execute on function public.aura_record_placement(uuid, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- 8. Creating a duel needs level 2 (it used to need a passed exam).
-- Everything else is as it was.
-- ---------------------------------------------------------------------------

create or replace function public.aura_create_duel(p_title text, p_theme text, p_duration_hours integer DEFAULT 24, p_max_entries integer DEFAULT 2)
 RETURNS clashes
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare result public.clashes;
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if public.aura_level_for((select aura_points from public.profiles where id = auth.uid())) < 2 then
    raise exception 'Reach level 2 to create a duel.';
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
$function$;

-- 9. aura_create_challenge already checks `aura_level_for(...) < 2`; it now means the new level 2.
