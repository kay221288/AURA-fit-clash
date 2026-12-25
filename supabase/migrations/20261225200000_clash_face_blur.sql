-- Automatic face blurring on Clash battle photos.
-- Live entries keep the player's original mirror photo in worn_photo_path (private
-- to the player) and store the face-blurred copy in display_photo_path (shown to voters).

create or replace function public.aura_show_worn_photo()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.display_photo_path := coalesce(new.display_photo_path, new.worn_photo_path);
  return new;
end;
$$;

drop function if exists public.aura_submit_verified_entry(uuid, uuid, uuid, uuid[], text, text, jsonb);

create or replace function public.aura_submit_verified_entry(
  p_user_id uuid,
  p_clash_id uuid,
  p_outfit_id uuid default null::uuid,
  p_item_ids uuid[] default null::uuid[],
  p_outfit_name text default null::text,
  p_worn_photo_path text default null::text,
  p_verification jsonb default null::jsonb,
  p_display_photo_path text default null::text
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
  if p_display_photo_path is not null and p_display_photo_path not like p_user_id::text || '/worn/%' then
    raise exception 'That photo does not belong to this player.';
  end if;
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

  insert into public.submissions(
    clash_id, outfit_id, user_id, elo_rating, win_streak, outfit_name, match_count,
    entry_items, worn_photo_path, display_photo_path, verification
  )
  values (
    p_clash_id, outfit_row.id, p_user_id, 1000, 0, outfit_row.name, 0,
    coalesce((
      select jsonb_agg(jsonb_build_object('name', i.name, 'category', i.category, 'color', i.color, 'image_path', i.image_url) order by i.category, i.name)
      from public.items i
      where i.id = any(outfit_row.item_ids) and i.user_id = p_user_id
    ), '[]'::jsonb),
    p_worn_photo_path, coalesce(p_display_photo_path, p_worn_photo_path), p_verification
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

revoke all on function public.aura_submit_verified_entry(uuid, uuid, uuid, uuid[], text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.aura_submit_verified_entry(uuid, uuid, uuid, uuid[], text, text, jsonb, text) to service_role;
