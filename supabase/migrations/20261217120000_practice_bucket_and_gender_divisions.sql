-- Practice Storage bucket (aura-practice) + player gender & live clash gender divisions.
--
-- Rules (mirrored in server/aura/rules.py):
-- 1. Players choose a gender on signup (male, female, or unspecified / prefer not to say).
-- 2. Any player can vote on any live clash regardless of gender.
-- 3. Live clashes have a gender_scope ('all', 'male', 'female'). A player can only
--    enter (or create) a clash matching their own gender, or an 'all' (open) clash.

-- ---------------------------------------------------------------------------
-- 1. Public storage bucket for practice looks (1,100+ WebP images)
-- ---------------------------------------------------------------------------

do $$
begin
  if not exists (select 1 from storage.buckets where id = 'aura-practice') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('aura-practice', 'aura-practice', true, 524288, array['image/webp']);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname = 'AURA public read practice images'
  ) then
    create policy "AURA public read practice images" on storage.objects
      for select to anon, authenticated
      using (bucket_id = 'aura-practice');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Player gender on profiles + signup trigger
-- ---------------------------------------------------------------------------

alter table public.profiles add column if not exists gender text not null default 'unspecified';
alter table public.profiles drop constraint if exists profiles_gender_check;
alter table public.profiles add constraint profiles_gender_check
  check (gender in ('male', 'female', 'unspecified'));

create or replace function public.aura_handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  raw_gender text := lower(trim(coalesce(new.raw_user_meta_data->>'gender', '')));
  clean_gender text := case when raw_gender in ('male', 'female', 'unspecified') then raw_gender else 'unspecified' end;
