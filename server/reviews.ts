import { sellerIdsForOwner } from './sellers.js';
import { isSupabaseConfigured, supabaseAdmin } from './supabase.js';

/**
 * Buyer ratings.
 *
 * A rating belongs to a delivered order, and is written once for every store that sold
 * something in it and once for every product in it. That is what storefronts and product
 * pages average, so a score is always built from buyers who actually received the goods
 * rather than from a seeded number.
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
  productIds: string[];
  rating: number;
}

/** True when Supabase says the table is not there yet (its migration has not been run). */
function missingTable(error: { code?: string; message?: string }): boolean {
  return error.code === '42P01' || error.code === 'PGRST205' || /does not exist|schema cache/i.test(error.message || '');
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
  // `completed` is a delivered order whose report ABU support has closed.
  if (order.order_status !== 'delivered' && order.order_status !== 'completed') {
    throw new Error('You can rate an order once it has been delivered');
  }

  const [{ data: lines, error: linesError }, own] = await Promise.all([
    supabaseAdmin.from('order_items').select('store_id, product_id, fulfillment_status').eq('order_id', input.orderId),
    sellerIdsForOwner(input.buyerId),
  ]);
  if (linesError) throw new Error(`Could not load the order items: ${linesError.message}`);

  // Only what the buyer received, and never a seller praising their own shop.
  const received = (
    (lines || []) as Array<{ store_id: string | null; product_id: string | null; fulfillment_status?: string }>
  ).filter((line) => line.fulfillment_status !== 'cancelled');
  const rows = received.filter((line) => !line.store_id || !own.includes(line.store_id));
  if (received.length > 0 && rows.length === 0) throw new Error('You cannot review what you sell yourself');
  const storeIds = [...new Set(rows.map((line) => line.store_id).filter((id): id is string => Boolean(id)))];
  const products = new Map<string, string | null>();
  for (const line of rows) if (line.product_id && !products.has(line.product_id)) products.set(line.product_id, line.store_id);
  const productIds = [...products.keys()];
  const comment = String(input.comment ?? '').trim().slice(0, 500) || null;
  const createdAt = new Date().toISOString();

  if (productIds.length > 0) {
    const { error: productError } = await supabaseAdmin.from('product_reviews').upsert(
      productIds.map((productId) => ({
        order_id: input.orderId,
        product_id: productId,
        store_id: products.get(productId) ?? null,
        buyer_id: input.buyerId,
        rating,
        comment,
        created_at: createdAt,
      })),
      { onConflict: 'order_id,product_id' },
    );
    if (productError) {
      // Until the product_reviews migration runs, the store rating still saves.
      if (!missingTable(productError)) throw new Error(`Could not save your rating: ${productError.message}`);
      console.error('[reviews] product_reviews table is missing; run its migration:', productError.message);
    } else {
      productCache = null;
    }
  }
  if (storeIds.length === 0) return { orderId: input.orderId, storeIds, productIds, rating };

  const { error: writeError } = await supabaseAdmin.from('order_reviews').upsert(
    storeIds.map((storeId) => ({
      order_id: input.orderId,
      store_id: storeId,
      buyer_id: input.buyerId,
      rating,
      comment,
      created_at: createdAt,
    })),
    { onConflict: 'order_id,store_id' },
  );
  if (writeError) throw new Error(`Could not save your rating: ${writeError.message}`);

  return { orderId: input.orderId, storeIds, productIds, rating };
}

/** Product averages, read at most once a minute: every catalog page needs them. */
let productCache: { at: number; map: Map<string, StoreRating> } | null = null;
const PRODUCT_CACHE_MS = 60_000;

/** Average rating and review count per product, for product cards and pages. */
export async function productRatings(): Promise<Map<string, StoreRating>> {
  if (!isSupabaseConfigured()) return new Map();
  if (productCache && Date.now() - productCache.at < PRODUCT_CACHE_MS) return productCache.map;

  const { data, error } = await supabaseAdmin.from('product_reviews').select('product_id, rating').limit(50_000);
  if (error) {
    // A product with no reachable ratings is shown as unrated, never with a made-up score.
    if (!missingTable(error)) console.error('[reviews] could not load product ratings:', error.message);
    return productCache?.map ?? new Map();
  }

  const totals = new Map<string, { sum: number; count: number }>();
  for (const row of (data || []) as Array<{ product_id: string; rating: number | string }>) {
    const value = Number(row.rating);
    if (!Number.isFinite(value) || value < 1) continue;
    const entry = totals.get(row.product_id) || { sum: 0, count: 0 };
    entry.sum += value;
    entry.count += 1;
    totals.set(row.product_id, entry);
  }
  const map = new Map<string, StoreRating>();
  for (const [productId, entry] of totals) map.set(productId, { rating: round(entry.sum / entry.count), count: entry.count });
  productCache = { at: Date.now(), map };
  return map;
}

/** The most recent buyer reviews of one product: stars, comment and date only. */
export async function productReviewFeed(productId: string, limit = 20): Promise<StoreReview[]> {
  if (!isSupabaseConfigured() || !productId) return [];
  const { data, error } = await supabaseAdmin
    .from('product_reviews')
    .select('rating, comment, created_at')
    .eq('product_id', productId)
    .order('created_at', { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 50));
  if (error) {
    if (missingTable(error)) return [];
    throw new Error(`Could not load product reviews: ${error.message}`);
  }
  return ((data || []) as Array<{ rating: number | string; comment: string | null; created_at: string }>)
    .map((row) => ({ rating: Number(row.rating) || 0, comment: (row.comment || '').trim(), createdAt: row.created_at }))
    .filter((review) => review.rating >= 1);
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
