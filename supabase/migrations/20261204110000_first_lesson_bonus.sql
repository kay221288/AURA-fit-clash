-- Day-one unlock (owner, 2026-12-04): a player's first lesson also pays a one-time 90 AURA, so
-- level 1 (100 AURA: the Wardrobe and Clash) opens on the first day.

-- ---------------------------------------------------------------------------
-- 1. aura_grant_lesson, as in 20261124160000, plus the bonus. Returns "bonus" too.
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
  prior := exists (select 1 from public.aura_rewards where user_id = p_user_id and kind in ('lesson', 'exam'));
  paid := public.aura_grant(p_user_id, split_part(p_ref, ':', 1), p_ref, p_amount);
  -- Kind 'starter', so it takes none of the day's two lesson slots.
  if paid > 0 and not prior and p_ref like 'lesson:%' then
    bonus := public.aura_grant(p_user_id, 'starter', 'starter:lesson', first_bonus);
  end if;
  new_streak := public.aura_bump_streak(p_user_id);
  return json_build_object('paid', paid, 'bonus', bonus, 'replay', false, 'streak', new_streak, 'left', greatest(0, daily_new - fresh - 1));
end;
$$;
revoke all on function public.aura_grant_lesson(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.aura_grant_lesson(uuid, text, integer) to service_role;

-- ---------------------------------------------------------------------------
-- 2. Players who already finished a lesson and are still below level 1 get it now.
--    aura_grant keeps aura_points and the rank in step, and pays a ref only once.
-- ---------------------------------------------------------------------------

select public.aura_grant(p.id, 'starter', 'starter:lesson', 90)
  from public.profiles p
 where coalesce(p.aura_points, 0) < 100
   and exists (select 1 from public.aura_rewards r where r.user_id = p.id and r.kind in ('lesson', 'exam'));
