-- Players can erase a saved look (owner decision 2026-11-22).
-- It is a soft delete: submissions.outfit_id is ON DELETE CASCADE in production, so a
-- hard delete would wipe the look's clash entries, and royalties.source_outfit_id and
-- outfits.parent_outfit_id would refuse it. The server hides removed looks from the
-- store and refuses them as new entries; past entries and votes stay.

alter table public.outfits add column if not exists removed_at timestamptz;

create or replace function public.aura_remove_outfit(p_outfit_id uuid)
returns public.outfits
language plpgsql
security definer
set search_path = public
as $$
declare result public.outfits;
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  update public.outfits
     set removed_at = coalesce(removed_at, now())
   where id = p_outfit_id and user_id = auth.uid()
  returning * into result;
  return result;
end;
$$;

revoke all on function public.aura_remove_outfit(uuid) from public, anon;
grant execute on function public.aura_remove_outfit(uuid) to authenticated;
