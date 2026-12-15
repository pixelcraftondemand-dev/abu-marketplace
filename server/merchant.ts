import { isSupabaseConfigured, supabaseAdmin } from './supabase.js';
import {
  MERCHANT_ACTIONS,
  buildTrackingTimeline,
  checkMerchantAdvance,
  checkStoreDeletion,
  normalizeStatus,
  type FulfillmentStatus,
  type TrackingTimeline,
} from './fulfillment.js';
import { storeCountry, type SubmissionRow } from './storeSubmissions.js';
import type { CountryCode } from '../src/lib/westAfrica.js';
import { categorizeProduct } from '../src/lib/autoCategory.js';
import type { Product } from '../src/types.js';

import type { StoredOrderItemRow, StoredOrderRow } from './orders.js';

/**
 * Merchant self-service data.
 *
 * A store's public profile is the admin-approved `store_submissions` row, so editing the
 * profile there keeps the storefront, the directory and the merchant dashboard in one
 * place. Products live in the `products` table, which is the merchant's own live catalog:
 * an approved merchant adds and edits stock without a second review round.
 */

export type MerchantStoreRow = Pick<
  SubmissionRow,
  | 'id'
  | 'owner_id'
  | 'owner_email'
  | 'owner_name'
  | 'name'
  | 'slug'
  | 'tagline'
  | 'description'
  | 'location_hub'
  | 'province'
  | 'street_address'
  | 'phone'
  | 'payout_provider'
  | 'payout_phone'
  | 'logo'
  | 'status'
  | 'review_note'
  | 'reviewed_at'
  | 'created_store_id'
  | 'created_at'
  | 'updated_at'
  | 'payload'
>;

export interface MerchantProductRow {
  id: string;
  store_id: string;
  seller_id: string;
  title: string;
  category: string;
  price_sle: number | string;
  original_price_sle: number | string | null;
  stock_count: number;
  is_active: boolean;
  image_url: string | null;
  description: string | null;
  created_at: string | null;
  updated_at: string | null;
}

/** What the dashboard renders for one catalog item. */
export interface MerchantProduct {
  id: string;
  title: string;
  category: string;
  priceSLE: number;
  stockCount: number;
  isActive: boolean;
  image: string;
  description: string;
  createdAt: string | null;
}

export type { FulfillmentStatus };

/** A merchant may move their own lines forward, never backwards or to cancelled. */
export const MERCHANT_FULFILLMENT_ACTIONS: FulfillmentStatus[] = [...MERCHANT_ACTIONS];

export interface MerchantOrderSummary {
  orderId: string;
  trackingNumber: string;
  /** This store's own progress on the order; other stores in it may differ. */
  status: FulfillmentStatus;
  recipientName: string;
  itemsSummary: string;
  quantity: number;
  totalSLE: number;
  createdAt: string;
  /** Where the parcel goes and how it is paid for; the seller needs both to send it. */
  phone: string;
  streetAddress: string;
  destinationId: string;
  paymentMethod: string;
  awaitingPayment: boolean;
  riderName: string;
  riderPhone: string;
  /** The parcel's timestamped journey, as the buyer's tracker shows it. */
  timeline: TrackingTimeline;
}

/**
 * The order-level status follows the stores inside it: everything delivered closes the
 * order, one dispatched parcel puts it in transit, and a cancelled line never reopens.
 */
export type OrderStatus = 'placed' | 'packed' | 'in_transit' | 'delivered';

export function overallOrderStatus(statuses: string[]): OrderStatus {
  // A cancelled line no longer holds the parcel, so it never keeps the order behind.
  const active = statuses.filter((status) => status !== 'cancelled');
  if (active.length === 0) return 'placed';
  if (active.every((status) => status === 'delivered')) return 'delivered';
  if (active.some((status) => status === 'dispatched' || status === 'delivered')) {
    return 'in_transit';
  }
  if (active.every((status) => status === 'packed' || status === 'dispatched' || status === 'delivered')) {
    return 'packed';
  }
  return 'placed';
}

export interface MerchantSalesSummary {
  revenueSLE: number;
  unitsSold: number;
  orderCount: number;
  revenueLast30SLE: number;
  unitsLast30: number;
  ordersLast30: number;
  recentOrders: MerchantOrderSummary[];
  /** Every paid order this store has not handed to a carrier yet. */
  awaitingDispatch: MerchantOrderSummary[];
  /** May be larger than `awaitingDispatch`, which is capped for the dashboard. */
  awaitingDispatchCount: number;
}

export interface MerchantStoreView {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  description: string;
  locationHub: string;
  province: string;
  streetAddress: string;
  phone: string;
  payoutProvider: string;
  payoutPhone: string;
  logo: string;
  status: string;
  reviewNote: string | null;
  reviewedAt: string | null;
  /** Where the store trades; its prices are in this country's currency. */
  country: CountryCode;
}

export interface MerchantOverview {
  store: MerchantStoreView | null;
  products: MerchantProduct[];
  sales: MerchantSalesSummary;
}

export const EMPTY_SALES: MerchantSalesSummary = {
  revenueSLE: 0,
  unitsSold: 0,
  orderCount: 0,
  revenueLast30SLE: 0,
  unitsLast30: 0,
  ordersLast30: 0,
  recentOrders: [],
  awaitingDispatch: [],
  awaitingDispatchCount: 0,
};

// A product without a photo gets an empty string, never a stock photo of a different
// item: the storefront renders a branded category placeholder instead, so what the
// shopper sees can never contradict the title.

