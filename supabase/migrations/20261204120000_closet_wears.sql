-- What the player says they are wearing (owner, 2026-12-04): C.L.O.S.E.T.'s memory.
-- One record a day; pressing "Wearing this" again replaces it. Erasing the account removes it.

create table if not exists public.aura_wears (
  user_id uuid not null references auth.users(id) on delete cascade,
  worn_on date not null default (now() at time zone 'utc')::date,
  item_ids uuid[] not null check (cardinality(item_ids) between 1 and 6),
  primary key (user_id, worn_on)
);

alter table public.aura_wears enable row level security;
drop policy if exists aura_wears_read_self on public.aura_wears;
create policy aura_wears_read_self on public.aura_wears for select to authenticated using (user_id = auth.uid());
revoke all on public.aura_wears from public, anon, authenticated;
grant select on public.aura_wears to authenticated;

-- Server-only: the server passes the user id from the validated token and has checked the pieces.
create or replace function public.aura_record_wear(p_user_id uuid, p_item_ids uuid[])
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.aura_wears(user_id, item_ids) values (p_user_id, p_item_ids)
  on conflict (user_id, worn_on) do update set item_ids = excluded.item_ids;
$$;
revoke all on function public.aura_record_wear(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.aura_record_wear(uuid, uuid[]) to service_role;
