import { isSupabaseConfigured, supabaseAdmin } from './supabase.js';

/**
 * Buyer ratings.
 *
 * A rating belongs to a delivered order, and is written once for every store that sold
 * something in it. That is what the storefront averages, so a store's score is always
 * built from buyers who actually received its goods rather than from a seeded number.
 */

export interface StoreRating {
  rating: number;
  count: number;
}

export interface OrderRatingInput {
  orderId: string;
  buyerId: string;
  rating: number;
  comment?: string;
}

export interface OrderRatingResult {
  orderId: string;
  storeIds: string[];
  rating: number;
}

/** Rounds to two decimals so a storefront never shows a repeating average. */
function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Records the buyer's rating for one delivered order.
 *
 * A repeat submission updates the same row instead of adding a second vote, so a shopper
 * who changes their mind (or reloads and rates again) cannot inflate a store's count.
 * Orders that only contain seeded catalog products, which belong to no store, are
 * accepted and simply produce no store review.
 */
export async function recordOrderRating(input: OrderRatingInput): Promise<OrderRatingResult> {
  if (!isSupabaseConfigured()) {
    throw new Error('The database is not configured, so ratings cannot be saved.');
  }

  const rating = Math.round(Number(input.rating));
  if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
    throw new Error('Choose a rating between 1 and 5 stars');
  }
  if (!input.orderId) throw new Error('That order does not exist');

  const { data: order, error } = await supabaseAdmin
    .from('orders')
    .select('id, buyer_id, order_status')
    .eq('id', input.orderId)
    .maybeSingle();
  if (error) throw new Error(`Could not load the order: ${error.message}`);
  if (!order) throw new Error('That order does not exist');
  if (order.buyer_id !== input.buyerId) throw new Error('That order belongs to a different account');
  if (order.order_status !== 'delivered') {
    throw new Error('You can rate an order once it has been delivered');
  }

  const { data: lines, error: linesError } = await supabaseAdmin
    .from('order_items')
    .select('store_id')
    .eq('order_id', input.orderId);
  if (linesError) throw new Error(`Could not load the order items: ${linesError.message}`);

  const storeIds = [
    ...new Set(
      ((lines || []) as Array<{ store_id: string | null }>)
        .map((line) => line.store_id)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  if (storeIds.length === 0) return { orderId: input.orderId, storeIds, rating };

  const comment = String(input.comment ?? '').trim().slice(0, 500) || null;
  const { error: writeError } = await supabaseAdmin.from('order_reviews').upsert(
    storeIds.map((storeId) => ({
      order_id: input.orderId,
      store_id: storeId,
      buyer_id: input.buyerId,
      rating,
      comment,
      created_at: new Date().toISOString(),
    })),
    { onConflict: 'order_id,store_id' },
  );
  if (writeError) throw new Error(`Could not save your rating: ${writeError.message}`);

  return { orderId: input.orderId, storeIds, rating };
}

/** Average rating and review count per store, for the directory and the storefront. */
export async function storeRatings(storeIds: string[]): Promise<Map<string, StoreRating>> {
  const map = new Map<string, StoreRating>();
  if (!isSupabaseConfigured() || storeIds.length === 0) return map;

  const { data, error } = await supabaseAdmin
    .from('order_reviews')
    .select('store_id, rating')
    .in('store_id', storeIds);
  if (error) {
    // A store with no reachable ratings is shown as unrated, never with a made-up score.
    console.error('[reviews] could not load store ratings:', error.message);
    return map;
  }

  const totals = new Map<string, { sum: number; count: number }>();
  for (const row of (data || []) as Array<{ store_id: string; rating: number | string }>) {
    const value = Number(row.rating);
    if (!Number.isFinite(value)) continue;
    const entry = totals.get(row.store_id) || { sum: 0, count: 0 };
    entry.sum += value;
    entry.count += 1;
    totals.set(row.store_id, entry);
  }

  for (const [storeId, entry] of totals) {
    if (entry.count === 0) continue;
    map.set(storeId, { rating: round(entry.sum / entry.count), count: entry.count });
  }
  return map;
}

export interface StoreReview {
  rating: number;
  comment: string;
  createdAt: string;
}

/**
 * The most recent buyer reviews for a store.
 *
 * Only the stars, the comment and the date are published: a review feed is public, so it
 * never carries the buyer's name, order id or anything else that identifies them.
 */
export async function storeReviewFeed(storeId: string, limit = 20): Promise<StoreReview[]> {
  if (!isSupabaseConfigured() || !storeId) return [];
  const { data, error } = await supabaseAdmin
    .from('order_reviews')
    .select('rating, comment, created_at')
    .eq('store_id', storeId)
    .order('created_at', { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 50));
  if (error) throw new Error(`Could not load store reviews: ${error.message}`);
  return ((data || []) as Array<{ rating: number | string; comment: string | null; created_at: string }>)
    .map((row) => ({
      rating: Number(row.rating) || 0,
      comment: (row.comment || '').trim(),
      createdAt: row.created_at,
    }))
    .filter((review) => review.rating >= 1);
}
