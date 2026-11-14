-- Python backend support.
--
-- 1. Challenge entries now go through the Python server, which checks the
--    player's worn photo with Gemini before the entry is saved. The browser can
--    no longer call aura_submit_challenge_entry directly, because that would
--    skip the check. The server calls aura_submit_verified_entry with the
--    service-role key, after it has validated the player's JWT itself.
-- 2. Themed challenges are created by the server's scheduled job. They take up
--    to 24 entries and open for voting at entries_close_at, as long as at
--    least two looks came in.
-- 3. Settlement and the open-for-voting step run every minute with pg_cron, so
--    they no longer depend on a player having the app open.
-- 4. The aura-media storage policies, which were created in the dashboard, are
--    recorded here so a fresh project gets the same rules.
--
-- Apply this migration together with the Python server deploy. Before the new
-- server is running, the old frontend cannot enter challenges.

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------

alter table public.submissions
  add column if not exists worn_photo_path text,
  add column if not exists verification jsonb;

alter table public.clashes
  add column if not exists entries_close_at timestamptz,
  add column if not exists auto_slot text;

create unique index if not exists clashes_auto_slot_key
  on public.clashes(auto_slot) where auto_slot is not null;

-- ---------------------------------------------------------------------------
-- Verified challenge entry (server only)
-- ---------------------------------------------------------------------------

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
begin
  if p_user_id is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if p_worn_photo_path is not null and p_worn_photo_path not like p_user_id::text || '/worn/%' then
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
    if coalesce(cardinality(p_item_ids), 0) = 0 then raise exception 'Choose at least one piece from your wardrobe.'; end if;
    if exists (
      select 1 from unnest(p_item_ids) as chosen(item_id)
      left join public.items i on i.id = chosen.item_id and i.user_id = p_user_id
      where i.id is null
    ) then raise exception 'Only clothes from your own wardrobe can be entered.'; end if;
    insert into public.outfits(user_id, name, item_ids, original_creator_id)
    values (p_user_id, coalesce(nullif(trim(p_outfit_name), ''), 'Challenge look'), p_item_ids, p_user_id)
    returning * into outfit_row;
  else
    select * into outfit_row from public.outfits where id = p_outfit_id and user_id = p_user_id;
    if not found then raise exception 'Choose an outfit you built from your own wardrobe.'; end if;
  end if;
  if coalesce(cardinality(outfit_row.item_ids), 0) = 0 then raise exception 'Choose at least one wardrobe piece.'; end if;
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
    update public.clashes set status = 'voting' where id = p_clash_id;
  end if;
  return result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Themed challenges (server only)
-- ---------------------------------------------------------------------------

create or replace function public.aura_create_themed_challenge(
  p_slot text,
  p_title text,
  p_theme text,
  p_entries_close_at timestamptz,
  p_ends_at timestamptz,
  p_max_entries integer default 24
)
returns public.clashes
language plpgsql
security definer
set search_path = public
as $$
declare result public.clashes;
begin
  if coalesce(trim(p_slot), '') = '' then raise exception 'A themed challenge needs a slot id.'; end if;
  if p_entries_close_at <= now() or p_ends_at <= p_entries_close_at then
    raise exception 'Entries must close in the future, before voting ends.';
  end if;
  -- Re-running the job for the same slot returns the existing challenge.
  select * into result from public.clashes where auto_slot = p_slot;
  if found then return result; end if;
  insert into public.clashes(theme, title, is_active, ends_at, challenge_type, max_entries, status,
                             entries_close_at, auto_slot)
  values (lower(trim(p_theme)), trim(p_title), true, p_ends_at, 'theme', greatest(2, p_max_entries), 'open',
          p_entries_close_at, p_slot)
  returning * into result;
  return result;
end;
$$;

-- Themed challenges stop taking entries at entries_close_at and open for
-- voting if at least two looks came in. With fewer, they settle with no winner.
create or replace function public.aura_open_due_voting()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare opened integer;
begin
  update public.clashes c
  set status = 'voting'
  where c.is_active
    and c.status = 'open'
    and c.entries_close_at is not null
    and c.entries_close_at <= now()
    and (select count(*) from public.submissions s where s.clash_id = c.id) >= 2;
  get diagnostics opened = row_count;
  return opened;
end;
$$;

-- ---------------------------------------------------------------------------
-- Settlement: a challenge needs at least two entries to have a winner, so a
-- player alone in a challenge no longer collects +25 AURA uncontested.
-- ---------------------------------------------------------------------------

create or replace function public.aura_settle_due_challenges()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare due public.clashes; winning_submission uuid; winner_user uuid; entry_total integer; settled integer := 0;
begin
  for due in select * from public.clashes where is_active and ends_at is not null and ends_at <= now() for update skip locked loop
    winning_submission := null;
    winner_user := null;
    select count(*) into entry_total from public.submissions where clash_id = due.id;
    if entry_total >= 2 then
      select s.id, s.user_id into winning_submission, winner_user
      from public.submissions s
      left join public.aura_duel_votes v on v.winner_submission_id = s.id
      where s.clash_id = due.id
      group by s.id, s.user_id, s.elo_rating
      order by count(v.id) desc, s.elo_rating desc, s.created_at asc
      limit 1;
    end if;
    update public.clashes set is_active = false, status = 'settled', winner_submission_id = winning_submission, settled_at = now() where id = due.id;
    if winner_user is not null then
      update public.profiles
      set aura_points = least(100, coalesce(aura_points, 0) + 25)
      where id = winner_user;
    end if;
    settled := settled + 1;
  end loop;
  return settled;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function public.aura_submit_verified_entry(uuid,uuid,uuid,uuid[],text,text,jsonb) from public, anon, authenticated;
