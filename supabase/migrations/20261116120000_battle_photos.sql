-- Battles show each look's mirror photo; duels need level 2 and take 2 to 10 players.
-- (server/aura/rules.py mirrors DUEL_MIN_LEVEL / DUEL_MIN_PLAYERS / DUEL_MAX_PLAYERS.)

-- ---------------------------------------------------------------------------
-- The photo voters see
-- ---------------------------------------------------------------------------

-- New entries show their mirror photo as uploaded (the entry form says so).
-- Entries from before this change stay hidden until aura.blur_heads stores a
-- copy with heads blurred here. worn_photo_path and verification stay private.
alter table public.submissions add column if not exists display_photo_path text;

grant select (display_photo_path) on public.submissions to authenticated;

create or replace function public.aura_show_worn_photo()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.display_photo_path := new.worn_photo_path;
  return new;
end;
$$;

drop trigger if exists aura_show_worn_photo on public.submissions;
create trigger aura_show_worn_photo before insert on public.submissions
  for each row execute function public.aura_show_worn_photo();

-- Players may read a photo that some entry displays, and nothing else of another player's worn/ folder.
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'AURA read displayed entry photos') then
    create policy "AURA read displayed entry photos" on storage.objects for select to authenticated
      using (bucket_id = 'aura-media' and exists (
        select 1 from public.submissions s where s.display_photo_path = objects.name
      ));
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Duels: level 2 to create, 2 to 10 players
-- ---------------------------------------------------------------------------

drop function if exists public.aura_create_challenge(text, text, timestamptz);
create or replace function public.aura_create_challenge(
  p_title text,
  p_theme text,
  p_ends_at timestamptz,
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
  if public.aura_level_for((select aura_points from public.profiles where id = auth.uid())) < 2 then
    raise exception 'Reach level 2 to create a duel.';
  end if;
  if p_max_entries is null or p_max_entries < 2 or p_max_entries > 10 then
    raise exception 'A duel takes 2 to 10 players.';
  end if;
  if p_ends_at <= now() then raise exception 'Choose an end time in the future.'; end if;
  insert into public.clashes(theme, title, is_active, ends_at, challenge_type, max_entries, created_by)
  values (trim(p_theme), trim(p_title), true, p_ends_at, 'duel', p_max_entries, auth.uid())
  returning * into result;
  return result;
end;
$$;

revoke all on function public.aura_create_challenge(text, text, timestamptz, integer) from public, anon;
grant execute on function public.aura_create_challenge(text, text, timestamptz, integer) to authenticated;
