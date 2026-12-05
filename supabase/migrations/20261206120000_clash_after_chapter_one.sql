-- Clash after Chapter I (owner, 2026-12-06): everyone may vote; entering and creating a clash open once
-- Chapter I is finished (exam passed, or the placement check passed). Players who already had Clash keep it.

-- ---------------------------------------------------------------------------
-- 1. Grandfathering. Players cannot update this column (update on profiles is revoked).
-- ---------------------------------------------------------------------------

alter table public.profiles add column if not exists clash_grandfathered boolean not null default false;

update public.profiles set clash_grandfathered = true where coalesce(aura_points, 0) >= 100;

-- ---------------------------------------------------------------------------
-- 2. aura_grant_lesson, as in 20261204110000, with no daily limit inside Chapter I.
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
  first_bonus constant integer := 90; -- rules.FIRST_LESSON_BONUS
  prior boolean;
  bonus integer := 0;
  chapter_one constant text := '^(lesson:c1-l[0-9]+|exam:c1)$'; -- rules.CHAPTER_ONE_REF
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
  -- Chapter I takes none of the day's slots: a player can finish it in one sitting.
  select count(*) into fresh from public.aura_rewards
   where user_id = p_user_id and kind in ('lesson', 'exam') and reward_day = today
     and ref !~ chapter_one;
  if exists (select 1 from public.aura_rewards where user_id = p_user_id and ref = p_ref) then
    return json_build_object(
      'paid', 0, 'replay', true, 'left', greatest(0, daily_new - fresh),
      'streak', (select daily_streak from public.profiles where id = p_user_id));
  end if;
  if p_ref !~ chapter_one and fresh >= daily_new then
    raise exception 'Two new lessons a day. More tomorrow.';
  end if;
  prior := exists (select 1 from public.aura_rewards where user_id = p_user_id and kind in ('lesson', 'exam'));
  paid := public.aura_grant(p_user_id, split_part(p_ref, ':', 1), p_ref, p_amount);
  -- Kind 'starter', so it takes none of the day's two lesson slots.
  if paid > 0 and not prior and p_ref like 'lesson:%' then
    bonus := public.aura_grant(p_user_id, 'starter', 'starter:lesson', first_bonus);
  end if;
  new_streak := public.aura_bump_streak(p_user_id);
  return json_build_object('paid', paid, 'bonus', bonus, 'replay', false, 'streak', new_streak, 'left', greatest(0, daily_new - fresh - (case when p_ref ~ chapter_one then 0 else 1 end)));
end;
$$;
revoke all on function public.aura_grant_lesson(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.aura_grant_lesson(uuid, text, integer) to service_role;

-- ---------------------------------------------------------------------------
-- 3. aura_create_duel, as in 20261125120000, plus the Chapter I check (rules.clash_open). Players may
-- call it directly, so the rule lives here too. Entering is already server-only.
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
  if not exists (select 1 from public.profiles where id = auth.uid() and (clash_grandfathered or placement_passed))
     and not exists (select 1 from public.aura_rewards where user_id = auth.uid() and ref = 'exam:c1') then
    raise exception 'Finish Chapter I to create a clash.';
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
revoke all on function public.aura_create_duel(text, text, integer, integer) from public, anon;
grant execute on function public.aura_create_duel(text, text, integer, integer) to authenticated;