begin
  begin
    insert into public.profiles(id, username, gender)
    values (
      new.id,
      coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'), ''), split_part(new.email, '@', 1)),
      clean_gender
    )
    on conflict (id) do nothing;
  exception when unique_violation then
    insert into public.profiles(id, username, gender)
    values (
      new.id,
      left(coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'), ''), split_part(new.email, '@', 1)), 32) || '-' || left(new.id::text, 5),
      clean_gender
    )
    on conflict (id) do nothing;
  end;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Clash gender_scope ('all', 'male', 'female')
-- ---------------------------------------------------------------------------

alter table public.clashes add column if not exists gender_scope text not null default 'all';
alter table public.clashes drop constraint if exists clashes_gender_scope_check;
alter table public.clashes add constraint clashes_gender_scope_check
  check (gender_scope in ('all', 'male', 'female'));

-- Keep old 4-arg aura_create_duel signature compatible via default on p_gender_scope.
drop function if exists public.aura_create_duel(text, text, integer, integer);
create or replace function public.aura_create_duel(
  p_title text,
  p_theme text,
  p_duration_hours integer default 24,
  p_max_entries integer default 2,
  p_gender_scope text default 'all'
)
returns public.clashes
language plpgsql
security definer
set search_path = public
as $$
declare
  result public.clashes;
  player_gender text;
  scope text := lower(trim(coalesce(p_gender_scope, 'all')));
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
  if scope not in ('all', 'male', 'female') then
    raise exception 'Choose a division: all, male or female.';
  end if;
  select gender into player_gender from public.profiles where id = auth.uid();
  if scope <> 'all' and coalesce(player_gender, 'unspecified') <> scope then
    raise exception 'You can only create an open clash or one for your own gender.';
  end if;
  insert into public.clashes(
    theme, title, is_active, ends_at, entries_close_at, duration,
    challenge_type, max_entries, created_by, gender_scope
  )
  values (
    trim(p_theme), trim(p_title), true, null, now() + interval '7 days',
    make_interval(hours => p_duration_hours), 'duel', p_max_entries, auth.uid(), scope
  )
  returning * into result;
  return result;
end;
$$;

revoke all on function public.aura_create_duel(text, text, integer, integer, text) from public, anon;
grant execute on function public.aura_create_duel(text, text, integer, integer, text) to authenticated;

drop function if exists public.aura_create_themed_challenge(text, text, text, timestamptz, timestamptz, integer);
create or replace function public.aura_create_themed_challenge(
  p_slot text,
  p_title text,
  p_theme text,
  p_entries_close_at timestamptz,
  p_ends_at timestamptz,
  p_max_entries integer default 24,
  p_gender_scope text default 'all'
)
returns public.clashes
language plpgsql
security definer
set search_path = public
as $$
declare
  result public.clashes;
  scope text := lower(trim(coalesce(p_gender_scope, 'all')));
begin
  if coalesce(trim(p_slot), '') = '' then raise exception 'A themed challenge needs a slot id.'; end if;
  if p_entries_close_at <= now() or p_ends_at <= p_entries_close_at then
    raise exception 'Entries must close in the future, before voting ends.';
  end if;
  if scope not in ('all', 'male', 'female') then
    raise exception 'Choose a division: all, male or female.';
  end if;
  select * into result from public.clashes where auto_slot = p_slot;
  if found then return result; end if;
  insert into public.clashes(
    theme, title, is_active, ends_at, challenge_type, max_entries, status,
    entries_close_at, auto_slot, gender_scope
  )
  values (
    lower(trim(p_theme)), trim(p_title), true, p_ends_at, 'theme', greatest(2, p_max_entries), 'open',
    p_entries_close_at, p_slot, scope
  )
  returning * into result;
  return result;
end;
$$;

revoke all on function public.aura_create_themed_challenge(text, text, text, timestamptz, timestamptz, integer, text) from public, anon, authenticated;
grant execute on function public.aura_create_themed_challenge(text, text, text, timestamptz, timestamptz, integer, text) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Enforce gender_scope on entry submission (voting remains open to all)
-- ---------------------------------------------------------------------------

create or replace function public.aura_submit_verified_entry(
  p_user_id uuid,
  p_clash_id uuid,
  p_outfit_id uuid default null::uuid,
  p_item_ids uuid[] default null::uuid[],
  p_outfit_name text default null::text,
  p_worn_photo_path text default null::text,
  p_verification jsonb default null::jsonb
) returns public.submissions
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  result public.submissions;
  outfit_row public.outfits;
  clash_row public.clashes;
  player_gender text;
  entry_total integer;
  chosen_ids uuid[];
  piece_count integer;
  has_dress boolean;
begin
  if p_user_id is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if p_worn_photo_path is null then raise exception 'Add a photo of yourself wearing this look.'; end if;
  if p_worn_photo_path not like p_user_id::text || '/worn/%' then raise exception 'That photo does not belong to this player.'; end if;
  select * into clash_row from public.clashes where id = p_clash_id for update;
  if not found or not clash_row.is_active or (clash_row.ends_at is not null and clash_row.ends_at <= now()) then
    raise exception 'This challenge has ended.';
  end if;
  if clash_row.status <> 'open' or (clash_row.entries_close_at is not null and clash_row.entries_close_at <= now()) then
    raise exception 'Entries for this challenge are closed.';
  end if;
  if coalesce(clash_row.gender_scope, 'all') <> 'all' then
    select gender into player_gender from public.profiles where id = p_user_id;
    if coalesce(player_gender, 'unspecified') <> clash_row.gender_scope then
      raise exception 'This clash is for % looks only.', clash_row.gender_scope;
    end if;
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
    ) then
      raise exception 'Only clothes from your own wardrobe can be entered.';
    end if;
    piece_count := coalesce(array_length(chosen_ids, 1), 0);
    has_dress := exists (
      select 1 from public.items i
      where i.id = any(chosen_ids) and i.user_id = p_user_id and lower(i.category) = 'dress'
    );
    if piece_count + (case when has_dress then 1 else 0 end) < 2 then
      raise exception 'Hang at least two pieces on the rack.';
    end if;
    if piece_count > 6 then raise exception 'Six pieces at most on the rack.'; end if;
    insert into public.outfits(user_id, name, item_ids, original_creator_id, removed_at)
    values (p_user_id, coalesce(nullif(trim(p_outfit_name), ''), 'Mirror fit'), chosen_ids, p_user_id, now())
    returning * into outfit_row;
  else
    select * into outfit_row from public.outfits where id = p_outfit_id and user_id = p_user_id and removed_at is null;
    if not found then raise exception 'Choose an outfit you built from your own wardrobe.'; end if;
  end if;

  if exists (
    select 1 from unnest(outfit_row.item_ids) as chosen(item_id)
    left join public.items i on i.id = chosen.item_id and i.user_id = p_user_id
    where i.id is null
  ) then
    raise exception 'Only clothes from your own wardrobe can be entered.';
  end if;
  piece_count := coalesce(array_length(outfit_row.item_ids, 1), 0);
  has_dress := exists (
    select 1 from public.items i
    where i.id = any(outfit_row.item_ids) and i.user_id = p_user_id and lower(i.category) = 'dress'
  );
  if piece_count + (case when has_dress then 1 else 0 end) < 2 then
    raise exception 'Hang at least two pieces on the rack.';
  end if;
  if piece_count > 6 then raise exception 'Six pieces at most on the rack.'; end if;

  insert into public.submissions(clash_id, outfit_id, user_id, elo_rating, win_streak, outfit_name, match_count, entry_items, worn_photo_path, verification)
  values (
    p_clash_id, outfit_row.id, p_user_id, 1000, 0, outfit_row.name, 0,
    coalesce((
      select jsonb_agg(jsonb_build_object('name', i.name, 'category', i.category, 'color', i.color, 'image_path', i.image_url) order by i.category, i.name)
      from public.items i
      where i.id = any(outfit_row.item_ids) and i.user_id = p_user_id
    ), '[]'::jsonb),
    p_worn_photo_path, p_verification
  ) returning * into result;

  if entry_total + 1 >= coalesce(clash_row.max_entries, 24) then
    update public.clashes
    set status = 'voting',
        ends_at = case when duration is not null and ends_at is null then now() + duration else ends_at end
    where id = p_clash_id;
  end if;
  perform public.aura_record_daily_activity(p_user_id, null);
  perform public.aura_grant(p_user_id, 'entry', 'entry:' || result.id::text, 10, 3);
  return result;
