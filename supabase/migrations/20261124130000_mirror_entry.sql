-- Mirror-photo-only clash entry, and the Judge badge as the key to creating clashes
-- (owner decision 2026-11-24). rules.py mirrors both.
--
-- 1. aura_submit_verified_entry: a clash entry is a mirror photo. Tagged pieces are optional
--    (any number, including none); the photo is required. Without an outfit id the entry
--    gets a hidden outfit row (removed_at set), so it never shows in the saved looks but
--    submissions.outfit_id still resolves. aura_save_outfit keeps its 2-piece rule.
-- 2. aura_create_duel: the level 3 gate becomes "passed a Style School exam" (the Judge badge).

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
  chosen_ids uuid[];
begin
  if p_user_id is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if p_worn_photo_path is null then raise exception 'Add a photo of yourself wearing this look.'; end if;
  if p_worn_photo_path not like p_user_id::text || '/worn/%' then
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
    select coalesce(array_agg(distinct chosen.item_id), '{}') into chosen_ids
    from unnest(coalesce(p_item_ids, '{}')) as chosen(item_id);
    if exists (
      select 1 from unnest(chosen_ids) as chosen(item_id)
      left join public.items i on i.id = chosen.item_id and i.user_id = p_user_id
      where i.id is null
    ) then raise exception 'Only clothes from your own wardrobe can be entered.'; end if;
    insert into public.outfits(user_id, name, item_ids, original_creator_id, removed_at)
    values (p_user_id, coalesce(nullif(trim(p_outfit_name), ''), 'Mirror fit'), chosen_ids, p_user_id, now())
    returning * into outfit_row;
  else
    select * into outfit_row from public.outfits
    where id = p_outfit_id and user_id = p_user_id and removed_at is null;
    if not found then raise exception 'Choose an outfit you built from your own wardrobe.'; end if;
  end if;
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
    -- full: voting opens, and a duel with a length starts its clock now
    update public.clashes
    set status = 'voting',
        ends_at = case when duration is not null and ends_at is null then now() + duration else ends_at end
    where id = p_clash_id;
  end if;
  perform public.aura_record_daily_activity(p_user_id, null);
  perform public.aura_grant(p_user_id, 'entry', 'entry:' || result.id::text, 10, 3);
  return result;
end;
$$;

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
  if not exists (select 1 from public.aura_rewards where user_id = auth.uid() and kind = 'exam') then
    raise exception 'Pass a Style School exam to create clashes.';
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

revoke all on function public.aura_submit_verified_entry(uuid,uuid,uuid,uuid[],text,text,jsonb) from public, anon, authenticated;
grant execute on function public.aura_submit_verified_entry(uuid,uuid,uuid,uuid[],text,text,jsonb) to service_role;
revoke all on function public.aura_create_duel(text, text, integer, integer) from public, anon;
grant execute on function public.aura_create_duel(text, text, integer, integer) to authenticated;
