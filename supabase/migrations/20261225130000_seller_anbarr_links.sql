-- Each seller's own Anbarr Pay wallet, connected by approving ABU's request in the Anbarr Pay app.
--
-- ABU used to pay an Anbarr Pay withdrawal to whatever account had the phone number or email the
-- seller typed. Now the seller connects their wallet once: ABU asks Anbarr Pay for a wallet link,
-- the seller approves it with their PIN in the Anbarr Pay app, and Anbarr Pay withdrawals go to
-- that account through the link and to no other (server/sellerAnbarrLink.ts). Without an approved
-- link, an Anbarr Pay withdrawal waits and nothing is sent.
--
-- Safe to run more than once.

create table if not exists public.seller_anbarr_links (
  owner_id       text primary key,
  link_id        text not null,
  status         text not null check (status in ('pending', 'approved', 'declined', 'expired', 'revoked')),
  account        text not null,
  account_handle text,
  account_name   text,
  requested_at   timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

alter table public.seller_anbarr_links enable row level security;

-- The approved link a seller had when they asked for an Anbarr Pay withdrawal.
alter table public.seller_withdrawals add column if not exists wallet_link_id text;
