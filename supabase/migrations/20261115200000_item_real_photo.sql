-- AI tidy photos: a wardrobe piece can show an AI product photo (image_url)
-- while the player's real photo (photo_url) stays private for the Fit
-- Authenticator. Additive: older servers keep calling aura_add_item with four
-- named arguments, which the new optional fifth argument still accepts.

alter table public.items add column if not exists photo_url text;

-- Replaced, not overloaded: two versions would make PostgREST calls ambiguous.
drop function if exists public.aura_add_item(text, text, text, text);

create or replace function public.aura_add_item(
  p_name text,
  p_category text,
  p_color text default null,
  p_image_url text default null,
  p_photo_url text default null
)
returns public.items
language plpgsql
security definer
set search_path to 'public'
as $$
declare result public.items;
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if nullif(trim(p_name), '') is null then raise exception 'Give this piece a name.'; end if;
  if p_category not in ('top','bottom','dress','shoes','outerwear','accessory') then
    raise exception 'Choose a valid wardrobe category.';
  end if;
  if p_image_url is not null and (
       position('..' in p_image_url) > 0
       or not (p_image_url like auth.uid()::text || '/wardrobe/%' or p_image_url like '/catalog/%')
     ) then
    raise exception 'Upload the photo through AURA.';
  end if;
  -- The real photo is always the player's own upload, never a catalog image.
  if p_photo_url is not null and (
       position('..' in p_photo_url) > 0
       or not p_photo_url like auth.uid()::text || '/wardrobe/%'
     ) then
    raise exception 'Upload the photo through AURA.';
  end if;
  insert into public.items(user_id, name, category, color, image_url, photo_url)
  values (auth.uid(), trim(p_name), p_category, nullif(trim(p_color), ''), p_image_url, p_photo_url)
  returning * into result;
  perform public.aura_record_daily_activity(auth.uid(), p_image_url);
  return result;
end;
$$;

revoke all on function public.aura_add_item(text, text, text, text, text) from public, anon;
grant execute on function public.aura_add_item(text, text, text, text, text) to authenticated;
