# Order lifecycle: from checkout to confirmed delivery

This is the post-checkout runbook: what happens after a shopper presses **Place order**,
who may change what, and which parts still need work.

## Stages

| Stage | Stored as | Written by | What the buyer sees |
| --- | --- | --- | --- |
| Order placed | `orders.order_status = 'placed'`, lines `fulfillment_status = 'placed'` | `POST /api/orders` | Receipt + tracking number `ABU-SL-xxxxx` |
| Packed | line `placed` → `packed` | merchant dashboard | "Packed by Merchant" |
| Dispatched | line `packed` → `dispatched` with courier name/phone, order rolls up to `in_transit` | merchant dashboard | "In Transit", rider name/phone |
| Delivered | order `order_status = 'delivered'`, every line `delivered` | merchant, rider or customer | "Delivered" + confirmation source |
| Cancelled | line `fulfillment_status = 'cancelled'` | merchant | cancelled line, order never reopens |

An order can contain items from several stores, so fulfilment is tracked **per line**
(`order_items.fulfillment_status`) and the order's status is a roll-up: `packed` once every
active line is packed, `in_transit` as soon as any store dispatches, and `delivered` only
once every line is delivered.

## Who does what

**Buyer** — signs in (required since checkout), sees the order and its live status in the
tracker, and can confirm receipt once the parcel is on its way. Confirmation is the buyer's
claim that the handover happened; it closes the order and is recorded with who confirmed.
The buyer is emailed a receipt at checkout, again when the merchant dispatches, and again
when the parcel is confirmed delivered. Once the order is delivered the tracker also offers
a 1–5 star rating (with an optional comment), which becomes the selling store's average on
its storefront and directory card.
The comments themselves appear in the store page's **Buyer reviews** feed, attached to
"Verified buyer" rather than a name.

**Merchant** — sees the lines their store sold, marks them **packed** when the goods are
ready, then hands them to a courier by naming the rider and that rider's phone; the tracker
updates to **In Transit** with those details. The merchant can later mark the lines delivered
or let the rider/customer confirm. A merchant can never reopen a cancelled order. A newly
placed order emails the store's `owner_email` with only that store's lines and its own
total, and appears in the storefront's header **Inbox** so the owner can process it without
hunting through the dashboard. Dispatching or marking the order delivered emails the buyer.

**Dispatch rider** — opens the **Rider Dashboard** (footer, or from the tracker) and enters
the phone number the merchant or admin assigned to their deliveries. The dashboard lists
every active run with the buyer, address, items, cash to collect and summary counts. A rider
can mark a packed run **picked up**, which puts it in transit, then mark it **delivered**
(`delivery_confirmed_by = 'rider'`). Completed runs stay visible underneath. A rider is
identified by that phone number in this first version, so the number is the credential and
should be kept private.

**Admin / operations** — reads the order board (CMS → **Orders & Dispatch**), assigns or
replaces the rider on any order, and sees who confirmed every delivery. Admin access is
`ADMIN_EMAILS` or `profiles.role = 'admin'`.

## Data

`supabase/migrations/20261204000001_order_items.sql` holds per-store fulfilment, and
`supabase/migrations/20261204120000_order_packed_status.sql` allows the `packed` stage.
`supabase/migrations/20261204000006_order_delivery.sql` adds the delivery fields to
`orders`:

- `buyer_email` — the buyer's own mailbox for dispatch and delivery notices.
- `rider_name`, `rider_phone` — who is carrying the parcel.
- `dispatched_at` — when the merchant handed it over.
- `delivered_at` — when it was confirmed delivered.
- `delivery_confirmed_by` — `customer`, `rider` or `merchant`; `delivery_confirmed_at`.

`supabase/migrations/20261204000005_order_reviews.sql` holds buyer ratings: one row per
delivered order and store, with the primary key `(order_id, store_id)` so rating again
updates the row instead of adding a vote. The storefront's rating and review count are the average and count of these
rows; a store nobody has rated shows "no ratings yet" rather than a placeholder score.

`orders.payment_status` is separate from delivery: a cash order is delivered before it is
paid, and a mobile-money order is paid before it is dispatched. They must not be conflated
in reporting.

## Endpoints

| Method | Path | Who | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/orders` | signed-in buyer | Price, persist and return a new order |
| `GET` | `/api/orders` | signed-in buyer | The caller's orders |
| `GET` | `/api/orders/:trackingNumber` | anyone with the code | Track an order |
| `PATCH` | `/api/merchant/orders/:orderId/status` | merchant | Pack, hand over (with rider) or deliver their lines |
| `GET` | `/api/merchant/order-inbox` | merchant | Recent orders for the storefront inbox |
| `POST` | `/api/orders/:orderId/confirm-delivery` | buyer who owns it | Confirm receipt |
| `POST` | `/api/orders/:orderId/review` | buyer who owns it | Rate a delivered order (1–5, optional comment) |
| `GET` | `/api/stores/:idOrSlug/reviews` | anyone | The store's published review feed |
| `GET` | `/api/rider/orders?phone=…` | rider (assigned phone) | The rider's assigned runs |
| `POST` | `/api/rider/orders/:orderId/pickup` | rider (assigned phone) | Mark a packed run picked up (in transit) |
| `POST` | `/api/rider/orders/:orderId/confirm` | rider (assigned phone) | Confirm handover |
| `POST` | `/api/admin/orders/:orderId/rider` | admin | Assign or replace a rider |
| `GET` | `/api/admin/orders` | admin | Order board, filtered by status |

## Known gaps (next)

1. **Rider identity is a phone number.** Anyone who learns the assigned number and the
   order id can confirm delivery. Phase 2 should give riders Clerk accounts with a `rider`
   role, so confirmation is tied to an authenticated session and an assignment record.
2. **Rider accounts.** The run queue is keyed by the assigned phone number rather than a
   signed-in rider, so the queue and the confirmation share the same weak credential. Clerk
   accounts with a `rider` role and an assignment record would close both.
3. **Email only, and only on certain steps.** Buyers get a receipt, a dispatch notice and a
   delivery notice, and merchants get a new-order email. Nothing sends SMS, and the merchant
   is not emailed when a rider closes a delivery.
4. **Reviews have no store reply or moderation.** The store page now lists the stars and
   comments buyers leave, but a merchant cannot answer a review and an abusive comment has
   to be removed in the database.
5. **Delivery evidence on cash orders.** Paid (DealGuard) orders can only be closed by a
   rider with the buyer's 5-character key. Pay on Delivery orders can still be closed by
   the assigned rider's phone alone; a handover photo would make those harder to dispute.
6. **Tracking lookup is unauthenticated.** The tracking number is still the only secret,
   but new codes are 8 characters from a 31-symbol alphabet drawn with `crypto.randomInt`
   (`ABU-SL-XXXX-XXXX`, about 850 billion codes), and lookups are capped at 60 per client
   per 10 minutes across all codes. Codes issued before this change are the old 5-digit
   `ABU-SL-#####` form and remain enumerable in principle until those orders close.
