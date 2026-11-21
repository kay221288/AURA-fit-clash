-- Fix for 20261121120000_clash_duration.sql.
--
-- 1. Production's clashes.ends_at was NOT NULL (set before these migrations existed), so
--    aura_create_duel, which leaves ends_at empty while a duel waits for challengers, failed
--    every time with 23502 and players saw "That request could not be completed."
--    Every game function already treats an empty ends_at as "no end yet"
--    (`ends_at is null or ends_at > now()`, `ends_at is not null and ends_at <= now()`).
-- 2. The cron runs aura_open_due_voting() before settlement, and it moves an open duel with
--    2+ looks to 'voting' once entries close. The lobby step only looked at status 'open', so
--    such a duel never got its clock. It now looks at 'open' and 'voting'.

alter table public.clashes alter column ends_at drop not null;

create or replace function public.aura_settle_due_challenges()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare due public.clashes; winning_submission uuid; winner_user uuid; entry_total integer; vote_total integer; settled integer := 0;
begin
  -- A duel whose entries closed before it filled: 2+ looks start the clock, fewer end it with no winner.
  -- (aura_open_due_voting may already have moved it to 'voting'.)
  for due in select * from public.clashes
             where is_active and status in ('open', 'voting') and duration is not null and ends_at is null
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

revoke all on function public.aura_settle_due_challenges() from public, anon, authenticated;
grant execute on function public.aura_settle_due_challenges() to service_role;
