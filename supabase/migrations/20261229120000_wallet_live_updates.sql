-- Live wallet balance: a small record each time money in a wallet moves, so an open wallet
-- page can update by itself instead of waiting for the seller to refresh.
--
-- One row is written when:
--   * DealGuard credits a seller (seller_wallet_credits insert),
--   * a withdrawal is asked for or changes status (pending, sending, paid, failed, rejected),
--   * a paid order's DealGuard hold starts, is released or is refunded (orders.escrow_status),
--     once for every store on that order, since that changes "held until delivery".
--
-- wallet_key is the key the server watches: a store id (or single listing id) for credits and
-- holds, the owner's account id for withdrawals. Rows hold no amounts or names; the server reads
-- the wallet itself when one arrives. The server watches through Supabase Realtime when the
-- table is in the supabase_realtime publication, and otherwise checks the newest id every few
-- seconds. Rows older than two days are cleared out as new ones arrive.
--
-- Safe to run more than once.

create table if not exists public.wallet_events (
  id bigserial primary key,
  wallet_key text not null,
  kind text not null check (kind in ('credit', 'withdrawal', 'hold')),
  created_at timestamptz not null default now()
);

create index if not exists wallet_events_key_idx on public.wallet_events (wallet_key, id desc);
create index if not exists wallet_events_created_idx on public.wallet_events (created_at);

-- Only the server (secret key) reads it.
alter table public.wallet_events enable row level security;

create or replace function public.note_wallet_event(p_key text, p_kind text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_key is null or p_key = '' then return; end if;
  insert into public.wallet_events (wallet_key, kind) values (p_key, p_kind);
  -- Keep the table small: about one write in fifty clears rows nobody will read again.
  if random() < 0.02 then
    delete from public.wallet_events where created_at < now() - interval '2 days';
  end if;
end;
$$;

create or replace function public.wallet_event_on_credit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.note_wallet_event(new.seller_id, 'credit');
  return new;
end;
$$;

drop trigger if exists wallet_event_on_credit on public.seller_wallet_credits;
create trigger wallet_event_on_credit
  after insert on public.seller_wallet_credits
  for each row execute function public.wallet_event_on_credit();

create or replace function public.wallet_event_on_withdrawal()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    perform public.note_wallet_event(new.owner_id, 'withdrawal');
  end if;
  return new;
end;
$$;

drop trigger if exists wallet_event_on_withdrawal on public.seller_withdrawals;
create trigger wallet_event_on_withdrawal
  after insert or update of status on public.seller_withdrawals
  for each row execute function public.wallet_event_on_withdrawal();

create or replace function public.wallet_event_on_hold()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
begin
  if tg_op = 'UPDATE' and new.escrow_status is not distinct from old.escrow_status then
    return new;
  end if;
  if new.escrow_status is null then return new; end if;
  for r in
    select distinct store_id from public.order_items where order_id = new.id and store_id is not null
  loop
    perform public.note_wallet_event(r.store_id, 'hold');
  end loop;
  return new;
end;
$$;

drop trigger if exists wallet_event_on_hold on public.orders;
create trigger wallet_event_on_hold
  after insert or update of escrow_status on public.orders
  for each row execute function public.wallet_event_on_hold();

-- Let Supabase Realtime announce new rows, where this project has Realtime.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'wallet_events'
     ) then
    alter publication supabase_realtime add table public.wallet_events;
  end if;
end;
$$;
