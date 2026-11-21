-- Clash length chosen by the duel's creator, with the clock starting once the duel is full.
--
-- Before: every duel ended 7 days after it was created, however long it waited for challengers.
-- Now:    the creator picks 1h, 6h, 24h, 3 days or 7 days. ends_at stays empty while the duel
--         waits; the entry that fills it sets ends_at = now() + duration. A duel that never fills
--         closes its entries after 7 days: with 2+ looks its clock starts then, otherwise it is
--         settled with no winner.
--
-- aura_create_challenge (the old fixed-end signature) is kept so a server deployed before this
-- migration keeps working; the new server calls aura_create_duel.
-- Mirrored in server/aura/rules.py (DUEL_HOURS, DUEL_DEFAULT_HOURS, DUEL_LOBBY_DAYS).

alter table public.clashes add column if not exists duration interval;
alter table public.clashes drop constraint if exists clashes_duration_choice;
alter table public.clashes add constraint clashes_duration_choice
  check (duration is null or duration in (interval '1 hour', interval '6 hours', interval '24 hours', interval '72 hours', interval '168 hours'));

-- ---------------------------------------------------------------------------
-- Create a duel with a length. No end time yet: the clock starts when it is full.
-- ---------------------------------------------------------------------------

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
  if public.aura_level_for((select aura_points from public.profiles where id = auth.uid())) < 2 then
    raise exception 'Reach level 2 to create a duel.';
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

-- ---------------------------------------------------------------------------
-- Entries: unchanged from 20261115120000_aura_progression.sql except the last
-- update, which starts the clock of a duel with a duration when it fills.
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

-- ---------------------------------------------------------------------------
-- Settlement (pg_cron, every minute): first close the lobbies of duels that
-- never filled, then settle as before (20261115120000_aura_progression.sql).
-- ---------------------------------------------------------------------------

create or replace function public.aura_settle_due_challenges()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare due public.clashes; winning_submission uuid; winner_user uuid; entry_total integer; vote_total integer; settled integer := 0;
begin
  -- A waiting duel whose entries closed: 2+ looks start the clock, fewer end it with no winner.
  for due in select * from public.clashes
             where is_active and status = 'open' and duration is not null and ends_at is null
               and entries_close_at is not null and entries_close_at <= now()
             for update skip locked loop
    select count(*) into entry_total from public.submissions where clash_id = due.id;
    if entry_total >= 2 then
      update public.clashes set status = 'voting', ends_at = now() + due.duration where id = due.id;
    else
      update public.clashes set is_active = false, status = 'settled', settled_at = now() where id = due.id;
      settled := settled + 1;
    end if;
  end loop;

  for due in select * from public.clashes where is_active and ends_at is not null and ends_at <= now() for update skip locked loop
    winning_submission := null;
    winner_user := null;
    select count(*) into entry_total from public.submissions where clash_id = due.id;
    select count(*) into vote_total from public.aura_duel_votes v
      join public.submissions s on s.id = v.winner_submission_id where s.clash_id = due.id;
    if entry_total >= 2 and vote_total >= 2 then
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
      perform public.aura_grant(winner_user, 'win', 'win:' || due.id::text, 30 + 5 * least(entry_total, 10));
    end if;
    settled := settled + 1;
  end loop;
  return settled;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants (same shape as the functions they replace)
-- ---------------------------------------------------------------------------

revoke all on function public.aura_create_duel(text, text, integer, integer) from public, anon;
grant execute on function public.aura_create_duel(text, text, integer, integer) to authenticated;
revoke all on function public.aura_submit_verified_entry(uuid,uuid,uuid,uuid[],text,text,jsonb) from public, anon, authenticated;
grant execute on function public.aura_submit_verified_entry(uuid,uuid,uuid,uuid[],text,text,jsonb) to service_role;
revoke all on function public.aura_settle_due_challenges() from public, anon, authenticated;
grant execute on function public.aura_settle_due_challenges() to service_role;
