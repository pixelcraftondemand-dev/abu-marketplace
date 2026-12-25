-- Seller withdrawals paid through Anbarr Pay's payout API.
--
-- When automatic payouts are on (ABU_AUTO_PAYOUTS=on), ABU asks Anbarr Pay to send the money
-- as soon as a seller asks, from ABU's own Anbarr Pay balance. Two new statuses:
--   sending  Anbarr Pay has the payout and is sending it to Orange Money or Afrimoney
--   failed   Anbarr Pay could not send it; the money is back in the seller's wallet
-- A request Anbarr Pay could not take at all stays pending for staff, who can send it again,
-- pay it by hand or turn it down, as before.
--
-- Balance of an account = its sale credits − its withdrawals that are pending, sending or paid.
-- Safe to run more than once.

alter table public.seller_withdrawals drop constraint if exists seller_withdrawals_status_check;
alter table public.seller_withdrawals
  add constraint seller_withdrawals_status_check
  check (status in ('pending', 'sending', 'paid', 'failed', 'rejected'));

-- Anbarr Pay's payout id, its fee, why it failed, and when ABU first asked Anbarr Pay to pay it.
alter table public.seller_withdrawals add column if not exists payout_id text;
alter table public.seller_withdrawals add column if not exists payout_fee_sle numeric(12, 2);
alter table public.seller_withdrawals add column if not exists failure_reason text;
alter table public.seller_withdrawals add column if not exists payout_requested_at timestamptz;

create index if not exists seller_withdrawals_payout_idx
  on public.seller_withdrawals (payout_id) where payout_id is not null;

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
  from public.seller_withdrawals where owner_id = p_owner_id and status in ('pending', 'sending', 'paid');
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
