-- The order flow, from basket to refund, made safe.
--
-- * An order, its lines and its stock are saved in one step: a basket can never be half saved,
--   and an item with none left can never be sold again.
-- * Cancelling (the buyer), declining (a seller), expiring (nobody paid), confirming a delivery
--   and reporting a problem each run under one lock on the order, so two people pressing at the
--   same moment can never leave it half cancelled and half packed.
-- * A refund that is owed is written down (`refund_due`) before any money moves, and is retried
--   until the buyer has it.
-- * A seller who declines their part of a shared order does not reduce what the others earn, and
--   a parcel from one seller never closes (or pays for) another seller's part.
--
-- Safe to run more than once.

alter table public.orders
  -- 'goods' is a parcel; 'service' is the payment for an artisan's job.
  add column if not exists kind text not null default 'goods',
  -- The part of refunded_amount that belongs to sellers who declined their lines.
  add column if not exists declined_amount numeric(12, 2) not null default 0,
  -- refunded_amount has been decided, but the money has not been confirmed as returned yet.
  add column if not exists refund_due boolean not null default false,
  -- One server at a time returns the money; a claim older than two minutes was abandoned.
  add column if not exists refund_started_at timestamptz,
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancelled_by text,
  add column if not exists cancel_reason text;

alter table public.orders drop constraint if exists orders_kind_check;
alter table public.orders add constraint orders_kind_check check (kind in ('goods', 'service'));
alter table public.orders drop constraint if exists orders_cancelled_by_check;
alter table public.orders add constraint orders_cancelled_by_check
  check (cancelled_by is null or cancelled_by in ('buyer', 'seller', 'system', 'support'));

create index if not exists orders_refund_due_idx on public.orders (updated_at) where refund_due;
create index if not exists orders_escrow_held_idx on public.orders (delivered_at) where escrow_status = 'held';

-- How many units this line really took out of stock: a shopper may order more than the seller
-- has counted, and a cancelled order must put back exactly what it took.
alter table public.order_items add column if not exists stock_taken integer;

-- Where the order stood when the buyer reported a problem.
alter table public.disputes add column if not exists opened_from text;

alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type in (
  'order_new', 'order_paid_in_escrow', 'order_confirmed', 'order_packed', 'order_handed_to_rider',
  'order_in_transit', 'order_delivered', 'order_cancelled', 'order_disputed', 'order_funds_released',
  'order_refunded',
  'booking_new', 'booking_accepted', 'booking_declined', 'booking_paid', 'booking_started', 'booking_done',
  'booking_completed', 'booking_cancelled', 'booking_disputed', 'booking_funds_released',
  'payment_secured', 'system'
));

