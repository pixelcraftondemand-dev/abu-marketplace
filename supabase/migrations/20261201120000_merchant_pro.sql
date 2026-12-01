-- Abu Merchant Pro: the paid entitlement that unlocks the merchant AI tools.
--
-- One row per merchant account. `active_until` is the single source of truth: an expired
-- row stays for support history but no longer unlocks anything. Only the API's service
-- role writes here; the browser never reads or writes this table directly.
create table if not exists public.merchant_entitlements (
  owner_id text primary key,
  plan text not null,
  active_until timestamptz not null,
  payment_provider text,
  payment_reference text,
  payment_phone text,
  updated_at timestamptz not null default now()
);

alter table public.merchant_entitlements enable row level security;
