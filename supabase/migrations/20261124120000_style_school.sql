-- Style School: Duolingo-style fashion lessons and a unit exam (owner decision 2026-11-24).
-- A completed lesson pays 10 AURA once, a passed exam 40 once, and each one counts as a
-- streak day, as a mirror photo does. A mirror photo now also pays a 5 AURA bonus once a day.
-- Critiques may tag the five style rules. Lesson content is not in the database: the server
-- serves the manifest and only the ledger refs (lesson:<id>, exam:<unit>) are stored.
-- server/aura/rules.py mirrors LESSON_REWARD, EXAM_REWARD, EXAM_PASS, PHOTO_BONUS and the tags.

-- ---------------------------------------------------------------------------
-- Ledger kinds: lessons, exams and the mirror photo bonus.
-- ---------------------------------------------------------------------------

alter table public.aura_rewards drop constraint if exists aura_rewards_kind_check;
alter table public.aura_rewards add constraint aura_rewards_kind_check
  check (kind in ('vote', 'critique', 'entry', 'streak', 'taste', 'win', 'legacy', 'starter', 'lesson', 'exam', 'photo'));

-- Critique tags: the five style rules. 'theme' stays valid for existing rows.
-- (aura_add_vote_critique has no tag list of its own, so only the constraint changes.)
alter table public.aura_vote_critiques drop constraint if exists aura_critique_tags;
alter table public.aura_vote_critiques add constraint aura_critique_tags
  check (tags <@ array['color', 'proportion', 'silhouette', 'fit', 'occasion', 'theme']::text[]);

-- ---------------------------------------------------------------------------
-- The streak: moved out of aura_record_mirror so lessons and exams share it.
-- ---------------------------------------------------------------------------

comment on column public.profiles.last_mirror_on is
  'The last streak day: a lesson, a passed exam or a mirror photo. The name is kept for compatibility.';

create or replace function public.aura_bump_streak(p_user_id uuid)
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
revoke all on function public.aura_bump_streak(uuid) from public, anon, authenticated;
grant execute on function public.aura_bump_streak(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- One mirror photo: save it, move the streak, pay the day's photo bonus once.
-- Server-only (and from the entry trigger). Returns the streak after this photo.
-- ---------------------------------------------------------------------------

create or replace function public.aura_record_mirror(p_user_id uuid, p_image_path text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  today date := (now() at time zone 'utc')::date;
  new_streak integer;
begin
  if p_user_id is null or p_image_path is null or p_image_path not like p_user_id::text || '/worn/%' then
    raise exception 'That photo is not in your mirror folder.';
  end if;
  insert into public.aura_mirror_photos(user_id, image_path, taken_on)
  values (p_user_id, p_image_path, today)
  on conflict (image_path) do nothing;

  new_streak := public.aura_bump_streak(p_user_id);
  perform public.aura_grant(p_user_id, 'photo', 'photo:' || today::text, 5);
  return new_streak;
end;
$$;
revoke all on function public.aura_record_mirror(uuid, text) from public, anon, authenticated;
grant execute on function public.aura_record_mirror(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- A finished lesson or a passed exam: pay it once, count the day for the streak.
-- p_ref is 'lesson:<lesson id>' or 'exam:<unit id>'; the server checks the answers.
-- A replay pays 0 but still counts as a streak day. Returns {"paid", "streak"}.
-- ---------------------------------------------------------------------------

create or replace function public.aura_grant_lesson(p_user_id uuid, p_ref text, p_amount integer)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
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
  paid := public.aura_grant(p_user_id, split_part(p_ref, ':', 1), p_ref, p_amount);
  new_streak := public.aura_bump_streak(p_user_id);
  return json_build_object('paid', paid, 'streak', new_streak);
end;
$$;
revoke all on function public.aura_grant_lesson(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.aura_grant_lesson(uuid, text, integer) to service_role;
