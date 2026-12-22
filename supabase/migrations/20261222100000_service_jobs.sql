-- Hiring an artisan, from the request to the review.
--
-- * What the customer asks for is a row in service_bookings, as before. When the artisan accepts,
--   the job gets an order of its own (kind 'service'), so DealGuard, refunds, reports and the
--   wallet treat it exactly like something bought in the shop.
-- * From then on the order is the truth about the job, and a trigger keeps the booking in step
--   with it. Nothing has to remember to update both.
-- * Every step runs under a lock on the booking or its order, so an artisan accepting while the
--   customer cancels ends as one or the other, never half of each.
--
-- Safe to run more than once.

alter table public.service_bookings
  -- The order behind an accepted job. Null while the artisan has not answered.
  add column if not exists order_id text references public.orders (id) on delete set null,
  add column if not exists payment_method text not null default 'cash',
  add column if not exists customer_email text,
  -- What the artisan charges for this job, agreed when they accept it.
  add column if not exists price numeric(12, 2),
  add column if not exists artisan_note text,
  -- Why it was turned down or cancelled, and by whom.
  add column if not exists reason text,
  add column if not exists closed_by text,
  add column if not exists responded_at timestamptz,
  add column if not exists closed_at timestamptz;

alter table public.service_bookings drop constraint if exists service_bookings_status_check;
alter table public.service_bookings add constraint service_bookings_status_check check (status in (
  'requested', 'undelivered', 'accepted', 'declined', 'started', 'done', 'completed',
  'cancelled', 'disputed', 'refunded'
));
alter table public.service_bookings drop constraint if exists service_bookings_payment_method_check;
alter table public.service_bookings add constraint service_bookings_payment_method_check
  check (payment_method in ('cash', 'anbarr'));
alter table public.service_bookings drop constraint if exists service_bookings_closed_by_check;
alter table public.service_bookings add constraint service_bookings_closed_by_check
  check (closed_by is null or closed_by in ('customer', 'artisan', 'system', 'support'));

create unique index if not exists service_bookings_order_idx on public.service_bookings (order_id);
create index if not exists service_bookings_waiting_idx
  on public.service_bookings (updated_at) where status in ('requested', 'undelivered');

-- Requests sent before artisans could answer them here get the full waiting time from today.
update public.service_bookings set updated_at = now()
  where status in ('requested', 'undelivered') and order_id is null;

