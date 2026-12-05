-- Notifications in-app notification center
-- idempotent: safe to run more than once
-- Each notification belongs to a user, has a type, title/body, and may reference an order/booking/entity
--
-- This app authenticates with Clerk, so a user is a Clerk id (`user_...`) stored as text,
-- exactly like orders.buyer_id and clerk_profiles.clerk_id. There is no Supabase auth.users
-- row to reference, so no foreign key is declared here.

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  type text not null,
  title text not null,
  body text not null,
  link text, -- relative path or tracking number reference
  entity_type text, -- 'order' | 'booking' | 'service' | null
  entity_id text, -- order id (text, e.g. 'ord-...'), booking id, etc.
  read_at timestamptz,
  created_at timestamptz not null default now()
);

-- The type list lives in a constraint so a typo cannot silently store an unroutable
-- notification. It matches NotificationType in server/notifications.ts.
alter table public.notifications
  drop constraint if exists notifications_type_check;
alter table public.notifications
  add constraint notifications_type_check check (type in (
    'order_new',
    'order_paid_in_escrow',
    'order_confirmed',
    'order_packed',
    'order_handed_to_rider',
    'order_in_transit',
    'order_delivered',
    'order_cancelled',
    'order_disputed',
    'order_funds_released',
    'booking_new',
    'booking_cancelled',
    'booking_funds_released',
    'payment_secured',
    'system'
  ));

-- Index for fetching unread notifications per user, newest first
create index if not exists notifications_user_unread_idx
  on public.notifications (user_id, read_at desc)
  where read_at is null;

-- Index for the full inbox page, which pages per user newest first
create index if not exists notifications_user_created_idx
  on public.notifications (user_id, created_at desc);

-- Index for looking up notifications by entity (order or booking)
create index if not exists notifications_entity_idx
  on public.notifications (entity_type, entity_id)
  where entity_id is not null;

-- Enable RLS: users can only read/update their own rows
alter table public.notifications enable row level security;

-- Policy: users can select their own notifications.
-- Clerk sessions carry the Clerk user id in the JWT `sub` claim, which is what the rest
-- of the schema uses (see 20261110100000_clerk_auth.sql); auth.uid() is always null here.
drop policy if exists "Users can read own notifications" on public.notifications;
create policy "Users can read own notifications"
  on public.notifications for select
  using ((select auth.jwt() ->> 'sub') = user_id);

-- Policy: users can update their own read_at timestamp
drop policy if exists "Users can mark own notifications as read" on public.notifications;
create policy "Users can mark own notifications as read"
  on public.notifications for update
  using ((select auth.jwt() ->> 'sub') = user_id)
  with check ((select auth.jwt() ->> 'sub') = user_id and read_at is not null);

-- Make PostgREST pick up the new table immediately instead of waiting for its cache
-- to expire.
notify pgrst, 'reload schema';
