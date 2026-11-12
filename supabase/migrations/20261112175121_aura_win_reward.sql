-- Winning a challenge tops up the AURA meter instead of wrapping it.
-- The old settle function used mod(aura_points + 25, 100), so a win at 100
-- silently reset the winner to 0. Profiles still start at 0 (the column
-- default set in 20261112010000), and every settled challenge adds 25.

create or replace function public.aura_settle_due_challenges()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare due public.clashes; winning_submission uuid; winner_user uuid; settled integer := 0;
begin
  for due in select * from public.clashes where is_active and ends_at is not null and ends_at <= now() for update skip locked loop
    winning_submission := null;
    winner_user := null;
    select s.id, s.user_id into winning_submission, winner_user
    from public.submissions s
    left join public.aura_duel_votes v on v.winner_submission_id = s.id
    where s.clash_id = due.id
    group by s.id, s.user_id, s.elo_rating
    order by count(v.id) desc, s.elo_rating desc, s.created_at asc
    limit 1;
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
