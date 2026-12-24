-- Clean Fit Coins: 1 non-stacking free coin per UTC day + permanent purchased coins.
-- Each coin regenerates 1 garment photo into an AI tidy studio image (1 coin = 1 garment).
-- All balance mutations go through security definer RPCs called by the Python server with service_role.

create table if not exists public.aura_coin_wallets (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  paid_coins integer not null default 0 check (paid_coins >= 0),
  last_free_used_on date,
  updated_at timestamptz not null default now()
);

create table if not exists public.aura_coin_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null,
  delta integer not null,
  ref text not null unique,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint aura_coin_ledger_kind_check
    check (kind in ('daily_spend', 'paid_spend', 'daily_refund', 'paid_refund', 'purchase', 'admin_grant'))
);

create index if not exists aura_coin_ledger_user_created_idx
  on public.aura_coin_ledger (user_id, created_at desc);

alter table public.aura_coin_wallets enable row level security;
alter table public.aura_coin_ledger enable row level security;

drop policy if exists "coin wallets: read own" on public.aura_coin_wallets;
create policy "coin wallets: read own"
  on public.aura_coin_wallets for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "coin ledger: read own" on public.aura_coin_ledger;
create policy "coin ledger: read own"
  on public.aura_coin_ledger for select
  to authenticated
  using (auth.uid() = user_id);

revoke insert, update, delete on public.aura_coin_wallets from anon, authenticated;
revoke insert, update, delete on public.aura_coin_ledger from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1. aura_coin_balance: read-only balance snapshot for a player.
-- ---------------------------------------------------------------------------

create or replace function public.aura_coin_balance(p_user_id uuid)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  today date := (now() at time zone 'utc')::date;
  daily_allowance constant integer := 1; -- rules.DAILY_FREE_TIDY_COINS
  w public.aura_coin_wallets%rowtype;
  free_today integer;
  paid integer;
begin
  if p_user_id is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  select * into w from public.aura_coin_wallets where user_id = p_user_id;
  paid := coalesce(w.paid_coins, 0);
  free_today := case when w.last_free_used_on is distinct from today then daily_allowance else 0 end;
  return json_build_object(
    'free_today', free_today,
    'paid', paid,
    'total', free_today + paid,
    'last_free_used_on', w.last_free_used_on,
    'resets_at', ((today + 1)::timestamp at time zone 'utc')
  );
