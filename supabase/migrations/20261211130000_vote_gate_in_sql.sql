-- Security fix (2026-12-11): the Chapter I vote gate lived only in Python (routes/common.require_vote).
-- aura_cast_vote is granted to authenticated, so a player could call /rest/v1/rpc/aura_cast_vote directly
-- and vote before passing Chapter I. Same body as production, plus the gate.

CREATE OR REPLACE FUNCTION public.aura_cast_vote(p_left uuid, p_right uuid, p_winner uuid)
 RETURNS aura_duel_votes
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  left_entry public.submissions;
  right_entry public.submissions;
  winner_entry public.submissions;
  loser_entry public.submissions;
  result public.aura_duel_votes;
  pair text;
  delta integer;
  expected_score double precision;
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  -- Chapter I gate in SQL, mirroring rules.vote_open, so a direct PostgREST call cannot skip it.
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and (coalesce(p.clash_grandfathered, false) or coalesce(p.placement_passed, false)))
     and not exists (select 1 from public.aura_rewards r where r.user_id = auth.uid() and r.ref = 'exam:c1') then
    raise exception 'Finish Chapter I to vote in clashes.' using errcode = '42501';
  end if;
  if p_left = p_right or p_winner not in (p_left, p_right) then raise exception 'Choose one of the two looks.'; end if;
  -- Lock rows in stable order so concurrent votes cannot lose Elo updates.
  perform id from public.submissions where id in (p_left, p_right) order by id for update;
  select * into left_entry from public.submissions where id = p_left;
  select * into right_entry from public.submissions where id = p_right;
  if left_entry.id is null or right_entry.id is null or left_entry.clash_id <> right_entry.clash_id then
    raise exception 'These looks are not in the same challenge.';
  end if;
  -- Two distinct looks in one challenge means it has the two it needs to vote.
  if not exists (select 1 from public.clashes c where c.id = left_entry.clash_id and c.is_active
                 and c.status in ('open', 'voting') and (c.ends_at is null or c.ends_at > now())) then
    raise exception 'This challenge is no longer accepting votes.';
  end if;
  if left_entry.user_id = auth.uid() or right_entry.user_id = auth.uid() then raise exception 'You cannot vote on your own look.'; end if;
  pair := least(p_left::text, p_right::text) || ':' || greatest(p_left::text, p_right::text);
  winner_entry := case when p_winner = p_left then left_entry else right_entry end;
  loser_entry := case when p_winner = p_left then right_entry else left_entry end;
  begin
    insert into public.aura_duel_votes(voter_id, clash_id, submission_a, submission_b, winner_submission_id, loser_submission_id, pair_key)
    values (auth.uid(), left_entry.clash_id, p_left, p_right, winner_entry.id, loser_entry.id, pair)
    returning * into result;
  exception when unique_violation then
    raise exception 'You have already voted on this pair.' using errcode = '23505';
  end;

  expected_score := 1.0 / (1.0 + power(10.0, (coalesce(loser_entry.elo_rating, 1000) - coalesce(winner_entry.elo_rating, 1000))::double precision / 400.0));
  delta := greatest(1, round(32.0 * (1.0 - expected_score))::integer);
  update public.submissions set elo_rating = coalesce(elo_rating, 1000) + delta, match_count = coalesce(match_count, 0) + 1 where id = winner_entry.id;
  update public.submissions set elo_rating = coalesce(elo_rating, 1000) - delta, match_count = coalesce(match_count, 0) + 1 where id = loser_entry.id;

  perform public.aura_record_daily_activity(auth.uid(), null);
  perform public.aura_grant(auth.uid(), 'vote', 'vote:' || result.id::text, 2, 15);
  if (select count(*) from public.aura_duel_votes where voter_id = auth.uid()) >= 20 then
    perform public.aura_grant(auth.uid(), 'taste', 'taste', 25);
  end if;
  return result;
end;
$function$;

revoke all on function public.aura_cast_vote(uuid,uuid,uuid) from public, anon;
grant execute on function public.aura_cast_vote(uuid,uuid,uuid) to authenticated;