function numberOr(value: unknown, fallback = 0): number {
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
  return Number.isFinite(parsed) ? parsed : fallback;
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

export function toMerchantStoreView(row: MerchantStoreRow): MerchantStoreView {
  return {
    id: row.created_store_id || `store-${row.id.slice(0, 8)}`,
    slug: row.slug,
    name: row.name,
    tagline: row.tagline || '',
    description: row.description || '',
    locationHub: row.location_hub || '',
    province: row.province || '',
    streetAddress: row.street_address || '',
    phone: row.phone,
    payoutProvider: row.payout_provider || '',
    payoutPhone: row.payout_phone || '',
    logo: row.logo || '',
    status: row.status,
    reviewNote: row.review_note ?? null,
    reviewedAt: row.reviewed_at ?? null,
    country: storeCountry(row),
  };
}

export function toMerchantProduct(row: MerchantProductRow): MerchantProduct {
  return {
    id: row.id,
    title: row.title,
    // Rows saved before automatic categorisation, or under a label the storefront never
    // knew, are placed from their own wording instead of being shown as uncategorised.
    category: categorizeProduct({
      category: row.category,
      title: row.title,
      description: row.description,
    }),
    priceSLE: numberOr(row.price_sle),
    stockCount: numberOr(row.stock_count),
    isActive: row.is_active !== false,
    image: row.image_url || '',
    description: row.description || '',
    createdAt: row.created_at,
  };
}

/** Maps a merchant catalog row onto the public product shape the storefront renders. */
export function toPublicProduct(
  row: MerchantProductRow,
  storeName: string,
  storeLocation: string,
): Product {
  const price = numberOr(row.price_sle);
  return {
    id: row.id,
    title: row.title,
    category: categorizeProduct({
      category: row.category,
      title: row.title,
      description: row.description,
    }) as Product['category'],
    priceSLE: price,
    originalPriceSLE: numberOr(row.original_price_sle, price),
    rating: 0,
    reviewCount: 0,
    soldCount: 0,
    stockCount: numberOr(row.stock_count),
    image: row.image_url || '',
    sellerName: storeName,
    sellerLocation: storeLocation,
    isVerifiedSeller: true,
    sellerRating: 0,
    isFlashDeal: false,
    description: row.description || `${row.title}, sold by ${storeName} on ABU Marketplace.`,
    specifications: {},
    features: [],
    storeId: row.store_id,
    sellerType: 'store',
  };
}

export interface ProductInput {
  title: string;
  category: string;
  priceSLE: number;
  stockCount: number;
  image: string;
  description: string;
  isActive: boolean;
}

/**
 * Normalises and checks a product payload. Returns a message instead of a value, so the
 * route can answer 400 with wording the merchant can act on.
 */
export function readProductInput(
  body: Record<string, unknown>,
  existing?: { image?: string; description?: string; isActive?: boolean; category?: string },
): { ok: true; value: ProductInput } | { ok: false; error: string } {
  const title = text(body.title, 200);
  if (!title) return { ok: false, error: 'A product title is required' };

  const description = text(body.description, 2000) || existing?.description || '';
  // A seller's real choice wins; blank, "Others" or an unknown label is filed from the
  // title and description, so no product goes live outside a storefront section.
  const category = categorizeProduct({
    category: text(body.category, 80) || existing?.category || '',
    title,
    description,
  });

  const priceSLE = Math.round(numberOr(body.priceSLE, 0) * 100) / 100;
  if (!Number.isFinite(priceSLE) || priceSLE <= 0) {
    return { ok: false, error: 'Enter a price greater than zero' };
  }

  const stockCount = Math.floor(numberOr(body.stockCount, 0));
  if (stockCount < 0 || stockCount > 1_000_000) {
    return { ok: false, error: 'Enter a stock count between 0 and 1,000,000' };
  }

  return {
    ok: true,
    value: {
      title,
      category,
      priceSLE,
      stockCount,
      image: text(body.image, 500) || existing?.image || '',
      description,
      isActive: typeof body.isActive === 'boolean' ? body.isActive : existing?.isActive !== false,
    },
  };
}

export interface StoreProfileInput {
  tagline: string;
  description: string;
  locationHub: string;
  province: string;
  streetAddress: string;
  phone: string;
  payoutProvider: string;
  payoutPhone: string;
  logo: string;
}

/** The profile fields a merchant may change themselves; the name and slug stay fixed. */
export function readStoreProfileInput(body: Record<string, unknown>): StoreProfileInput {
  return {
    tagline: text(body.tagline, 160),
    description: text(body.description, 2000),
    locationHub: text(body.locationHub, 120),
    province: text(body.province, 80),
    streetAddress: text(body.streetAddress, 240),
    phone: text(body.phone, 40),
    payoutProvider: text(body.payoutProvider, 40),
    payoutPhone: text(body.payoutPhone, 40),
    logo: text(body.logo, 500),
  };
}

export interface OrderItemInput {
  orderId: string;
  productId: string;
  storeId: string | null;
  title: string;
  quantity: number;
  unitPriceSLE: number;
  createdAt?: string;
}

/** Revenue, units and order count for a store, plus the window the dashboard highlights. */
export function summarizeOrderItems(
  items: Array<{ quantity: number; unitPriceSLE: number; orderId: string; createdAt: string }>,
  now = Date.now(),
): Omit<MerchantSalesSummary, 'recentOrders' | 'awaitingDispatch' | 'awaitingDispatchCount'> {
  const windowStart = now - 30 * 24 * 60 * 60 * 1000;
  const orders = new Set<string>();
  const recentOrders = new Set<string>();
  let revenueSLE = 0;
  let unitsSold = 0;
  let revenueLast30SLE = 0;
  let unitsLast30 = 0;

  for (const item of items) {
    const line = item.quantity * item.unitPriceSLE;
    revenueSLE += line;
    unitsSold += item.quantity;
    orders.add(item.orderId);

    const at = Date.parse(item.createdAt);
    if (Number.isFinite(at) && at >= windowStart) {
      revenueLast30SLE += line;
      unitsLast30 += item.quantity;
      recentOrders.add(item.orderId);
    }
  }

  return {
    revenueSLE: Math.round(revenueSLE * 100) / 100,
    unitsSold,
    orderCount: orders.size,
    revenueLast30SLE: Math.round(revenueLast30SLE * 100) / 100,
    unitsLast30,
    ordersLast30: recentOrders.size,
  };
}

function unavailable(): never {
  throw new Error('The database is not configured, so merchant data cannot be loaded.');
}

/** The signed-in owner's live store: their newest approved store application. */
export async function approvedStoreForOwner(ownerId: string): Promise<MerchantStoreRow | null> {
  if (!isSupabaseConfigured()) return null;
  const { data, error } = await supabaseAdmin
    .from('store_submissions')
    .select('*')
    .eq('owner_id', ownerId)
    .eq('kind', 'store')
    .eq('status', 'approved')
    .order('reviewed_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`Could not load your store: ${error.message}`);
  return (data as MerchantStoreRow | null) ?? null;
}

/** Every live store, keyed by the store id their products carry. */
export async function approvedStoreMap(): Promise<Map<string, MerchantStoreRow>> {
  if (!isSupabaseConfigured()) return new Map();
  const { data, error } = await supabaseAdmin
    .from('store_submissions')
    .select('*')
    .eq('kind', 'store')
    .eq('status', 'approved');
  if (error) {
    console.error('[merchant] could not load approved stores for the catalog:', error.message);
    return new Map();
  }
  const map = new Map<string, MerchantStoreRow>();
  for (const row of (data || []) as MerchantStoreRow[]) {
    map.set(row.created_store_id || `store-${row.id.slice(0, 8)}`, row);
  }
  return map;
}

/**
 * Mirrors an approved store into `vendor_stores`, the table the catalog's foreign keys
 * reference. The approved application stays the storefront's source of truth, so this
 * row is kept in step whenever the merchant opens the dashboard or saves the profile.
 */
export async function ensureVendorStore(store: MerchantStoreRow): Promise<string> {
  if (!isSupabaseConfigured()) unavailable();
  const storeId = store.created_store_id || `store-${store.id.slice(0, 8)}`;
  const { error } = await supabaseAdmin.from('vendor_stores').upsert(
    {
      id: storeId,
      owner_id: store.owner_id || '',
      name: store.name,
      slug: store.slug,
      description: store.description || store.tagline || '',
      category: 'General',
      city: store.location_hub || 'Freetown',
      address: store.street_address || '',
      phone: store.phone,
      is_verified: true,
      status: 'approved',
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'id' },
  );
  if (error) throw new Error(`Could not prepare your store: ${error.message}`);
  return storeId;
}

export async function listMerchantProducts(storeId: string): Promise<MerchantProduct[]> {
  if (!isSupabaseConfigured()) return [];
  const { data, error } = await supabaseAdmin
    .from('products')
    .select('*')
    .eq('store_id', storeId)
    .order('created_at', { ascending: false });
  if (error) throw new Error(`Could not load your products: ${error.message}`);
  return ((data || []) as MerchantProductRow[]).map(toMerchantProduct);
}

/** Active products of every approved merchant, for the public catalog and checkout. */
export async function activeMerchantProducts(): Promise<MerchantProductRow[]> {
  if (!isSupabaseConfigured()) return [];
  const { data, error } = await supabaseAdmin
    .from('products')
    .select('*')
    .eq('is_active', true);
  if (error) {
    console.error('[merchant] could not load merchant products:', error.message);
    return [];
  }
  return (data || []) as MerchantProductRow[];
}

/**
 * How many products each store has on sale. Unlike the catalog read, a failure throws:
 * a reminder that a store is empty must never go out because a read failed.
 */
export async function liveProductCountsByStore(): Promise<Map<string, number>> {
  if (!isSupabaseConfigured()) throw new Error('The database is not configured');
  const { data, error } = await supabaseAdmin.from('products').select('store_id').eq('is_active', true);
  if (error) throw new Error(`Could not count store products: ${error.message}`);
  const counts = new Map<string, number>();
  for (const row of (data || []) as Array<{ store_id: string | null }>) {
    if (row.store_id) counts.set(row.store_id, (counts.get(row.store_id) || 0) + 1);
  }
  return counts;
}

export async function createMerchantProduct(
  store: MerchantStoreRow,
  ownerId: string,
  input: ProductInput,
): Promise<MerchantProduct> {
  if (!isSupabaseConfigured()) unavailable();
  // The catalog row needs its store to exist before the product can reference it.
  const storeId = await ensureVendorStore(store);
  const { data, error } = await supabaseAdmin
    .from('products')
    .insert({
      id: `mp-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      store_id: storeId,
      seller_id: ownerId,
      title: input.title,
      category: input.category,
      price_sle: input.priceSLE,
      original_price_sle: input.priceSLE,
      stock_count: input.stockCount,
      is_active: input.isActive,
      image_url: input.image,
      description: input.description,
    })
    .select('*')
    .single();
  if (error || !data) throw new Error(`Could not save the product: ${error?.message || 'unknown error'}`);
  return toMerchantProduct(data as MerchantProductRow);
}

export async function updateMerchantProduct(
  storeId: string,
  productId: string,
  input: ProductInput,
): Promise<MerchantProduct> {
  if (!isSupabaseConfigured()) unavailable();
  // Store id is part of the filter as well as the id, so one merchant can never edit
  // another store's catalog by guessing a product id.
  const { data, error } = await supabaseAdmin
    .from('products')
    .update({
      title: input.title,
      category: input.category,
      price_sle: input.priceSLE,
      stock_count: input.stockCount,
      is_active: input.isActive,
      image_url: input.image,
      description: input.description,
      updated_at: new Date().toISOString(),
    })
    .eq('id', productId)
    .eq('store_id', storeId)
    .select('*')
    .maybeSingle();
  if (error) throw new Error(`Could not save the product: ${error.message}`);
  if (!data) throw new Error('Product not found in your store');
  return toMerchantProduct(data as MerchantProductRow);
}

export async function deleteMerchantProduct(storeId: string, productId: string): Promise<void> {
  if (!isSupabaseConfigured()) unavailable();
  const { error } = await supabaseAdmin
    .from('products')
    .delete()
    .eq('id', productId)
    .eq('store_id', storeId);
  if (error) throw new Error(`Could not remove the product: ${error.message}`);
}

export async function updateMerchantStore(
  submissionId: string,
  input: StoreProfileInput,
): Promise<MerchantStoreRow> {
  if (!isSupabaseConfigured()) unavailable();
  const { data, error } = await supabaseAdmin
    .from('store_submissions')
    .update({
      tagline: input.tagline || null,
      description: input.description || null,
      location_hub: input.locationHub || null,
      province: input.province || null,
      street_address: input.streetAddress || null,
      ...(input.phone ? { phone: input.phone } : {}),
      payout_provider: input.payoutProvider || null,
      payout_phone: input.payoutPhone || null,
      logo: input.logo || null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', submissionId)
    // Status is part of the filter so a pending application cannot be edited into a store.
    .eq('status', 'approved')
    .select('*')
    .maybeSingle();
  if (error) throw new Error(`Could not save your store: ${error.message}`);
  if (!data) throw new Error('Your store is not live, so it cannot be edited yet');
  const saved = data as MerchantStoreRow;
  // Keep the mirror the catalog references in step with the storefront's own row.
  await ensureVendorStore(saved).catch((mirrorError) => {
    console.error('[merchant] could not update the store mirror:', mirrorError);
  });
  return saved;
}

interface SaleOrderRow {
  id: string;
  tracking_number: string;
  order_status: string;
  recipient_name: string;
  phone: string | null;
  street_address: string | null;
  landmark: string | null;
  destination_id: string | null;
  payment_method: string | null;
  payment_status: string | null;
  rider_name: string | null;
  rider_phone: string | null;
}

/** Revenue and recent sales for one seller, from the persisted line items. */
export async function merchantSales(
  /** A store, or every seller id one person owns. */
  sellerId: string | string[],
  recentLimit = 8,
): Promise<MerchantSalesSummary> {
  if (!isSupabaseConfigured()) return EMPTY_SALES;

  const { data: items, error } = await supabaseAdmin
    .from('order_items')
    .select('order_id, title, quantity, unit_price_sle, created_at, fulfillment_status')
    .in('store_id', [sellerId].flat())
    .order('created_at', { ascending: false })
    .limit(500);
  if (error) throw new Error(`Could not load your sales: ${error.message}`);

  const rows = (items || []) as Array<{
    order_id: string;
    title: string;
    quantity: number;
    unit_price_sle: number | string;
    created_at: string;
    fulfillment_status: FulfillmentStatus;
  }>;

  const totals = summarizeOrderItems(
    rows.map((row) => ({
      orderId: row.order_id,
      quantity: numberOr(row.quantity),
      unitPriceSLE: numberOr(row.unit_price_sle),
      createdAt: row.created_at,
    })),
  );

  // One entry per order, so a multi-item order is not shown — or acted on — twice.
  const linesByOrder = new Map<string, typeof rows>();
  for (const row of rows) {
    const lines = linesByOrder.get(row.order_id);
    if (lines) lines.push(row);
    else linesByOrder.set(row.order_id, [row]);
  }
  // Rows arrive newest first, so both lists keep recency order. Awaiting dispatch is
  // every order this store has not handed over yet, not just the eight shown below.
  const allOrderIds = [...linesByOrder.keys()];
  const statusOf = (orderId: string): FulfillmentStatus =>
    (linesByOrder.get(orderId)?.[0]?.fulfillment_status || 'placed') as FulfillmentStatus;
  // Packed goods are also still waiting for a courier, so they stay in this queue.
  const awaitingIds = allOrderIds.filter((orderId) =>
    ['placed', 'packed'].includes(statusOf(orderId)),
  );
  const recentIds = allOrderIds.slice(0, recentLimit);
  // The dashboard filters on this list, so it is capped rather than unbounded.
  const dispatchIds = awaitingIds.slice(0, 50);

  // One query serves both the recent-sales list and the awaiting-dispatch filter.
  const metadataIds = [...new Set([...recentIds, ...dispatchIds])];
  let ordersById = new Map<string, SaleOrderRow>();
  if (metadataIds.length) {
    const { data: orders, error: ordersError } = await supabaseAdmin
      .from('orders')
      .select(
        'id, tracking_number, order_status, recipient_name, phone, street_address, landmark, destination_id, payment_method, payment_status, rider_name, rider_phone',
      )
      .in('id', metadataIds);
    if (ordersError) {
      console.error('[merchant] could not load recent orders:', ordersError.message);
    } else {
      ordersById = new Map(
        ((orders || []) as unknown as SaleOrderRow[]).map((order) => [order.id, order]),
      );
    }
  }

  // The dashboard shows the same milestone timeline the buyer sees, in one query for
  // every listed order rather than one per row.
  const eventsByOrder = new Map<string, Array<{ status: string; at: string; actorRole: string | null; message: string | null }>>();
  if (metadataIds.length) {
    const { data: events, error: eventsError } = await supabaseAdmin
      .from('order_status_history')
      .select('order_id, to_status, actor_role, message, created_at')
      .in('order_id', metadataIds)
      .order('created_at', { ascending: true });
    if (eventsError) {
      console.error('[merchant] could not load tracking events:', eventsError.message);
    } else {
      for (const event of (events || []) as Array<{
        order_id: string;
        to_status: string;
        actor_role: string | null;
        message: string | null;
        created_at: string;
      }>) {
        const list = eventsByOrder.get(event.order_id) || [];
        list.push({
          status: event.to_status,
          at: event.created_at,
          actorRole: event.actor_role,
          message: event.message,
        });
        eventsByOrder.set(event.order_id, list);
      }
    }
  }

  const toOrder = (orderId: string): MerchantOrderSummary => {
    const lines = linesByOrder.get(orderId) || [];
    const order = ordersById.get(orderId);
    const quantity = lines.reduce((sum, line) => sum + numberOr(line.quantity), 0);
    const total = lines.reduce(
      (sum, line) => sum + numberOr(line.quantity) * numberOr(line.unit_price_sle),
      0,
    );
    const titles = lines.map((line) => line.title);
    return {
      orderId,
      trackingNumber: order?.tracking_number || '',
      status: statusOf(orderId),
      recipientName: order?.recipient_name || '',
      itemsSummary:
        titles.length > 2
          ? `${titles.slice(0, 2).join(', ')} +${titles.length - 2} more`
          : titles.join(', '),
      quantity,
      totalSLE: Math.round(total * 100) / 100,
      createdAt: lines[0]?.created_at || new Date().toISOString(),
      phone: order?.phone || '',
      streetAddress: [order?.street_address, order?.landmark].filter(Boolean).join(', '),
      destinationId: order?.destination_id || '',
      paymentMethod: order?.payment_method || 'cash',
      awaitingPayment: Boolean(order && paymentGate(order)),
      riderName: order?.rider_name || '',
      riderPhone: order?.rider_phone || '',
      timeline: buildTrackingTimeline({
        placedAt: lines[0]?.created_at || null,
        status: statusOf(orderId),
        events: eventsByOrder.get(orderId) || [],
      }),
    };
  };

  return {
    ...totals,
    recentOrders: recentIds.map(toOrder),
    awaitingDispatch: dispatchIds.map(toOrder),
    awaitingDispatchCount: awaitingIds.length,
  };
}

/**
 * Appends one milestone to the parcel's journey.
 *
 * Best-effort by design: the status move it describes has already been committed, so a
 * missing audit row must never undo a real handover.
 */
async function recordTrackingEvent(input: {
  orderId: string;
  from?: string | null;
  to: string;
  actorId?: string | null;
  actorRole: string;
  message: string;
  storeId?: string | null;
}): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const { error } = await supabaseAdmin.from('order_status_history').insert({
    order_id: input.orderId,
    from_status: input.from ?? null,
    to_status: input.to,
    actor_id: input.actorId ?? null,
    actor_role: input.actorRole,
    store_id: input.storeId ?? null,
    message: input.message,
  });
  if (error) console.error('[tracking] could not record the milestone:', error.message);
}

/**
 * Moves one store's lines of an order to a new fulfilment stage and rolls the overall
 * order status up from every store's lines. Other stores in the order are untouched.
 */
/**
 * Why a merchant may not work on an order yet, or null when they may. Cash orders are paid
 * at the door, so only orders paid online wait for the payment.
 */
export function paymentGate(order: { payment_method?: string | null; payment_status?: string | null } | null): string | null {
  if (!order) return null;
  const method = order.payment_method || 'cash';
  if (method === 'cash') return null;
  // Rows written before Anbarr Pay used 'authorized' / 'completed' for the simulated flow.
  if (['paid', 'authorized', 'completed'].includes(String(order.payment_status))) return null;
  return `This order is waiting for its ${method === 'anbarr' ? 'Anbarr Pay' : 'mobile-money'} payment. Do not pack it until it shows as paid.`;
}

export async function updateOrderFulfillment(
  /** A store, or every seller id one person owns. */
  sellerId: string | string[],
  orderId: string,
  status: FulfillmentStatus,
  /** Named when the merchant dispatches, so the buyer knows who is carrying it. */
  rider?: { name: string; phone: string },
  /** Recorded on the tracking event, so a later dispute names who moved the parcel. */
  actor?: { id?: string | null; role?: string | null },
): Promise<{ status: FulfillmentStatus; orderStatus: OrderStatus; changed: boolean }> {
  if (!isSupabaseConfigured()) unavailable();
  const sellerIds = [sellerId].flat();
  if (!MERCHANT_FULFILLMENT_ACTIONS.includes(status)) {
    throw new Error(`An order can only be marked ${MERCHANT_FULFILLMENT_ACTIONS.join(' or ')}`);
  }

  const { data: mine, error: mineError } = await supabaseAdmin
    .from('order_items')
    .select('id, fulfillment_status, store_id')
    .eq('order_id', orderId)
    .in('store_id', sellerIds);
  if (mineError) throw new Error(`Could not load the order: ${mineError.message}`);
  if (!mine?.length) throw new Error('That order does not contain anything you sold');

  // An order paid online is not a sale until Anbarr Pay confirms the money arrived.
  const { data: paymentRow, error: paymentError } = await supabaseAdmin
    .from('orders')
    .select('payment_method, payment_status')
    .eq('id', orderId)
    .maybeSingle();
  if (paymentError) throw new Error(`Could not load the order: ${paymentError.message}`);
  const gate = paymentGate(paymentRow as { payment_method?: string; payment_status?: string } | null);
  if (gate) throw new Error(gate);

  // The parcel may only move forward, one stage at a time. Repeating the current stage is
  // an idempotent no-op, so a double tap records no duplicate event in the buyer's tracker.
  const current = normalizeStatus((mine[0] as { fulfillment_status?: string }).fulfillment_status);
  const advance = checkMerchantAdvance(current, status);
  if (!advance.allowed) throw new Error(advance.error);
  if (!advance.changed) {
    const unchanged: OrderStatus =
      current === 'delivered'
        ? 'delivered'
        : current === 'dispatched'
          ? 'in_transit'
          : current === 'packed'
            ? 'packed'
            : 'placed';
    return { status: current, orderStatus: unchanged, changed: false };
  }

  const { error } = await supabaseAdmin
    .from('order_items')
    .update({ fulfillment_status: status })
    .eq('order_id', orderId)
    .in('store_id', sellerIds);
  if (error) throw new Error(`Could not update the order: ${error.message}`);

  const { data: allLines, error: allError } = await supabaseAdmin
    .from('order_items')
    .select('fulfillment_status')
    .eq('order_id', orderId);
  if (allError) {
    console.error('[merchant] could not read the order lines:', allError.message);
    return { status, orderStatus: status === 'delivered' ? 'delivered' : 'in_transit', changed: true };
  }

  const orderStatus = overallOrderStatus(
    ((allLines || []) as Array<{ fulfillment_status: string }>).map((line) => line.fulfillment_status),
  );

  const now = new Date().toISOString();
  // One immutable event per real move: this is what the buyer's timeline is built from.
  const message =
    status === 'packed'
      ? 'Packed and ready for the courier'
      : status === 'dispatched'
        ? rider
          ? `Handed to ${rider.name} (${rider.phone})`
          : 'Handed to a courier'
        : 'Delivery confirmed by the merchant';
  await recordTrackingEvent({
    orderId,
    from: current,
    to: status,
    actorId: actor?.id,
    actorRole: actor?.role || 'merchant',
    storeId: (mine[0] as { store_id?: string }).store_id,
    message,
  });
  const { error: orderError } = await supabaseAdmin
    .from('orders')
    .update({
      order_status: orderStatus,
      updated_at: now,
      // Dispatching is the moment a courier exists for this delivery.
      ...(status === 'dispatched'
        ? {
            dispatched_at: now,
            ...(rider ? { rider_name: rider.name, rider_phone: rider.phone } : {}),
          }
        : {}),
    })
    .eq('id', orderId)
    // A cancelled order stays cancelled; a merchant cannot reopen it by dispatching.
    .neq('order_status', 'cancelled');
  if (orderError) console.error('[merchant] could not update the order status:', orderError.message);

  return { status, orderStatus, changed: true };
}

/** Recent orders for the header inbox, newest first and deduplicated across both lists. */
export async function merchantOrderInbox(sellerId: string | string[]): Promise<MerchantOrderSummary[]> {
  const sales = await merchantSales(sellerId, 30);
  const byId = new Map<string, MerchantOrderSummary>();
  for (const order of [...sales.awaitingDispatch, ...sales.recentOrders]) {
    byId.set(order.orderId, order);
  }
  return [...byId.values()]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 30);
}

export interface StoreDeletionResult {
  storeName: string;
  productsRemoved: number;
}

/**
 * Deletes the merchant's own live store and its catalog.
 *
 * The order history keeps its line items: `order_items.store_id` is a plain text column,
 * and every line already carries the title and price it sold for, so past orders and
 * disputes stay readable after the store is gone. What cannot survive is an order still
 * in flight, hence the guard.
 */
export async function deleteMerchantStore(ownerId: string, confirmation: string): Promise<StoreDeletionResult> {
  if (!isSupabaseConfigured()) unavailable();
  const store = await approvedStoreForOwner(ownerId);
  if (!store) throw new Error('You do not have a live store to delete');
  const storeId = store.created_store_id || `store-${store.id.slice(0, 8)}`;

  const { data: open, error: openError } = await supabaseAdmin
    .from('order_items')
    .select('id')
    .eq('store_id', storeId)
    .in('fulfillment_status', ['placed', 'packed', 'dispatched']);
  if (openError) throw new Error(`Could not check your open orders: ${openError.message}`);

  const check = checkStoreDeletion({
    storeName: store.name,
    confirmation,
    openOrders: open?.length || 0,
  });
  if (!check.allowed) throw new Error(check.error);

  // Products reference vendor_stores, so the catalog goes before the mirror row.
  const { data: removed, error: productsError } = await supabaseAdmin
    .from('products')
    .delete()
    .eq('store_id', storeId)
    .select('id');
  if (productsError) throw new Error(`Could not remove your products: ${productsError.message}`);

  const { error: mirrorError } = await supabaseAdmin.from('vendor_stores').delete().eq('id', storeId);
  if (mirrorError) console.error('[merchant] could not remove the store mirror:', mirrorError.message);

  const { error: storeError } = await supabaseAdmin
    .from('store_submissions')
    .delete()
    .eq('id', store.id)
    .eq('owner_id', ownerId)
    .eq('status', 'approved');
  if (storeError) throw new Error(`Could not delete your store: ${storeError.message}`);

  return { storeName: store.name, productsRemoved: removed?.length || 0 };
}

export interface OrderTracking {
  orderId: string;
  trackingNumber: string;
  status: string;
  riderName: string | null;
  riderPhone: string | null;
  /** Why the last delivery attempt failed, when the courier could not hand it over. */
  deliveryFailureReason: string | null;
  timeline: TrackingTimeline;
}

export interface DeliveryIssueResult {
  orderId: string;
  reason: string;
  reportedAt: string;
}

/**
 * Records that a courier could not complete the delivery.
 *
 * The parcel stays dispatched: a failed attempt is an exception on an active shipment,
 * not a terminal state, so the merchant can retry or hand it to another courier. The
 * reason is stored on the order and appended as a milestone, which is how Shopify's
 * attempted-delivery events and the rider apps surface the same situation.
 */
export async function reportDeliveryIssue(
  sellerId: string | string[],
  orderId: string,
  reason: string,
  actor?: { id?: string | null; role?: string | null },
): Promise<DeliveryIssueResult> {
  if (!isSupabaseConfigured()) unavailable();
  const text = String(reason || '').trim();
  if (text.length < 5) throw new Error('Describe what went wrong in at least a few words');
  if (text.length > 300) throw new Error('Keep the reason under 300 characters');

  const { data: mine, error: mineError } = await supabaseAdmin
    .from('order_items')
    .select('id, fulfillment_status, store_id')
    .eq('order_id', orderId)
    .in('store_id', [sellerId].flat());
  if (mineError) throw new Error(`Could not load the order: ${mineError.message}`);
  if (!mine?.length) throw new Error('That order does not contain anything you sold');
  if (normalizeStatus((mine[0] as { fulfillment_status?: string }).fulfillment_status) !== 'dispatched') {
    throw new Error('A delivery can only fail while the parcel is with a courier');
  }

  const now = new Date().toISOString();
  const { error } = await supabaseAdmin
    .from('orders')
    .update({ delivery_failure_reason: text, updated_at: now })
    .eq('id', orderId)
    .neq('order_status', 'cancelled');
  if (error) throw new Error(`Could not record the failed attempt: ${error.message}`);

  await recordTrackingEvent({
    orderId,
    from: 'dispatched',
    to: 'failed',
    actorId: actor?.id,
    actorRole: actor?.role || 'merchant',
    storeId: (mine[0] as { store_id?: string }).store_id,
    message: text,
  });

  return { orderId, reason: text, reportedAt: now };
}

/**
 * The buyer-facing (and merchant-facing) tracker for one order.
 *
 * Shared by the signed-in status route and the public tracking-number route so a guest
 * and a buyer see exactly the same milestones.
 */
export async function getOrderTracking(
  orderId: string,
  transitTime?: string | null,
): Promise<OrderTracking | null> {
  if (!isSupabaseConfigured()) return null;
  const { data: order, error } = await supabaseAdmin
    .from('orders')
    .select(
      'id, tracking_number, order_status, created_at, dispatched_at, rider_name, rider_phone, delivery_failure_reason',
    )
    .eq('id', orderId)
    .maybeSingle();
  if (error) throw new Error(`Could not load the delivery: ${error.message}`);
  if (!order) return null;

  const { data: events, error: eventsError } = await supabaseAdmin
    .from('order_status_history')
    .select('to_status, actor_role, message, created_at')
    .eq('order_id', orderId)
    .order('created_at', { ascending: true });
  if (eventsError) console.error('[merchant] could not load tracking events:', eventsError.message);

  return {
    orderId: order.id,
    trackingNumber: order.tracking_number,
    status: order.order_status,
    riderName: order.rider_name || null,
    riderPhone: order.rider_phone || null,
    deliveryFailureReason: order.delivery_failure_reason || null,
    timeline: buildTrackingTimeline({
      placedAt: order.created_at,
      status: order.order_status,
      events: ((events || []) as Array<{
        to_status: string;
        actor_role: string | null;
        message: string | null;
        created_at: string;
      }>).map((event) => ({
        status: event.to_status,
        at: event.created_at,
        actorRole: event.actor_role,
        message: event.message,
      })),
      dispatchedAt: order.dispatched_at,
      transitTime,
    }),
  };
}

export async function merchantOverview(ownerId: string): Promise<MerchantOverview> {
  const store = await approvedStoreForOwner(ownerId);
  if (!store) return { store: null, products: [], sales: EMPTY_SALES };
  const storeId = store.created_store_id || `store-${store.id.slice(0, 8)}`;
  // Opening the dashboard is also what makes sure the store's catalog row exists.
  await ensureVendorStore(store).catch((mirrorError) => {
    console.error('[merchant] could not prepare the store mirror:', mirrorError);
  });
  const [products, sales] = await Promise.all([
    listMerchantProducts(storeId),
    merchantSales(storeId).catch((error) => {
      console.error('[merchant] sales summary failed:', error);
      return EMPTY_SALES;
    }),
  ]);
  return { store: toMerchantStoreView(store), products, sales };
}

/** Persists an order and its line items, then takes the sold units out of stock. */
export async function recordOrder(
  order: { id: string; trackingNumber: string; buyerId?: string; /** Buyer mailbox for status notices. */ buyerEmail?: string; recipientName: string; phone: string; destinationId: string; streetAddress: string; landmark?: string | null; paymentMethod: string; paymentStatus: string; orderStatus: string; subtotalSLE: number; deliveryFeeSLE: number; totalSLE: number },
  items: OrderItemInput[],
): Promise<void> {
  if (!isSupabaseConfigured()) return;

  const { error } = await supabaseAdmin.from('orders').insert({
    id: order.id,
    tracking_number: order.trackingNumber,
    buyer_id: order.buyerId || null,
    buyer_email: order.buyerEmail || null,
    recipient_name: order.recipientName,
    phone: order.phone,
    destination_id: order.destinationId,
    street_address: order.streetAddress,
    landmark: order.landmark || null,
    payment_method: order.paymentMethod,
    payment_status: order.paymentStatus,
    order_status: order.orderStatus,
    subtotal_sle: order.subtotalSLE,
    delivery_fee_sle: order.deliveryFeeSLE,
    total_sle: order.totalSLE,
  });
  if (error) {
    // The caller needs to tell a retried submission (same order id) apart from a
    // tracking-number collision; PostgREST reports both as 23505.
    const failure = new Error(`Could not save the order: ${error.message}`) as Error & {
      code?: string;
      isDuplicate?: boolean;
    };
    failure.code = error.code;
    failure.isDuplicate = error.code === '23505';
    throw failure;
  }

  if (items.length) {
    const { error: itemsError } = await supabaseAdmin.from('order_items').insert(
      items.map((item) => ({
        order_id: item.orderId,
        product_id: item.productId,
        store_id: item.storeId,
        title: item.title,
        quantity: item.quantity,
        unit_price_sle: item.unitPriceSLE,
      })),
    );
    if (itemsError) console.error('[orders] could not save line items:', itemsError.message);
  }
}

/** Decrements stock for merchant products after an order, never below zero. */
export async function decrementMerchantStock(
  lines: Array<{ productId: string; quantity: number }>,
): Promise<void> {
  if (!isSupabaseConfigured() || !lines.length) return;
  const ids = lines.map((line) => line.productId);
  const { data, error } = await supabaseAdmin
    .from('products')
    .select('id, stock_count')
    .in('id', ids);
  if (error) {
    console.error('[orders] could not read merchant stock:', error.message);
    return;
  }
  for (const row of (data || []) as Array<{ id: string; stock_count: number }>) {
    const sold = lines.filter((line) => line.productId === row.id);
    const quantity = sold.reduce((sum, line) => sum + line.quantity, 0);
    const next = Math.max(0, numberOr(row.stock_count) - quantity);
    const { error: updateError } = await supabaseAdmin
      .from('products')
      .update({ stock_count: next, updated_at: new Date().toISOString() })
      .eq('id', row.id);
    if (updateError) console.error('[orders] could not update merchant stock:', updateError.message);
  }
}

/**
 * A stored order and its lines, used to answer a retried checkout with the order that
 * already exists instead of creating a duplicate.
 */
export async function findStoredOrder(
  orderId: string,
): Promise<{ order: StoredOrderRow; items: StoredOrderItemRow[] } | null> {
  if (!isSupabaseConfigured()) return null;
  const { data, error } = await supabaseAdmin
    .from('orders')
    .select('*')
    .eq('id', orderId)
    .maybeSingle();
  if (error) {
    // A read failure must not block a fresh checkout; the duplicate guard is best-effort
    // and the order id is derived from the client's key either way.
    console.error('[orders] could not check for an existing order:', error.message);
    return null;
  }
  if (!data) return null;
  const { data: items, error: itemsError } = await supabaseAdmin
    .from('order_items')
    .select('*')
    .eq('order_id', orderId);
  if (itemsError) console.error('[orders] could not load order items:', itemsError.message);
  return { order: data as StoredOrderRow, items: (items || []) as StoredOrderItemRow[] };
}

/**
 * Looks up one order by its public tracking number.
 *
 * Guest tracking used to read only the in-memory list, which is empty after every cold
 * start, so a shopper checking yesterday's receipt got "not found" on a real order.
 */
export async function findOrderByTracking(
  trackingNumber: string,
): Promise<{ order: StoredOrderRow; items: StoredOrderItemRow[] } | null> {
  if (!isSupabaseConfigured()) return null;
  const { data, error } = await supabaseAdmin
    .from('orders')
    .select('*')
    .eq('tracking_number', trackingNumber)
    .maybeSingle();
  if (error) {
    // Unlike the idempotency probe, a failure here must be visible: answering "not found"
    // for a database outage would tell a paying customer their order does not exist.
    throw new Error(`Could not look up the tracking number: ${error.message}`);
  }
  if (!data) return null;
  const { data: items, error: itemsError } = await supabaseAdmin
    .from('order_items')
    .select('*')
    .eq('order_id', data.id);
  if (itemsError) {
    console.error('[orders] could not load tracked order items:', itemsError.message);
  }
  return { order: data as StoredOrderRow, items: (items || []) as StoredOrderItemRow[] };
}

/** Every order the signed-in buyer placed, newest first, with its line items. */
export async function listBuyerOrders(
  buyerId: string,
  limit = 50,
): Promise<{ orders: StoredOrderRow[]; items: StoredOrderItemRow[] }> {
  if (!isSupabaseConfigured()) return { orders: [], items: [] };
  const { data, error } = await supabaseAdmin
    .from('orders')
    .select('*')
    .eq('buyer_id', buyerId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) {
    console.error('[orders] could not load the buyer history:', error.message);
    return { orders: [], items: [] };
  }
  const orders = (data || []) as StoredOrderRow[];
  if (orders.length === 0) return { orders, items: [] };
  const { data: items, error: itemsError } = await supabaseAdmin
    .from('order_items')
    .select('*')
    .in('order_id', orders.map((order) => order.id));
  if (itemsError) console.error('[orders] could not load the buyer line items:', itemsError.message);
  return { orders, items: (items || []) as StoredOrderItemRow[] };
}


/** Phone numbers are compared by their digits so formatting never blocks a handover. */
function digitsOnly(phone: string | null | undefined): string {
  return String(phone || '').replace(/\D/g, '');
}

export interface DeliveryConfirmation {
  by: 'customer' | 'rider' | 'merchant';
  buyerId?: string | null;
  riderPhone?: string | null;
}

/**
 * Records that a parcel was handed over. The buyer may confirm their own order, and the
 * rider may confirm the delivery they were assigned. Confirmation always delivers every
 * line, because the handover is of the whole parcel, not of one store's part of it.
 */
export async function confirmOrderDelivery(
  orderId: string,
  confirmation: DeliveryConfirmation,
): Promise<{ orderStatus: 'delivered'; confirmedBy: DeliveryConfirmation['by'] }> {
  if (!isSupabaseConfigured()) unavailable();

  const { data: order, error } = await supabaseAdmin
    .from('orders')
    .select('id, buyer_id, order_status, rider_phone')
    .eq('id', orderId)
    .maybeSingle();
  if (error) throw new Error(`Could not load the order: ${error.message}`);
  if (!order) throw new Error('That order does not exist');
  if (['cancelled', 'delivered'].includes(order.order_status)) {
    throw new Error(
      order.order_status === 'delivered'
        ? 'This delivery has already been confirmed'
        : 'A cancelled order cannot be confirmed',
    );
  }

  if (confirmation.by === 'customer') {
    if (!confirmation.buyerId || order.buyer_id !== confirmation.buyerId) {
      throw new Error('That order belongs to a different account');
    }
  } else if (confirmation.by === 'rider') {
    const assigned = digitsOnly(order.rider_phone);
    if (!assigned) throw new Error('No rider has been assigned to this delivery yet');
    if (digitsOnly(confirmation.riderPhone) !== assigned) {
      throw new Error('That phone number is not the rider assigned to this delivery');
    }
    if (order.order_status !== 'in_transit') {
      throw new Error('The merchant has not dispatched this parcel yet');
    }
  }

  const now = new Date().toISOString();
  const { error: orderError } = await supabaseAdmin
    .from('orders')
    .update({
      order_status: 'delivered',
      delivered_at: now,
      delivery_confirmed_by: confirmation.by,
      delivery_confirmed_at: now,
      updated_at: now,
    })
    .eq('id', orderId);
  if (orderError) throw new Error(`Could not confirm the delivery: ${orderError.message}`);

  // A confirmed parcel is delivered in full; leaving a line behind would keep the order
  // stuck in a partially dispatched state forever.
  const { error: linesError } = await supabaseAdmin
    .from('order_items')
    .update({ fulfillment_status: 'delivered' })
    .eq('order_id', orderId);
  if (linesError) console.error('[orders] could not close the order lines:', linesError.message);

  await recordTrackingEvent({
    orderId,
    from: order.order_status,
    to: 'delivered',
    actorRole: confirmation.by === 'customer' ? 'buyer' : confirmation.by,
    message:
      confirmation.by === 'customer'
        ? 'Delivery confirmed by the buyer'
        : confirmation.by === 'rider'
          ? 'Handover confirmed by the rider'
          : 'Delivery confirmed by the merchant',
  });

  return { orderStatus: 'delivered', confirmedBy: confirmation.by };
}

/** Admin assigns (or replaces) the courier for a delivery. */
export async function assignRider(
  orderId: string,
  rider: { name: string; phone: string },
): Promise<void> {
  if (!isSupabaseConfigured()) unavailable();
  const { data, error } = await supabaseAdmin
    .from('orders')
    .update({ rider_name: rider.name, rider_phone: rider.phone, updated_at: new Date().toISOString() })
    .eq('id', orderId)
    .select('id');
  if (error) throw new Error(`Could not assign the rider: ${error.message}`);
  if (!data?.length) throw new Error('That order does not exist');
}

export interface OperationsOrder {
  id: string;
  trackingNumber: string;
  recipientName: string;
  destinationId: string;
  orderStatus: string;
  riderName: string | null;
  riderPhone: string | null;
  deliveryConfirmedBy: string | null;
  createdAt: string;
}

export interface RiderRun {
  id: string;
  trackingNumber: string;
  recipientName: string;
  phone: string;
  destinationId: string;
  streetAddress: string;
  landmark: string;
  orderStatus: string;
  paymentMethod: string;
  totalSLE: number;
  riderName: string;
  riderPhone: string;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  deliveryConfirmedBy: string | null;
  createdAt: string;
  itemsSummary: string;
  quantity: number;
}

export interface RiderPickupResult {
  orderStatus: 'in_transit';
  lineStatus: 'dispatched';
  /** False when the run was already in transit, so the buyer is not emailed twice. */
  changed: boolean;
}

/**
 * The assigned rider collects a packed parcel. This is the rider-side counterpart to the
 * merchant's handover, for runs an admin assigned before dispatch: it moves the order into
 * transit and marks every line dispatched, then the buyer can follow the courier.
 */
export async function markRiderPickedUp(
  orderId: string,
  riderPhone: string,
): Promise<RiderPickupResult> {
  if (!isSupabaseConfigured()) unavailable();
  const wanted = digitsOnly(riderPhone);
  if (wanted.length < 6) throw new Error('Enter the phone number assigned to this delivery');

  const { data: order, error } = await supabaseAdmin
    .from('orders')
    .select('id, rider_phone, order_status')
    .eq('id', orderId)
    .maybeSingle();
  if (error) throw new Error(`Could not load the run: ${error.message}`);
  if (!order) throw new Error('That delivery does not exist');

  const assigned = digitsOnly(order.rider_phone);
  if (!assigned) throw new Error('No rider has been assigned to this delivery yet');
  if (assigned !== wanted) throw new Error('That phone number is not the rider assigned to this delivery');

  if (order.order_status === 'delivered') throw new Error('This delivery has already been confirmed');
  if (order.order_status === 'cancelled') throw new Error('A cancelled order cannot be picked up');
  // A merchant handover may already have put the parcel in transit; picking it up again is
  // a no-op rather than an error, so a double tap does not look like a failed update.
  if (order.order_status === 'in_transit') {
    return { orderStatus: 'in_transit', lineStatus: 'dispatched', changed: false };
  }
  if (order.order_status !== 'packed') {
    throw new Error('The merchant has not packed this order yet');
  }

  const now = new Date().toISOString();
  const { data: updated, error: orderError } = await supabaseAdmin
    .from('orders')
    .update({ order_status: 'in_transit', dispatched_at: now, updated_at: now })
    .eq('id', orderId)
    // A delivery confirmed or cancelled between the read and this write must win.
    .eq('order_status', 'packed')
    .select('id');
  if (orderError) throw new Error(`Could not start this delivery: ${orderError.message}`);
  if (!updated?.length) throw new Error('This run changed before it could be started. Refresh and try again.');

  const { error: linesError } = await supabaseAdmin
    .from('order_items')
    .update({ fulfillment_status: 'dispatched' })
    .eq('order_id', orderId);
  if (linesError) console.error('[rider] could not mark the order lines dispatched:', linesError.message);

  // The rider collected the parcel, so the buyer's timeline shows that handover too.
  await recordTrackingEvent({
    orderId,
    from: 'packed',
    to: 'dispatched',
    actorRole: 'rider',
    message: 'Collected by the assigned rider',
  });

  return { orderStatus: 'in_transit', lineStatus: 'dispatched', changed: true };
}

/**
 * The runs assigned to one rider, newest first.
 *
 * A rider is identified by the phone number the merchant or admin assigned to the
 * delivery, so the queue is read by that number. Formatting is ignored (digits only),
 * because "076 123 456" and "076123456" are the same courier.
 */
export async function listRiderRuns(riderPhone: string): Promise<RiderRun[]> {
  if (!isSupabaseConfigured()) return [];
  const wanted = digitsOnly(riderPhone);
  if (wanted.length < 6) return [];

  const { data, error } = await supabaseAdmin
    .from('orders')
    .select(
      'id, tracking_number, recipient_name, phone, destination_id, street_address, landmark, order_status, payment_method, total_sle, rider_name, rider_phone, dispatched_at, delivered_at, delivery_confirmed_by, created_at',
    )
    .not('rider_phone', 'is', null)
    .order('created_at', { ascending: false })
    .limit(500);
  if (error) throw new Error(`Could not load your runs: ${error.message}`);

  const mine = ((data || []) as Array<Record<string, any>>).filter(
    (row) => digitsOnly(row.rider_phone) === wanted,
  );
  if (mine.length === 0) return [];

  const { data: lines, error: linesError } = await supabaseAdmin
    .from('order_items')
    .select('order_id, title, quantity')
    .in(
      'order_id',
      mine.map((row) => row.id),
    );
  if (linesError) console.error('[rider] could not load run items:', linesError.message);

  const linesByOrder = new Map<string, Array<{ title: string; quantity: number }>>();
  for (const line of (lines || []) as Array<{ order_id: string; title: string; quantity: number | string }>) {
    const entry = linesByOrder.get(line.order_id) || [];
    entry.push({ title: line.title, quantity: numberOr(line.quantity) });
    linesByOrder.set(line.order_id, entry);
  }

  return mine.slice(0, 50).map((row) => {
    const items = linesByOrder.get(row.id) || [];
    const quantity = items.reduce((sum, item) => sum + item.quantity, 0);
    const titles = items.map((item) => `${item.quantity}× ${item.title}`);
    return {
      id: row.id,
      trackingNumber: row.tracking_number || '',
      recipientName: row.recipient_name || '',
      phone: row.phone || '',
      destinationId: row.destination_id || '',
      streetAddress: row.street_address || '',
      landmark: row.landmark || '',
      orderStatus: row.order_status || 'placed',
      paymentMethod: row.payment_method || 'cash',
      totalSLE: numberOr(row.total_sle),
      riderName: row.rider_name || '',
      riderPhone: row.rider_phone || '',
      dispatchedAt: row.dispatched_at || null,
      deliveredAt: row.delivered_at || null,
      deliveryConfirmedBy: row.delivery_confirmed_by || null,
      createdAt: row.created_at || '',
      itemsSummary:
        titles.length > 3 ? `${titles.slice(0, 3).join(', ')} +${titles.length - 3} more` : titles.join(', '),
      quantity,
    };
  });
}

/** The operations board: every order, newest first, optionally filtered by status. */
export async function listOrdersForOperations(status?: string): Promise<OperationsOrder[]> {
  if (!isSupabaseConfigured()) unavailable();
  let query = supabaseAdmin
    .from('orders')
    .select(
      'id, tracking_number, recipient_name, destination_id, order_status, rider_name, rider_phone, delivery_confirmed_by, created_at',
    )
    .order('created_at', { ascending: false })
    .limit(200);
  if (status) query = query.eq('order_status', status);

  const { data, error } = await query;
  if (error) throw new Error(`Could not load the order board: ${error.message}`);
  return ((data || []) as Array<Record<string, any>>).map((row) => ({
    id: row.id,
    trackingNumber: row.tracking_number,
    recipientName: row.recipient_name,
    destinationId: row.destination_id,
    orderStatus: row.order_status,
    riderName: row.rider_name,
    riderPhone: row.rider_phone,
    deliveryConfirmedBy: row.delivery_confirmed_by,
    createdAt: row.created_at,
  }));
}