-- Where an order stands, from its lines: everything delivered closes it, one parcel on the road
-- puts it in transit, and a cancelled line no longer counts.
create or replace function public.order_status_from_lines(p_order_id text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when count(*) = 0 then 'cancelled'
    when bool_and(fulfillment_status = 'delivered') then 'delivered'
    when bool_or(fulfillment_status in ('dispatched', 'delivered')) then 'in_transit'
    when bool_and(fulfillment_status = 'packed') then 'packed'
    else 'placed' end
  from public.order_items
  where order_id = p_order_id and fulfillment_status <> 'cancelled';
$$;

-- Takes what was bought out of stock. A shopper may order more than the seller has counted (the
-- seller can restock or decline), but an item with none left is sold out: OUT_OF_STOCK.
create or replace function public.take_order_stock(p_order_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  line record;
  v_stock numeric;
  v_taken integer;
  v_listing uuid;
begin
  -- Always in the same order, so two baskets holding the same items never wait on each other.
  for line in
    select id, product_id, title, quantity from public.order_items
    where order_id = p_order_id order by product_id, id
  loop
    v_taken := null;
    select stock_count into v_stock from public.products where id = line.product_id for update;
    if found then
      if v_stock <= 0 then
        raise exception 'OUT_OF_STOCK' using detail = line.title;
      end if;
      v_taken := least(v_stock, line.quantity)::integer;
      update public.products set stock_count = stock_count - v_taken, updated_at = now()
        where id = line.product_id;
    else
      -- A person who listed one item has no row in products: the stock is in the listing itself.
      select id, (payload ->> 'stockCount')::numeric into v_listing, v_stock
        from public.store_submissions
        where kind = 'product' and status = 'approved' and created_store_id = line.product_id
          and jsonb_typeof(payload -> 'stockCount') = 'number'
        limit 1
        for update;
      if found then
        if v_stock <= 0 then
          raise exception 'OUT_OF_STOCK' using detail = line.title;
        end if;
        v_taken := least(v_stock, line.quantity)::integer;
        update public.store_submissions
          set payload = jsonb_set(payload, '{stockCount}', to_jsonb(v_stock - v_taken))
          where id = v_listing;
      end if;
    end if;
    if v_taken is not null then
      update public.order_items set stock_taken = v_taken where id = line.id;
    end if;
  end loop;
end;
$$;

-- Puts the units of an order's live lines (all of them, or some sellers' only) back on sale.
create or replace function public.return_order_stock(p_order_id text, p_seller_ids text[] default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  line record;
begin
  for line in
    select product_id, sum(coalesce(stock_taken, quantity))::integer as units
    from public.order_items
    where order_id = p_order_id and fulfillment_status <> 'cancelled'
      and (p_seller_ids is null or store_id = any (p_seller_ids))
    group by 1
    order by 1
  loop
    update public.products
      set stock_count = stock_count + line.units, updated_at = now()
      where id = line.product_id;
    if found then continue; end if;
    update public.store_submissions
      set payload = jsonb_set(payload, '{stockCount}', to_jsonb((payload ->> 'stockCount')::numeric + line.units))
      where kind = 'product' and created_store_id = line.product_id
        and jsonb_typeof(payload -> 'stockCount') = 'number';
  end loop;
end;
$$;

-- Saves an order with its lines and takes the stock, all or nothing.
create or replace function public.place_order(p_order jsonb, p_items jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_kind text := coalesce(p_order ->> 'kind', 'goods');
begin
  insert into public.orders (
    id, tracking_number, buyer_id, buyer_email, recipient_name, phone, destination_id, street_address,
    landmark, payment_method, payment_status, order_status, subtotal_sle, delivery_fee_sle, total_sle, kind
  )
  select o.id, o.tracking_number, o.buyer_id, o.buyer_email, o.recipient_name, o.phone, o.destination_id,
         o.street_address, o.landmark, o.payment_method, o.payment_status, o.order_status,
         o.subtotal_sle, o.delivery_fee_sle, o.total_sle, v_kind
  from jsonb_populate_record(null::public.orders, p_order) o;

  insert into public.order_items (order_id, product_id, store_id, title, quantity, unit_price_sle)
  select p_order ->> 'id', item ->> 'product_id', item ->> 'store_id', item ->> 'title',
         (item ->> 'quantity')::integer, (item ->> 'unit_price_sle')::numeric
  from jsonb_array_elements(p_items) item;

  if v_kind = 'goods' then
    perform public.take_order_stock(p_order ->> 'id');
  end if;
end;
$$;

-- Cancels a whole order nobody has started on. Stock goes back on sale; money held by DealGuard
-- is written down as owed to the buyer (`refund_due`) and returned by the server right after.
create or replace function public.cancel_order(
  p_order_id text,
  p_actor_id text,
  p_cancelled_by text,
  p_reason text,
  p_message text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_held boolean;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_order.order_status in ('cancelled', 'refunded') then raise exception 'ALREADY_CANCELLED'; end if;
  if v_order.order_status = 'disputed' then raise exception 'IN_DISPUTE'; end if;
  if v_order.order_status in ('delivered', 'completed') then raise exception 'ALREADY_DELIVERED'; end if;

  perform 1 from public.order_items where order_id = p_order_id for update;
  if exists (
    select 1 from public.order_items
    where order_id = p_order_id and fulfillment_status in ('packed', 'dispatched', 'delivered')
  ) or v_order.order_status in ('packed', 'handed_to_rider', 'in_transit') then
    raise exception 'ALREADY_PROCESSED';
  end if;

  v_held := coalesce(v_order.escrow_status = 'held' and v_order.escrow_hold_id like 'anbarr:%', false);
  if v_order.payment_status = 'paid' and not v_held then raise exception 'PAYMENT_NOT_HELD'; end if;
  -- Only an order nobody paid for may be cancelled by the clock.
  if p_cancelled_by = 'system' and v_held then raise exception 'ORDER_PAID'; end if;

  perform public.return_order_stock(p_order_id);
  update public.order_items set fulfillment_status = 'cancelled' where order_id = p_order_id;
  update public.orders
    set order_status = 'cancelled',
        cancelled_at = now(),
        cancelled_by = p_cancelled_by,
        cancel_reason = nullif(p_reason, ''),
        refunded_amount = case when v_held then total_sle else refunded_amount end,
        refund_due = v_held,
        payment_status = case when v_held then payment_status else 'cancelled' end,
        updated_at = now()
    where id = p_order_id;
  insert into public.order_status_history (order_id, from_status, to_status, actor_id, actor_role, message)
  values (p_order_id, v_order.order_status, 'cancelled', p_actor_id, p_cancelled_by, p_message);

  return jsonb_build_object(
    'refundDue', v_held,
    'amount', case when v_held then v_order.total_sle - v_order.refunded_amount else 0 end
  );
end;
$$;

-- A seller cannot send their part of an order. Their lines are cancelled and, when DealGuard
-- holds the money, that part is owed back to the buyer. If nothing else is left in the order,
-- the whole order is cancelled and everything (delivery fee included) goes back. A parcel on the
-- road can no longer be turned down; a job an artisan has started and cannot finish can.
create or replace function public.decline_order_lines(
  p_order_id text,
  p_seller_ids text[],
  p_actor_id text,
  p_reason text,
  p_message text,
  p_out_of_stock boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_held boolean;
  v_amount numeric;
  v_status text;
  v_products text[];
  v_open text[] := array['placed', 'packed'];
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_order.order_status in ('cancelled', 'refunded') then raise exception 'ALREADY_CANCELLED'; end if;
  if v_order.order_status = 'disputed' then raise exception 'IN_DISPUTE'; end if;
  if v_order.order_status in ('delivered', 'completed') then raise exception 'ALREADY_DELIVERED'; end if;

  if v_order.kind = 'service' then v_open := v_open || 'dispatched'::text; end if;
  perform 1 from public.order_items where order_id = p_order_id for update;
  if exists (
    select 1 from public.order_items
    where order_id = p_order_id and store_id = any (p_seller_ids)
      and fulfillment_status in ('dispatched', 'delivered') and fulfillment_status <> all (v_open)
  ) then
    raise exception 'ALREADY_SENT';
  end if;
  select sum(quantity * unit_price_sle), array_agg(distinct product_id) into v_amount, v_products
    from public.order_items
    where order_id = p_order_id and store_id = any (p_seller_ids) and fulfillment_status = any (v_open);
  if v_amount is null then raise exception 'NOTHING_TO_DECLINE'; end if;

  v_held := coalesce(v_order.escrow_status = 'held' and v_order.escrow_hold_id like 'anbarr:%', false);
  if v_order.payment_status = 'paid' and not v_held then raise exception 'PAYMENT_NOT_HELD'; end if;

  if v_order.kind = 'goods' and p_out_of_stock then
    -- The seller has none: stop selling it.
    update public.products set stock_count = 0, updated_at = now() where id = any (v_products);
    update public.store_submissions set payload = jsonb_set(payload, '{stockCount}', '0'::jsonb)
      where kind = 'product' and created_store_id = any (v_products)
        and jsonb_typeof(payload -> 'stockCount') = 'number';
  elsif v_order.kind = 'goods' then
    perform public.return_order_stock(p_order_id, p_seller_ids);
  end if;
  update public.order_items set fulfillment_status = 'cancelled'
    where order_id = p_order_id and store_id = any (p_seller_ids);
  v_status := public.order_status_from_lines(p_order_id);

  if v_status = 'cancelled' then
    v_amount := v_order.total_sle - v_order.refunded_amount;
    update public.orders
      set order_status = 'cancelled', cancelled_at = now(), cancelled_by = 'seller',
          cancel_reason = nullif(p_reason, ''),
          refunded_amount = case when v_held then total_sle else refunded_amount end,
          refund_due = v_held,
          payment_status = case when v_held then payment_status else 'cancelled' end,
          updated_at = now()
      where id = p_order_id;
  elsif v_held then
    update public.orders
      set refunded_amount = refunded_amount + v_amount, declined_amount = declined_amount + v_amount,
          refund_due = true, order_status = v_status, updated_at = now(),
          delivered_at = case when v_status = 'delivered' then coalesce(delivered_at, now()) else delivered_at end
      where id = p_order_id;
  else
    -- Nothing was paid yet: the buyer simply owes less.
    update public.orders
      set subtotal_sle = greatest(0, subtotal_sle - v_amount), total_sle = greatest(0, total_sle - v_amount),
          order_status = v_status, updated_at = now(),
          payment_status = case when v_status = 'delivered' and coalesce(payment_method, 'cash') = 'cash' then 'paid' else payment_status end,
          delivered_at = case when v_status = 'delivered' then coalesce(delivered_at, now()) else delivered_at end
      where id = p_order_id;
  end if;

  insert into public.order_status_history (order_id, from_status, to_status, actor_id, actor_role, store_id, message)
  values (
    p_order_id, v_order.order_status, case when v_status = 'cancelled' then 'cancelled' else 'part_cancelled' end,
    p_actor_id, 'merchant', p_seller_ids[1], p_message
  );

  return jsonb_build_object(
    'orderCancelled', v_status = 'cancelled', 'refundDue', v_held, 'amount', v_amount, 'orderStatus', v_status
  );
end;
$$;

-- Moves lines one stage on: a seller's own (packed, handed over, delivered), or everything a rider
-- collects when no seller is named. Refused when the order was cancelled, reported, not paid, or
-- moved by someone else a moment ago. A seller's own word that it was delivered starts the buyer's
-- three days to report a problem.
create or replace function public.advance_order_lines(
  p_order_id text,
  p_seller_ids text[],
  p_from text,
  p_to text,
  p_actor_id text,
  p_actor_role text,
  p_message text,
  p_rider_name text,
  p_rider_phone text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_store text;
  v_status text;
  v_cash boolean;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_order.order_status in ('cancelled', 'refunded') then raise exception 'ALREADY_CANCELLED'; end if;
  if v_order.order_status = 'disputed' then raise exception 'IN_DISPUTE'; end if;
  v_cash := coalesce(v_order.payment_method, 'cash') = 'cash';
  if not v_cash and coalesce(v_order.payment_status, '') not in ('paid', 'authorized', 'completed') then
    raise exception 'NOT_PAID';
  end if;

  update public.order_items set fulfillment_status = p_to
    where order_id = p_order_id and fulfillment_status = p_from
      and (p_seller_ids is null or store_id = any (p_seller_ids));
  if not found then raise exception 'ORDER_CHANGED'; end if;
  select min(store_id) into v_store from public.order_items
    where order_id = p_order_id and p_seller_ids is not null and store_id = any (p_seller_ids);

  v_status := public.order_status_from_lines(p_order_id);
  update public.orders
    set order_status = v_status,
        dispatched_at = case when p_to = 'dispatched' then now() else dispatched_at end,
        rider_name = case when p_to = 'dispatched' then coalesce(nullif(p_rider_name, ''), rider_name) else rider_name end,
        rider_phone = case when p_to = 'dispatched' then coalesce(nullif(p_rider_phone, ''), rider_phone) else rider_phone end,
        delivered_at = case when v_status = 'delivered' then coalesce(delivered_at, now()) else delivered_at end,
        delivery_confirmed_by = case when v_status = 'delivered' then coalesce(delivery_confirmed_by, 'merchant') else delivery_confirmed_by end,
        delivery_confirmed_at = case when v_status = 'delivered' then coalesce(delivery_confirmed_at, now()) else delivery_confirmed_at end,
        payment_status = case when v_status = 'delivered' and v_cash then 'paid' else payment_status end,
        updated_at = now()
    where id = p_order_id;
  insert into public.order_status_history (order_id, from_status, to_status, actor_id, actor_role, store_id, message)
  values (p_order_id, p_from, p_to, p_actor_id, p_actor_role, v_store, p_message);
  return v_status;
end;
$$;

-- Records a handover: everything that is on its way has arrived. Another seller's part that has
-- not left yet stays open, and with it the order (and the money DealGuard holds). A buyer may also
-- confirm a packed parcel nobody marked as sent, such as one they collected themselves. When
-- everything has arrived the order is delivered, and cash taken at the door is written as paid.
create or replace function public.confirm_delivery(
  p_order_id text,
  p_confirmed_by text,
  p_actor_id text,
  p_used_key boolean,
  p_message text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_ready text[] := array['dispatched'];
  v_proof boolean := p_used_key or p_confirmed_by = 'customer';
  v_closed integer;
  v_status text;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_order.order_status in ('cancelled', 'refunded') then raise exception 'ALREADY_CANCELLED'; end if;
  if v_order.order_status = 'disputed' then raise exception 'IN_DISPUTE'; end if;
  if coalesce(v_order.payment_method, 'cash') <> 'cash'
     and coalesce(v_order.payment_status, '') not in ('paid', 'authorized', 'completed') then
    raise exception 'NOT_PAID';
  end if;

  if v_order.order_status in ('delivered', 'completed') then
    -- The seller said it was delivered; now the buyer (or their key) agrees, which settles it.
    if not v_proof or v_order.delivery_key_used_at is not null or v_order.delivery_confirmed_by = 'customer' then
      raise exception 'ALREADY_DELIVERED';
    end if;
    update public.orders
      set delivery_confirmed_by = p_confirmed_by, delivery_confirmed_at = now(),
          delivery_key_used_at = case when p_used_key then now() else delivery_key_used_at end,
          delivered_at = coalesce(delivered_at, now()), updated_at = now()
      where id = p_order_id;
    insert into public.order_status_history (order_id, from_status, to_status, actor_id, actor_role, message)
    values (p_order_id, v_order.order_status, 'delivered', p_actor_id,
            case when p_confirmed_by = 'customer' then 'buyer' else p_confirmed_by end, p_message);
    return jsonb_build_object('complete', true, 'orderStatus', 'delivered', 'first', false);
  end if;

  perform 1 from public.order_items where order_id = p_order_id for update;
  -- Orders saved before lines carried their own progress; and a customer may say a job is done
  -- even when the artisan forgot to say it had started.
  if v_order.order_status = 'handed_to_rider' or (v_order.kind = 'service' and p_confirmed_by = 'customer') then
    v_ready := array['placed', 'packed', 'dispatched'];
  elsif p_confirmed_by = 'customer' and not exists (
    select 1 from public.order_items where order_id = p_order_id and fulfillment_status = 'dispatched'
  ) then
    v_ready := array['packed'];
  end if;
  update public.order_items set fulfillment_status = 'delivered'
    where order_id = p_order_id and fulfillment_status = any (v_ready);
  get diagnostics v_closed = row_count;
  if v_closed = 0 then raise exception 'NOT_ON_ITS_WAY'; end if;

  v_status := public.order_status_from_lines(p_order_id);
  if v_status = 'delivered' then
    update public.orders
      set order_status = 'delivered', delivered_at = now(),
          delivery_confirmed_by = p_confirmed_by, delivery_confirmed_at = now(),
          delivery_key_used_at = case when p_used_key then now() else delivery_key_used_at end,
          delivery_failure_reason = null,
          payment_status = case when coalesce(payment_method, 'cash') = 'cash' then 'paid' else payment_status end,
          updated_at = now()
      where id = p_order_id;
  else
    update public.orders set order_status = v_status, updated_at = now() where id = p_order_id;
  end if;
  insert into public.order_status_history (order_id, from_status, to_status, actor_id, actor_role, message)
  values (p_order_id, v_order.order_status, case when v_status = 'delivered' then 'delivered' else 'part_delivered' end,
          p_actor_id, case when p_confirmed_by = 'customer' then 'buyer' else p_confirmed_by end, p_message);

  return jsonb_build_object('complete', v_status = 'delivered', 'orderStatus', v_status, 'first', true);
end;
$$;

-- The buyer reports a problem. The money stays held until support decides.
create or replace function public.open_dispute(p_order_id text, p_buyer_id text, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_id uuid;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_order.buyer_id is distinct from p_buyer_id then raise exception 'NOT_THE_BUYER'; end if;
  if v_order.order_status = 'disputed'
     or exists (select 1 from public.disputes where order_id = p_order_id and status = 'open') then
    raise exception 'DISPUTE_OPEN';
  end if;
  if v_order.order_status in ('cancelled', 'refunded') then raise exception 'ALREADY_CANCELLED'; end if;
  if coalesce(v_order.payment_method, 'cash') <> 'cash'
     and coalesce(v_order.payment_status, '') not in ('paid', 'authorized', 'completed') then
    raise exception 'NOT_PAID';
  end if;
  if v_order.order_status = 'placed' and not exists (
    select 1 from public.order_items
    where order_id = p_order_id and fulfillment_status in ('packed', 'dispatched', 'delivered')
  ) then
    -- Nobody has started on it: cancelling gives everything back without waiting for support.
    raise exception 'CANCEL_INSTEAD';
  end if;
  if v_order.order_status = 'completed' and exists (select 1 from public.disputes where order_id = p_order_id) then
    raise exception 'ALREADY_DECIDED';
  end if;
  if v_order.order_status in ('delivered', 'completed')
     and coalesce(v_order.delivered_at, v_order.updated_at) < now() - interval '14 days' then
    raise exception 'TOO_LATE';
  end if;

  insert into public.disputes (order_id, opened_by, opened_by_role, reason, opened_from)
  values (p_order_id, p_buyer_id, 'buyer', p_reason, v_order.order_status)
  returning id into v_id;
  update public.orders set order_status = 'disputed', updated_at = now() where id = p_order_id;
  insert into public.order_status_history (order_id, from_status, to_status, actor_id, actor_role, message)
  values (p_order_id, v_order.order_status, 'disputed', p_buyer_id, 'buyer', 'The buyer reported a problem');
  if v_order.escrow_hold_id is not null then
    insert into public.escrow_audit_log (event_type, order_id, hold_id, actor_id, actor_role, metadata)
    values ('dispute', p_order_id, v_order.escrow_hold_id, p_buyer_id, 'buyer', jsonb_build_object('reason', p_reason));
  end if;
  return v_id;
end;
$$;

-- Closing a dispute: as before, and a fully refunded order also closes the lines that never
-- arrived (they used to stay "on the way" on the seller's screen for ever) and shows as refunded.
create or replace function public.close_dispute(
  p_dispute_id uuid,
  p_dispute_status text,
  p_order_status text,
  p_escrow_status text,
  p_resolution text,
  p_actor_id text,
  p_actor_role text,
  p_escrow_event text,
  p_hold_id text,
  p_notification_title text,
  p_notification_body text,
  p_refund_amount numeric
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dispute public.disputes;
  v_order public.orders;
begin
  if p_dispute_status not in ('resolved', 'dismissed') then
    raise exception 'INVALID_DISPUTE_STATUS';
  end if;

  select * into v_dispute from public.disputes where id = p_dispute_id for update;
  if not found then
    raise exception 'DISPUTE_NOT_FOUND';
  end if;
  if v_dispute.status <> 'open' then
    raise exception 'DISPUTE_ALREADY_CLOSED';
  end if;

  select * into v_order from public.orders where id = v_dispute.order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  update public.disputes
    set status = p_dispute_status,
        resolution = nullif(p_resolution, ''),
        resolved_by = p_actor_id,
        resolved_at = now()
    where id = p_dispute_id;

  if p_order_status in ('refunded', 'delivered', 'completed') then
    update public.order_items
      set fulfillment_status = case when p_order_status = 'refunded' then 'cancelled' else 'delivered' end
      where order_id = v_order.id and fulfillment_status in ('placed', 'packed', 'dispatched');
  end if;

  update public.orders
    set order_status = p_order_status,
        escrow_status = coalesce(p_escrow_status, escrow_status),
        payment_status = case when p_escrow_status = 'refunded' then 'refunded' else payment_status end,
        refunded_amount = coalesce(p_refund_amount, refunded_amount),
        delivered_at = case when p_order_status in ('delivered', 'completed') then coalesce(delivered_at, now()) else delivered_at end,
        updated_at = now()
    where id = v_order.id;

  insert into public.order_status_history (order_id, from_status, to_status, actor_id, actor_role)
  values (v_order.id, v_order.order_status, p_order_status, p_actor_id, p_actor_role);

  if p_escrow_event is not null and p_hold_id is not null then
    insert into public.escrow_audit_log (event_type, order_id, hold_id, actor_id, actor_role, metadata)
    values (
      p_escrow_event,
      v_order.id,
      p_hold_id,
      p_actor_id,
      p_actor_role,
      jsonb_build_object(
        'disputeId', p_dispute_id,
        'resolution', p_resolution,
        'refundAmount', p_refund_amount
      )
    );
  end if;

  if v_order.buyer_id is not null and p_notification_title is not null then
    insert into public.notifications (user_id, type, title, body, link, entity_type, entity_id)
    values (
      v_order.buyer_id,
      case when v_order.kind = 'service' then 'booking_disputed' else 'order_disputed' end,
      p_notification_title,
      coalesce(p_notification_body, ''),
      '/order/' || v_order.id,
      'order',
      v_order.id
    );
  end if;
end;
$$;

-- Credits every seller on a DealGuard order, once, when its money is released: their own lines,
-- less what support gave back to the buyer (shared in proportion when there are several sellers).
-- A line its seller declined earns nothing, and its refund does not reduce anyone else's credit.
create or replace function public.credit_seller_wallets(p_order_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_goods numeric;
  v_back numeric;
  v_share numeric := 1;
begin
  select coalesce(refunded_amount, 0) - coalesce(declined_amount, 0) into v_back
    from public.orders where id = p_order_id;
  if not found then return; end if;
  select sum(quantity * unit_price_sle) into v_goods
    from public.order_items where order_id = p_order_id and fulfillment_status <> 'cancelled';
  -- Support gives money back for something wrong with the goods, so it comes off what they earned.
  if v_goods > 0 and v_back > 0 then
    v_share := greatest(0, 1 - v_back / v_goods);
  end if;

  insert into public.seller_wallet_credits (seller_id, order_id, amount_sle)
  select item.store_id, p_order_id, round(sum(item.quantity * item.unit_price_sle) * v_share, 2)
  from public.order_items item
  where item.order_id = p_order_id and item.store_id is not null and item.fulfillment_status <> 'cancelled'
  group by item.store_id
  on conflict (order_id, seller_id) do nothing;
end;
$$;

-- Orders the old code left half finished. A handover confirmed with the delivery key never closed
-- its lines, a delivery marked by the seller never recorded when it happened (so DealGuard could
-- not count the buyer's three days; where money is still held they start now), and cash taken at
-- the door was never written down.
update public.orders
  set delivered_at = case when escrow_status = 'held' then now() else coalesce(delivery_confirmed_at, updated_at) end
  where order_status in ('delivered', 'completed') and delivered_at is null;
update public.order_items item
  set fulfillment_status = 'delivered'
  from public.orders o
  where o.id = item.order_id and o.order_status in ('delivered', 'completed')
    and item.fulfillment_status in ('placed', 'packed', 'dispatched');
update public.orders
  set payment_status = 'paid'
  where order_status in ('delivered', 'completed') and payment_method = 'cash'
    and payment_status = 'pending_delivery_inspection';

-- Only the server (secret key) may run these.
revoke all on function public.order_status_from_lines(text) from public, anon, authenticated;
revoke all on function public.take_order_stock(text) from public, anon, authenticated;
revoke all on function public.return_order_stock(text, text[]) from public, anon, authenticated;
revoke all on function public.place_order(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.cancel_order(text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.decline_order_lines(text, text[], text, text, text, boolean) from public, anon, authenticated;
revoke all on function public.advance_order_lines(text, text[], text, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.confirm_delivery(text, text, text, boolean, text) from public, anon, authenticated;
revoke all on function public.open_dispute(text, text, text) from public, anon, authenticated;
revoke all on function public.credit_seller_wallets(text) from public, anon, authenticated;
grant execute on function public.order_status_from_lines(text) to service_role;
grant execute on function public.take_order_stock(text) to service_role;
grant execute on function public.return_order_stock(text, text[]) to service_role;
grant execute on function public.place_order(jsonb, jsonb) to service_role;
grant execute on function public.cancel_order(text, text, text, text, text) to service_role;
grant execute on function public.decline_order_lines(text, text[], text, text, text, boolean) to service_role;
grant execute on function public.advance_order_lines(text, text[], text, text, text, text, text, text, text) to service_role;
grant execute on function public.confirm_delivery(text, text, text, boolean, text) to service_role;
grant execute on function public.open_dispute(text, text, text) to service_role;
grant execute on function public.credit_seller_wallets(text) to service_role;

notify pgrst, 'reload schema';