end; $function$;

revoke all on function public.aura_submit_verified_entry(uuid,uuid,uuid,uuid[],text,text,jsonb) from public, anon, authenticated;
grant execute on function public.aura_submit_verified_entry(uuid,uuid,uuid,uuid[],text,text,jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 5. Allow players to update their gender in aura_update_profile
-- ---------------------------------------------------------------------------

drop function if exists public.aura_update_profile(text, text);
create or replace function public.aura_update_profile(
  p_username text,
  p_avatar_path text default null,
  p_gender text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  clean_gender text := case
    when p_gender is null then null
    when lower(trim(p_gender)) in ('male', 'female', 'unspecified') then lower(trim(p_gender))
    else null
  end;
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if nullif(trim(p_username), '') is null then raise exception 'Choose a display name.'; end if;
  if p_gender is not null and clean_gender is null then
    raise exception 'Choose male, female or prefer not to say.';
  end if;
  if p_avatar_path is not null and (
       position('..' in p_avatar_path) > 0 or p_avatar_path not like auth.uid()::text || '/avatar/%'
     ) then
    raise exception 'Upload the photo through AURA.';
  end if;
  update public.profiles
     set username = trim(p_username),
         avatar_path = coalesce(p_avatar_path, avatar_path),
         gender = coalesce(clean_gender, gender)
   where id = auth.uid();
  if not found then raise exception 'Profile not found.'; end if;
end;
$$;

revoke all on function public.aura_update_profile(text, text, text) from public, anon;
grant execute on function public.aura_update_profile(text, text, text) to authenticated;