end;
$$;
revoke all on function public.aura_coin_balance(uuid) from public, anon, authenticated;
grant execute on function public.aura_coin_balance(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 2. aura_spend_tidy_coin: atomically spend 1 coin (daily free first, else paid).
-- ---------------------------------------------------------------------------

create or replace function public.aura_spend_tidy_coin(p_user_id uuid, p_ref text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  today date := (now() at time zone 'utc')::date;
  daily_allowance constant integer := 1; -- rules.DAILY_FREE_TIDY_COINS
  cost constant integer := 1; -- rules.TIDY_COIN_COST
  w public.aura_coin_wallets%rowtype;
  existing_kind text;
  spent_source text;
  free_today integer;
begin
  if p_user_id is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if p_ref is null or length(trim(p_ref)) = 0 then raise exception 'Missing coin reference.'; end if;

  insert into public.aura_coin_wallets (user_id)
  values (p_user_id)
  on conflict (user_id) do nothing;

  select * into w from public.aura_coin_wallets where user_id = p_user_id for update;

  -- Idempotent guard: if this exact ref already spent a coin, return current balance.
  select kind into existing_kind
    from public.aura_coin_ledger
   where user_id = p_user_id and ref = p_ref
   limit 1;
  if existing_kind is not null then
    free_today := case when w.last_free_used_on is distinct from today then daily_allowance else 0 end;
    return json_build_object(
      'source', case when existing_kind = 'daily_spend' then 'daily' else 'paid' end,
      'free_today', free_today,
      'paid', w.paid_coins,
      'total', free_today + w.paid_coins,
      'resets_at', ((today + 1)::timestamp at time zone 'utc')
    );
  end if;

  if w.last_free_used_on is distinct from today then
    update public.aura_coin_wallets
       set last_free_used_on = today, updated_at = now()
     where user_id = p_user_id
    returning * into w;
    insert into public.aura_coin_ledger (user_id, kind, delta, ref, meta)
    values (p_user_id, 'daily_spend', -cost, p_ref, jsonb_build_object('day', today));
    spent_source := 'daily';
  elsif w.paid_coins >= cost then
    update public.aura_coin_wallets
       set paid_coins = paid_coins - cost, updated_at = now()
     where user_id = p_user_id
    returning * into w;
    insert into public.aura_coin_ledger (user_id, kind, delta, ref)
    values (p_user_id, 'paid_spend', -cost, p_ref);
    spent_source := 'paid';
  else
    raise exception 'No Clean Fit coins left. Buy a pack or come back tomorrow.';
  end if;

  free_today := case when w.last_free_used_on is distinct from today then daily_allowance else 0 end;
  return json_build_object(
    'source', spent_source,
    'free_today', free_today,
    'paid', w.paid_coins,
    'total', free_today + w.paid_coins,
    'resets_at', ((today + 1)::timestamp at time zone 'utc')
  );
end;
$$;
revoke all on function public.aura_spend_tidy_coin(uuid, text) from public, anon, authenticated;
grant execute on function public.aura_spend_tidy_coin(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- 3. aura_refund_tidy_coin: idempotently refund a spent coin if AI fails.
-- ---------------------------------------------------------------------------

create or replace function public.aura_refund_tidy_coin(p_user_id uuid, p_ref text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  today date := (now() at time zone 'utc')::date;
  daily_allowance constant integer := 1; -- rules.DAILY_FREE_TIDY_COINS
  cost constant integer := 1; -- rules.TIDY_COIN_COST
  refund_ref text := 'refund:' || p_ref;
  spent_row public.aura_coin_ledger%rowtype;
  w public.aura_coin_wallets%rowtype;
  free_today integer;
begin
  if p_user_id is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if p_ref is null or length(trim(p_ref)) = 0 then raise exception 'Missing coin reference.'; end if;

  insert into public.aura_coin_wallets (user_id)
  values (p_user_id)
  on conflict (user_id) do nothing;

  select * into w from public.aura_coin_wallets where user_id = p_user_id for update;

  if exists (select 1 from public.aura_coin_ledger where ref = refund_ref) then
    free_today := case when w.last_free_used_on is distinct from today then daily_allowance else 0 end;
    return json_build_object(
      'refunded', false,
      'free_today', free_today,
      'paid', w.paid_coins,
      'total', free_today + w.paid_coins,
      'resets_at', ((today + 1)::timestamp at time zone 'utc')
    );
  end if;

  select * into spent_row
    from public.aura_coin_ledger
   where user_id = p_user_id and ref = p_ref and kind in ('daily_spend', 'paid_spend')
   limit 1;

  if not found then
    free_today := case when w.last_free_used_on is distinct from today then daily_allowance else 0 end;
    return json_build_object(
      'refunded', false,
      'free_today', free_today,
      'paid', w.paid_coins,
      'total', free_today + w.paid_coins,
      'resets_at', ((today + 1)::timestamp at time zone 'utc')
    );
  end if;

  if spent_row.kind = 'daily_spend' then
    if w.last_free_used_on = today then
      update public.aura_coin_wallets
         set last_free_used_on = null, updated_at = now()
       where user_id = p_user_id
      returning * into w;
    end if;
    insert into public.aura_coin_ledger (user_id, kind, delta, ref)
    values (p_user_id, 'daily_refund', cost, refund_ref);
  else
    update public.aura_coin_wallets
       set paid_coins = paid_coins + cost, updated_at = now()
     where user_id = p_user_id
    returning * into w;
    insert into public.aura_coin_ledger (user_id, kind, delta, ref)
    values (p_user_id, 'paid_refund', cost, refund_ref);
  end if;

  free_today := case when w.last_free_used_on is distinct from today then daily_allowance else 0 end;
  return json_build_object(
    'refunded', true,
    'free_today', free_today,
    'paid', w.paid_coins,
    'total', free_today + w.paid_coins,
    'resets_at', ((today + 1)::timestamp at time zone 'utc')
  );
end;
$$;
revoke all on function public.aura_refund_tidy_coin(uuid, text) from public, anon, authenticated;
grant execute on function public.aura_refund_tidy_coin(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- 4. aura_credit_purchased_coins: idempotent credit from payment webhooks.
-- ---------------------------------------------------------------------------

create or replace function public.aura_credit_purchased_coins(
  p_user_id uuid,
  p_coins integer,
  p_ref text,
  p_meta jsonb default '{}'::jsonb
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  today date := (now() at time zone 'utc')::date;
  daily_allowance constant integer := 1; -- rules.DAILY_FREE_TIDY_COINS
  w public.aura_coin_wallets%rowtype;
  free_today integer;
  credited boolean := false;
begin
  if p_user_id is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  if p_coins is null or p_coins not between 1 and 1000 then
    raise exception 'Coin pack size is out of range.';
  end if;
  if p_ref is null or length(trim(p_ref)) = 0 then
    raise exception 'Missing payment reference.';
  end if;

  insert into public.aura_coin_wallets (user_id)
  values (p_user_id)
  on conflict (user_id) do nothing;

  select * into w from public.aura_coin_wallets where user_id = p_user_id for update;

  begin
    insert into public.aura_coin_ledger (user_id, kind, delta, ref, meta)
    values (p_user_id, 'purchase', p_coins, p_ref, coalesce(p_meta, '{}'::jsonb));
    update public.aura_coin_wallets
       set paid_coins = paid_coins + p_coins, updated_at = now()
     where user_id = p_user_id
    returning * into w;
    credited := true;
  exception when unique_violation then
    credited := false;
  end;

  free_today := case when w.last_free_used_on is distinct from today then daily_allowance else 0 end;
  return json_build_object(
    'credited', credited,
    'free_today', free_today,
    'paid', w.paid_coins,
    'total', free_today + w.paid_coins,
    'resets_at', ((today + 1)::timestamp at time zone 'utc')
  );
end;
$$;
revoke all on function public.aura_credit_purchased_coins(uuid, integer, text, jsonb) from public, anon, authenticated;
grant execute on function public.aura_credit_purchased_coins(uuid, integer, text, jsonb) to service_role;
