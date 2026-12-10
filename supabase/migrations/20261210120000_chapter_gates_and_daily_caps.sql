-- Chapter progression & daily caps (owner, 2026-12-10):
-- 1. Real Clash voting opens after Chapter I (exam:c1, placement_passed, or clash_grandfathered).
-- 2. Entering and creating clashes open after Chapter II (exam:c2, or clash_grandfathered).
-- 3. Practice / fake voting is capped at 3 per UTC day (rules.PRACTICE_VOTE_DAILY_CAP).
-- 4. Players can finish at most 1 chapter per UTC day (rules.CHAPTERS_PER_DAY).

-- ---------------------------------------------------------------------------
-- 1. aura_grant_lesson: enforce 1 chapter finished per UTC day.
-- ---------------------------------------------------------------------------

create or replace function public.aura_grant_lesson(p_user_id uuid, p_ref text, p_amount integer)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  today date := (now() at time zone 'utc')::date;
  target_ch text;
  done_today_ch text;
  paid integer;
  new_streak integer;
  first_bonus constant integer := 90; -- rules.FIRST_LESSON_BONUS
  prior boolean;
  bonus integer := 0;
begin
  if p_user_id is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if p_ref is null or p_ref !~ '^(lesson|exam):[a-z0-9-]+$' then
    raise exception 'That is not a lesson.';
  end if;
  if p_amount is null or p_amount not between 1 and 50 then
    raise exception 'That reward is out of range.';
  end if;
  perform 1 from public.profiles where id = p_user_id for update;

  target_ch := split_part(split_part(p_ref, ':', 2), '-', 1);

  if exists (select 1 from public.aura_rewards where user_id = p_user_id and ref = p_ref) then
    return json_build_object(
      'paid', 0, 'replay', true,
      'left', case when exists (select 1 from public.aura_rewards where user_id = p_user_id and kind = 'exam' and reward_day = today) then 0 else 1 end,
      'streak', (select daily_streak from public.profiles where id = p_user_id));
  end if;

  -- If the player already finished a chapter today (passed an exam today) or worked on a different
  -- chapter today, block starting a second chapter until tomorrow.
  select split_part(split_part(ref, ':', 2), '-', 1) into done_today_ch
    from public.aura_rewards
   where user_id = p_user_id and kind = 'exam' and reward_day = today
   limit 1;
  if done_today_ch is not null and done_today_ch <> target_ch then
    raise exception 'One chapter a day. More tomorrow.';
  end if;
  if exists (
    select 1 from public.aura_rewards
     where user_id = p_user_id and kind in ('lesson', 'exam') and reward_day = today
       and split_part(split_part(ref, ':', 2), '-', 1) <> target_ch
  ) then
    raise exception 'One chapter a day. More tomorrow.';
  end if;

  prior := exists (select 1 from public.aura_rewards where user_id = p_user_id and kind in ('lesson', 'exam'));
  paid := public.aura_grant(p_user_id, split_part(p_ref, ':', 1), p_ref, p_amount);
  if paid > 0 and not prior and p_ref like 'lesson:%' then
    bonus := public.aura_grant(p_user_id, 'starter', 'starter:lesson', first_bonus);
  end if;
  new_streak := public.aura_bump_streak(p_user_id);
  return json_build_object(
    'paid', paid, 'bonus', bonus, 'replay', false, 'streak', new_streak,
    'left', case when p_ref like 'exam:%' then 0 else 1 end);
end;
$$;
revoke all on function public.aura_grant_lesson(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.aura_grant_lesson(uuid, text, integer) to service_role;

-- ---------------------------------------------------------------------------
-- 2. aura_cast_practice_vote: cap practice/fake voting at 3 per UTC day.
-- ---------------------------------------------------------------------------

create or replace function public.aura_cast_practice_vote(p_user_id uuid, p_left text, p_right text, p_winner text)
returns public.aura_practice_votes
language plpgsql
security definer
set search_path = public
as $$
declare
  result public.aura_practice_votes;
  today date := (now() at time zone 'utc')::date;
  daily_cap constant integer := 3; -- rules.PRACTICE_VOTE_DAILY_CAP
  used integer;
  pair text := least(p_left, p_right) || ':' || greatest(p_left, p_right);
begin
  if p_user_id is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if p_left is null or p_right is null or p_left = p_right or p_winner not in (p_left, p_right) then
    raise exception 'Choose one of the two practice looks.';
  end if;
  perform 1 from public.profiles where id = p_user_id for update;
  select count(*) into used from public.aura_practice_votes
   where voter_id = p_user_id and (created_at at time zone 'utc')::date = today;
  if used >= daily_cap then
    raise exception 'Three practice votes a day. Finish Chapter I for live clashes.';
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

-- ---------------------------------------------------------------------------
-- 3. aura_create_duel: require Chapter II (exam:c2) or clash_grandfathered.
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
  if not exists (select 1 from public.profiles where id = auth.uid() and clash_grandfathered)
     and not exists (select 1 from public.aura_rewards where user_id = auth.uid() and ref = 'exam:c2') then
    raise exception 'Finish Chapter II to create a clash.';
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