revoke all on function public.aura_create_themed_challenge(text,text,text,timestamptz,timestamptz,integer) from public, anon, authenticated;
revoke all on function public.aura_open_due_voting() from public, anon, authenticated;
grant execute on function public.aura_submit_verified_entry(uuid,uuid,uuid,uuid[],text,text,jsonb) to service_role;
grant execute on function public.aura_create_themed_challenge(text,text,text,timestamptz,timestamptz,integer) to service_role;
grant execute on function public.aura_open_due_voting() to service_role;

-- Entries must be verified by the server, and settlement runs on a schedule.
revoke execute on function public.aura_submit_challenge_entry(uuid,uuid,uuid[],text) from authenticated;
revoke execute on function public.aura_settle_due_challenges() from authenticated;
grant execute on function public.aura_settle_due_challenges() to service_role;

-- Players may still read their own verification result, but never write it.
revoke update on public.submissions from authenticated;

-- ---------------------------------------------------------------------------
-- Schedule (pg_cron)
-- ---------------------------------------------------------------------------

create extension if not exists pg_cron;

select cron.schedule(
  'aura-settle',
  '* * * * *',
  $$select public.aura_open_due_voting(); select public.aura_settle_due_challenges();$$
);

-- ---------------------------------------------------------------------------
-- Storage policies for the private aura-media bucket (recorded from the
-- dashboard). Worn photos live in <user id>/worn/ and are readable only by
-- their owner and the server: other players see a look's wardrobe pieces.
-- ---------------------------------------------------------------------------

do $$
begin
  if not exists (select 1 from storage.buckets where id = 'aura-media') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('aura-media', 'aura-media', false, 8388608, array['image/jpeg','image/png','image/webp']);
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'AURA upload own folder 1vl4smy_0') then
    create policy "AURA upload own folder 1vl4smy_0" on storage.objects for insert to authenticated
      with check (bucket_id = 'aura-media' and (storage.foldername(name))[1] = auth.uid()::text);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'AURA delete own folder 1vl4smy_0') then
    create policy "AURA delete own folder 1vl4smy_0" on storage.objects for delete to authenticated
      using (bucket_id = 'aura-media' and (storage.foldername(name))[1] = auth.uid()::text);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'AURA delete own folder 1vl4smy_1') then
    create policy "AURA delete own folder 1vl4smy_1" on storage.objects for select to authenticated
      using (bucket_id = 'aura-media' and (storage.foldername(name))[1] = auth.uid()::text);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'AURA read own and submitted images 1vl4smy_0') then
    create policy "AURA read own and submitted images 1vl4smy_0" on storage.objects for select to authenticated
      using (bucket_id = 'aura-media' and (
        (storage.foldername(name))[1] = auth.uid()::text
        or exists (
          select 1 from public.submissions s
          where s.user_id::text = (storage.foldername(objects.name))[1]
            and s.entry_items @> jsonb_build_array(jsonb_build_object('image_path', objects.name))
        )
      ));
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Hardening found in review
-- ---------------------------------------------------------------------------

-- Wardrobe and avatar images must be the player's own upload or a catalog
-- image. Arbitrary URLs could act as tracking pixels for every voter.
create or replace function public.aura_add_item(p_name text, p_category text, p_color text default null, p_image_url text default null)
returns public.items
language plpgsql
security definer
set search_path = public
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
  insert into public.items(user_id, name, category, color, image_url)
  values (auth.uid(), trim(p_name), p_category, nullif(trim(p_color), ''), p_image_url)
  returning * into result;
  perform public.aura_record_daily_activity(auth.uid(), p_image_url);
  return result;
end;
$$;

create or replace function public.aura_update_profile(p_username text, p_avatar_path text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if nullif(trim(p_username), '') is null then raise exception 'Choose a display name.'; end if;
  if p_avatar_path is not null and (
       position('..' in p_avatar_path) > 0 or p_avatar_path not like auth.uid()::text || '/avatar/%'
     ) then
    raise exception 'Upload the photo through AURA.';
  end if;
  update public.profiles
     set username = trim(p_username),
         avatar_path = coalesce(p_avatar_path, avatar_path)
   where id = auth.uid();
  if not found then raise exception 'Profile not found.'; end if;
end;
$$;

-- This internal helper takes any user id, so only other database functions may call it.
revoke all on function public.aura_record_daily_activity(uuid,text) from public, anon, authenticated;

-- Worn photo paths and verification notes are private to the server: players
-- read every other submission column as before.
revoke select on public.submissions from anon, authenticated;
grant select (id, clash_id, outfit_id, user_id, elo_rating, win_streak, outfit_name, entry_items, match_count, created_at)
  on public.submissions to authenticated;
