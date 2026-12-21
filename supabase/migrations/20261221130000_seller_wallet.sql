-- Seller wallet: money a seller has earned on ABU, held for them until they move it out.
--
-- DealGuard releases a paid order into ABU's Anbarr Pay account. From now on that release
-- also credits each seller on the order with their own lines (less any part refunded to the
-- buyer). The seller then asks to move money to their Anbarr Pay wallet, Orange Money or
-- Afrimoney; ABU staff send it and mark the request paid, or turn it down, which puts the
-- money back in the wallet.
--
-- Balance of an account = its sale credits − its withdrawals that are pending or paid.
-- Safe to run more than once.

create table if not exists public.seller_wallet_credits (
  id bigserial primary key,
  -- order_items.store_id: a store id, or a single listing's own id.
  seller_id text not null,
  order_id text not null references public.orders(id) on delete cascade,
  amount_sle numeric(12, 2) not null check (amount_sle >= 0),
  created_at timestamptz not null default now(),
  unique (order_id, seller_id)
);

create index if not exists seller_wallet_credits_seller_idx
  on public.seller_wallet_credits (seller_id, created_at desc);

create table if not exists public.seller_withdrawals (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null,
  amount_sle numeric(12, 2) not null check (amount_sle > 0),
  destination text not null check (destination in ('anbarr', 'orange', 'afrimoney')),
  -- Phone number (or, for Anbarr Pay, the phone or email the wallet is registered with).
  account text not null,
  account_name text,
  status text not null default 'pending' check (status in ('pending', 'paid', 'rejected')),
  reference text,
  note text,
  decided_by text,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists seller_withdrawals_owner_idx
  on public.seller_withdrawals (owner_id, created_at desc);
create index if not exists seller_withdrawals_status_idx
  on public.seller_withdrawals (status, created_at);

-- Only the server (secret key) reads and writes the wallet.
alter table public.seller_wallet_credits enable row level security;
alter table public.seller_withdrawals enable row level security;

-- Credit every seller on a DealGuard order, once, when its money is released.
create or replace function public.credit_seller_wallets(p_order_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total numeric;
  v_refunded numeric;
  v_share numeric := 1;
begin
  select total_sle, coalesce(refunded_amount, 0) into v_total, v_refunded
  from public.orders where id = p_order_id;
  if not found then return; end if;
  if v_total > 0 and v_refunded > 0 then
    v_share := greatest(0, 1 - v_refunded / v_total);
  end if;

  insert into public.seller_wallet_credits (seller_id, order_id, amount_sle)
  select item.store_id, p_order_id, round(sum(item.quantity * item.unit_price_sle) * v_share, 2)
  from public.order_items item
  where item.order_id = p_order_id and item.store_id is not null
  group by item.store_id
  on conflict (order_id, seller_id) do nothing;
end;
$$;

create or replace function public.seller_wallet_on_release()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.escrow_status = 'released'
     and new.escrow_hold_id is not null
     and old.escrow_status is distinct from 'released' then
    perform public.credit_seller_wallets(new.id);
  end if;
  return new;
end;
$$;

drop trigger if exists seller_wallet_on_release on public.orders;
create trigger seller_wallet_on_release
  after update of escrow_status on public.orders
  for each row execute function public.seller_wallet_on_release();

-- Orders released before the wallet existed.
do $$
declare r record;
begin
  for r in select id from public.orders where escrow_status = 'released' and escrow_hold_id is not null loop
    perform public.credit_seller_wallets(r.id);
  end loop;
end;
$$;

-- Ask to move money out. Checks the balance and records the request in one step, under a
-- lock per account, so two quick taps can never take out more than the wallet holds.
create or replace function public.request_seller_withdrawal(
  p_owner_id text,
  p_seller_ids text[],
  p_amount numeric,
  p_destination text,
  p_account text,
  p_account_name text
)
returns public.seller_withdrawals
language plpgsql
security definer
set search_path = public
as $$
declare
  v_earned numeric;
  v_out numeric;
  v_row public.seller_withdrawals;
begin
  perform pg_advisory_xact_lock(hashtext('seller_wallet:' || p_owner_id));
  select coalesce(sum(amount_sle), 0) into v_earned
  from public.seller_wallet_credits where seller_id = any(coalesce(p_seller_ids, '{}'));
  select coalesce(sum(amount_sle), 0) into v_out
  from public.seller_withdrawals where owner_id = p_owner_id and status in ('pending', 'paid');
  if p_amount > v_earned - v_out then
    raise exception 'WALLET_INSUFFICIENT';
  end if;
  insert into public.seller_withdrawals (owner_id, amount_sle, destination, account, account_name)
  values (p_owner_id, p_amount, p_destination, p_account, p_account_name)
  returning * into v_row;
  return v_row;
end;
$$;

revoke all on function public.request_seller_withdrawal(text, text[], numeric, text, text, text) from public, anon, authenticated;
revoke all on function public.credit_seller_wallets(text) from public, anon, authenticated;