-- The artisan takes the job at a price. The order, its one line and the answer are saved together.
create or replace function public.accept_booking(
  p_booking_id uuid,
  p_artisan_id text,
  p_price numeric,
  p_note text,
  p_tracking_number text,
  p_destination_id text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_booking public.service_bookings;
  v_order_id text;
begin
  select * into v_booking from public.service_bookings where id = p_booking_id for update;
  if not found or v_booking.artisan_id is distinct from p_artisan_id then raise exception 'BOOKING_NOT_FOUND'; end if;
  if v_booking.status = 'cancelled' then raise exception 'BOOKING_CANCELLED'; end if;
  if v_booking.status not in ('requested', 'undelivered') then raise exception 'ALREADY_ANSWERED'; end if;

  -- One order per booking, named after it: pressing twice can never make two.
  v_order_id := 'job-' || v_booking.id::text;
  perform public.place_order(
    jsonb_build_object(
      'id', v_order_id,
      'kind', 'service',
      'tracking_number', p_tracking_number,
      'buyer_id', v_booking.customer_id,
      'buyer_email', v_booking.customer_email,
      'recipient_name', v_booking.customer_name,
      'phone', v_booking.customer_phone,
      'destination_id', p_destination_id,
      'street_address', v_booking.location,
      'payment_method', v_booking.payment_method,
      'payment_status', case when v_booking.payment_method = 'cash' then 'pending_delivery_inspection' else 'awaiting_payment' end,
      'order_status', 'placed',
      'subtotal_sle', p_price,
      'delivery_fee_sle', 0,
      'total_sle', p_price
    ),
    jsonb_build_array(jsonb_build_object(
      'product_id', v_booking.service_id,
      'store_id', v_booking.service_id,
      'title', v_booking.service_title,
      'quantity', 1,
      'unit_price_sle', p_price
    ))
  );
  insert into public.order_status_history (order_id, from_status, to_status, actor_id, actor_role, store_id, message)
  values (v_order_id, null, 'placed', p_artisan_id, 'artisan', v_booking.service_id, 'The artisan accepted the job');

  update public.service_bookings
    set status = 'accepted', order_id = v_order_id, price = p_price, artisan_note = nullif(p_note, ''),
        responded_at = now(), updated_at = now()
    where id = p_booking_id;
  return v_order_id;
end;
$$;

-- Ends a request that has no job yet: the artisan turns it down, the customer changes their mind,
-- or nobody answered it in time.
create or replace function public.close_booking_request(
  p_booking_id uuid,
  p_closed_by text,
  p_actor_id text,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_booking public.service_bookings;
begin
  select * into v_booking from public.service_bookings where id = p_booking_id for update;
  if not found
     or (p_closed_by = 'artisan' and v_booking.artisan_id is distinct from p_actor_id)
     or (p_closed_by = 'customer' and v_booking.customer_id is distinct from p_actor_id) then
    raise exception 'BOOKING_NOT_FOUND';
  end if;
  if v_booking.status = 'cancelled' then raise exception 'BOOKING_CANCELLED'; end if;
  if v_booking.status not in ('requested', 'undelivered') then raise exception 'ALREADY_ANSWERED'; end if;

  update public.service_bookings
    set status = case when p_closed_by = 'artisan' then 'declined' else 'cancelled' end,
        closed_by = p_closed_by, reason = nullif(p_reason, ''), closed_at = now(), updated_at = now(),
        responded_at = case when p_closed_by = 'artisan' then now() else responded_at end
    where id = p_booking_id;
end;
$$;

-- The artisan has seen the work and the price changes. Only before it is paid and before it starts:
-- a customer never owes more than they agreed to.
create or replace function public.reprice_job(p_booking_id uuid, p_artisan_id text, p_price numeric, p_note text)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_booking public.service_bookings;
  v_order public.orders;
begin
  select * into v_booking from public.service_bookings where id = p_booking_id;
  if not found or v_booking.artisan_id is distinct from p_artisan_id then raise exception 'BOOKING_NOT_FOUND'; end if;
  if v_booking.order_id is null then raise exception 'NOT_ACCEPTED'; end if;
  -- Always the order first, then the booking: the same way round as every other step.
  select * into v_order from public.orders where id = v_booking.order_id for update;
  if not found then raise exception 'BOOKING_NOT_FOUND'; end if;
  if v_order.order_status <> 'placed' then raise exception 'PRICE_FIXED'; end if;
  if v_order.payment_status in ('paid', 'authorized', 'completed') or v_order.escrow_hold_id is not null then
    raise exception 'PRICE_PAID';
  end if;

  update public.order_items set unit_price_sle = p_price where order_id = v_order.id;
  update public.orders set subtotal_sle = p_price, total_sle = p_price, updated_at = now() where id = v_order.id;
  update public.service_bookings
    set price = p_price, artisan_note = coalesce(nullif(p_note, ''), artisan_note), updated_at = now()
    where id = p_booking_id;
  insert into public.order_status_history (order_id, from_status, to_status, actor_id, actor_role, store_id, message)
  values (v_order.id, v_order.order_status, v_order.order_status, p_artisan_id, 'artisan', v_booking.service_id,
          'The artisan changed the price from ' || v_order.total_sle || ' to ' || p_price);
  return v_order.total_sle;
end;
$$;

-- The customer paid the earlier price in the same moment as the artisan raised it. What they paid
-- is what they agreed to, so that is the price.
create or replace function public.job_price_is_what_was_paid(p_order_id text, p_paid numeric)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform 1 from public.orders where id = p_order_id and kind = 'service' and total_sle > p_paid for update;
  if not found then return; end if;
  update public.order_items set unit_price_sle = p_paid where order_id = p_order_id;
  update public.orders set subtotal_sle = p_paid, total_sle = p_paid, updated_at = now() where id = p_order_id;
  update public.service_bookings set price = p_paid, updated_at = now() where order_id = p_order_id;
end;
$$;

-- A running job's booking always says what its order says.
create or replace function public.booking_follows_order()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
begin
  v_status := case
    when new.order_status in ('cancelled', 'refunded', 'disputed', 'completed') then new.order_status
    when new.order_status = 'delivered' then
      -- Finished is the artisan's word; it is complete when the customer agrees or the money moved.
      case when new.delivery_confirmed_by = 'customer' or new.escrow_status = 'released' then 'completed' else 'done' end
    when new.order_status in ('in_transit', 'handed_to_rider') then 'started'
    else 'accepted'
  end;
  update public.service_bookings
    set status = v_status,
        payment_method = case when new.payment_method in ('cash', 'anbarr') then new.payment_method else payment_method end,
        reason = case when v_status = 'cancelled' then new.cancel_reason else reason end,
        closed_by = case
          when v_status = 'cancelled' then
            case new.cancelled_by when 'buyer' then 'customer' when 'seller' then 'artisan' else new.cancelled_by end
          when v_status = 'refunded' then 'support'
          else null
        end,
        closed_at = case when v_status in ('completed', 'cancelled', 'refunded') then coalesce(closed_at, now()) else null end,
        updated_at = now()
    where order_id = new.id;
  return null;
end;
$$;

drop trigger if exists booking_follows_order on public.orders;
create trigger booking_follows_order
  after update of order_status, delivery_confirmed_by, escrow_status, payment_method on public.orders
  for each row when (new.kind = 'service')
  execute function public.booking_follows_order();

-- What each artisan's page may claim: the stars real customers gave, and the jobs really completed.
create or replace function public.service_scores()
returns table (service_id text, rating numeric, reviews bigint, jobs bigint)
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(r.service_id, j.service_id), coalesce(r.rating, 0), coalesce(r.reviews, 0), coalesce(j.jobs, 0)
  from (
    select sr.service_id, round(avg(sr.rating), 2) as rating, count(*) as reviews
    from public.service_reviews sr group by sr.service_id
  ) r
  full join (
    select b.service_id, count(*) as jobs
    from public.service_bookings b where b.status = 'completed' group by b.service_id
  ) j on j.service_id = r.service_id;
$$;

-- Only the server (secret key) may run these.
revoke all on function public.accept_booking(uuid, text, numeric, text, text, text) from public, anon, authenticated;
revoke all on function public.close_booking_request(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.reprice_job(uuid, text, numeric, text) from public, anon, authenticated;
revoke all on function public.job_price_is_what_was_paid(text, numeric) from public, anon, authenticated;
revoke all on function public.booking_follows_order() from public, anon, authenticated;
revoke all on function public.service_scores() from public, anon, authenticated;
grant execute on function public.accept_booking(uuid, text, numeric, text, text, text) to service_role;
grant execute on function public.close_booking_request(uuid, text, text, text) to service_role;
grant execute on function public.reprice_job(uuid, text, numeric, text) to service_role;
grant execute on function public.job_price_is_what_was_paid(text, numeric) to service_role;
grant execute on function public.service_scores() to service_role;

notify pgrst, 'reload schema';
