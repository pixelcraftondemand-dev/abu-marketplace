import { isSupabaseConfigured, supabaseAdmin } from './supabase.js';
import type { DeletionBlocker } from '../src/lib/accountDeletion.js';

export type { DeletionBlocker };

/**
 * Deleting an ABU account, which Google Play and the App Store require apps with sign-in to offer.
 *
 * What goes: the profile, notifications, reviews, store applications and single listings, and the
 * sign-in itself. Past orders stay, because the stores that sold them keep their sales records, but
 * the buyer's name, email, phone and address are removed from them at once, so nothing personal is
 * kept and no keeping period is needed. Some things must be finished first: see the blockers,
 * which src/lib/accountDeletion.ts words for the shopper.
 */

export interface AccountToDelete {
  id: string;
  /** Admins, riders and other staff: their accounts are closed by ABU, not from the shop. */
  isStaff: boolean;
}

export interface DeletionSummary {
  ordersCleared: number;
  reviewsRemoved: number;
  notificationsRemoved: number;
  bookingsRemoved: number;
  listingsRemoved: number;
  applicationsRemoved: number;
}

/** Orders in these states are over; any other state is still on its way or being settled. */
export const CLOSED_ORDER_STATUSES = ['completed', 'cancelled', 'refunded'] as const;
/** Order lines a seller still has to hand over. */
const OPEN_LINE_STATUSES = ['placed', 'packed', 'dispatched'];

class DeletionError extends Error {
  constructor(step: string, message: string) {
    super(`Could not ${step}: ${message}`);
    this.name = 'DeletionError';
  }
}

function check<T>(step: string, result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new DeletionError(step, result.error.message);
  return (result.data ?? []) as T;
}

type SubmissionRow = { id: string; kind: string; status: string; created_store_id: string | null };

async function ownSubmissions(userId: string): Promise<SubmissionRow[]> {
  return check(
    'read your store applications',
    await supabaseAdmin.from('store_submissions').select('id, kind, status, created_store_id').eq('owner_id', userId),
  ) as SubmissionRow[];
}

/** The seller ids that the account's approved single listings sell under. */
function listingSellerIds(rows: SubmissionRow[]): string[] {
  return rows
    .filter((row) => row.kind !== 'store' && row.status === 'approved' && row.created_store_id)
    .map((row) => row.created_store_id as string);
}

/** Everything that has to be finished before this account can be deleted. Empty means go ahead. */
export async function findDeletionBlockers(account: AccountToDelete): Promise<DeletionBlocker[]> {
  if (!isSupabaseConfigured()) throw new DeletionError('check your account', 'the shop database is not set up');
  const blockers: DeletionBlocker[] = [];
  if (account.isStaff) blockers.push({ code: 'STAFF_ACCOUNT', count: 1 });

  const orders = check(
    'check your orders',
    await supabaseAdmin.from('orders').select('id, order_status').eq('buyer_id', account.id),
  ) as Array<{ id: string; order_status: string | null }>;
  const open = orders.filter((o) => !(CLOSED_ORDER_STATUSES as readonly string[]).includes(o.order_status || ''));
  if (open.length > 0) blockers.push({ code: 'ORDER_IN_PROGRESS', count: open.length });

  const submissions = await ownSubmissions(account.id);
  const stores = submissions.filter((row) => row.kind === 'store' && row.status === 'approved');
  if (stores.length > 0) blockers.push({ code: 'LIVE_STORE', count: stores.length });

  const sellerIds = listingSellerIds(submissions);
  if (sellerIds.length > 0) {
    const lines = check(
      'check sales of your listings',
      await supabaseAdmin
        .from('order_items')
        .select('order_id, store_id, fulfillment_status')
        .in('store_id', sellerIds)
        .in('fulfillment_status', OPEN_LINE_STATUSES),
    ) as Array<{ order_id: string }>;
    const sales = new Set(lines.map((line) => line.order_id)).size;
    if (sales > 0) blockers.push({ code: 'LISTING_SALE_IN_PROGRESS', count: sales });
  }
  return blockers;
}

/**
 * Deletes the account, or returns what has to be finished first. Every step can run again, so if
 * one fails part-way the shopper can simply try again. The sign-in goes last: while it exists the
 * shopper can still come back and finish.
 */
export async function deleteAccount(
  account: AccountToDelete,
  deleteSignIn: (userId: string) => Promise<unknown>,
): Promise<{ ok: true; summary: DeletionSummary } | { ok: false; blockers: DeletionBlocker[] }> {
  const blockers = await findDeletionBlockers(account);
  if (blockers.length > 0) return { ok: false, blockers };
  const id = account.id;

  // Past orders: the store keeps what was sold and for how much, never who bought it. Only
  // finished orders: one placed in the last moment still needs its address to be delivered.
  const orders = check(
    'read your orders',
    await supabaseAdmin.from('orders').select('id').eq('buyer_id', id).in('order_status', [...CLOSED_ORDER_STATUSES]),
  ) as Array<{ id: string }>;
  const orderIds = orders.map((o) => o.id);
  if (orderIds.length > 0) {
    check(
      'remove your payment phone number from past orders',
      // The column cannot be null; an empty phone is how a payment without one is stored.
      await supabaseAdmin.from('order_payments').update({ phone: '' }).in('order_id', orderIds),
    );
    check(
      'remove your details from past orders',
      await supabaseAdmin
        .from('orders')
        .update({ buyer_id: null, buyer_email: null, recipient_name: null, phone: null, street_address: null, landmark: null })
        .in('id', orderIds),
    );
  }

  const removed = async (table: string, column: string, step: string) =>
    (check(step, await supabaseAdmin.from(table).delete().eq(column, id).select(column)) as unknown[]).length;

  const reviewsRemoved =
    (await removed('product_reviews', 'buyer_id', 'remove your product reviews')) +
    (await removed('order_reviews', 'buyer_id', 'remove your store reviews'));
  const notificationsRemoved = await removed('notifications', 'user_id', 'remove your notifications');
  // Artisan bookings hold a name, a number and an address: the ones this person sent, and as an
  // artisan, the ones sent to them.
  const bookingsRemoved =
    (await removed('service_bookings', 'customer_id', 'remove the bookings you sent')) +
    (await removed('service_bookings', 'artisan_id', 'remove the booking requests sent to you'));

  // Single listings and store applications. A live store has already been deleted by its owner
  // (it is a blocker), so what is left here is theirs alone.
  const submissions = await ownSubmissions(id);
  const listingsRemoved = submissions.filter((row) => row.kind !== 'store' && row.status === 'approved').length;
  const applicationsRemoved = submissions.length - listingsRemoved;
  await removed('store_submissions', 'owner_id', 'remove your listings and store applications');
  await removed('products', 'seller_id', 'remove your products');
  await removed('vendor_stores', 'owner_id', 'remove your store details');
  await removed('merchant_entitlements', 'owner_id', 'remove your seller plan');
  await removed('clerk_profiles', 'clerk_id', 'remove your profile');

  try {
    await deleteSignIn(id);
  } catch (error) {
    throw new DeletionError('delete your sign-in', error instanceof Error ? error.message : String(error));
  }

  return {
    ok: true,
    summary: { ordersCleared: orderIds.length, reviewsRemoved, notificationsRemoved, bookingsRemoved, listingsRemoved, applicationsRemoved },
  };
}
