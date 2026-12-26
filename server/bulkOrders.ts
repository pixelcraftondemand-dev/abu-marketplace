/**
 * Bulk order processing for sellers.
 *
 * A store with hundreds of orders cannot pack them one tap at a time. This module lists a
 * seller's orders with filters (stage, date, search) and moves many of them on in one go.
 *
 * Every order still goes through the same single-order step (`updateOrderFulfillment`), so
 * the rules do not change in bulk: a seller only moves their own lines, stages only move
 * forward one at a time, unpaid and reported orders are refused. A refused order is
 * skipped and reported with its reason; the rest carry on.
 *
 * Bulk covers packing and handing to a courier only. Delivery is confirmed one order at a
 * time, because DealGuard releases the buyer's money on the delivery key.
 *
 * This module is pure: the route file owns the database and the notifications.
 */
import { normalizeStatus, type FulfillmentStatus } from './fulfillment.js';

/** What a seller may do to many orders at once. Delivery is deliberately absent. */
export const BULK_ACTIONS = ['packed', 'dispatched'] as const;
export type BulkAction = (typeof BULK_ACTIONS)[number];

export function isBulkAction(value: unknown): value is BulkAction {
  return typeof value === 'string' && (BULK_ACTIONS as readonly string[]).includes(value);
}

/** Orders per bulk request; the browser sends a long selection in several of these. */
export const BULK_CHUNK_MAX = 100;
/** Orders per page of the list. */
export const LIST_PAGE_MAX = 100;
/** "Select all that match" and exports stop here, so one request stays bounded. */
export const ALL_MATCHING_MAX = 5000;
/** How many orders of one request are worked on at the same time. */
export const BULK_CONCURRENCY = 5;

/** The tabs of the bulk screen. */
export const ORDER_VIEWS = ['to_pack', 'to_send', 'on_the_way', 'delivered', 'all'] as const;
export type OrderView = (typeof ORDER_VIEWS)[number];

export type BulkState =
  | 'awaiting_payment'
  | 'placed'
  | 'packed'
  | 'dispatched'
  | 'delivered'
  | 'cancelled'
  | 'refunded'
  | 'disputed'
  | 'failed';

const VIEW_STATES: Record<Exclude<OrderView, 'all'>, BulkState[]> = {
  to_pack: ['placed'],
  to_send: ['packed'],
  on_the_way: ['dispatched', 'failed'],
  delivered: ['delivered'],
};

/**
 * Where an order stands for its seller. The same rule as the inbox (`saleState`): what
 * happened to the whole order counts before the seller's own part of it.
 */
export function bulkOrderState(row: { status: string; orderStatus: string; awaitingPayment: boolean }): BulkState {
  if (row.orderStatus === 'disputed' || row.orderStatus === 'refunded' || row.orderStatus === 'cancelled') {
    return row.orderStatus;
  }
  if (row.status === 'cancelled') return 'cancelled';
  if (row.awaitingPayment) return 'awaiting_payment';
  return normalizeStatus(row.status) as BulkState;
}

export interface OrderListFilter {
  view: OrderView;
  /** Inclusive ISO timestamps on the order's date. */
  from?: string;
  to?: string;
  /** Only orders that existed when the seller loaded the list, so "all that match" does not grow under them. */
  before?: string;
  /** Tracking number, buyer, phone or item. */
  q?: string;
}

const isoOrUndefined = (value: unknown): string | undefined => {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const time = Date.parse(value);
  return Number.isNaN(time) ? undefined : new Date(time).toISOString();
};

/** Reads the list filter from a query string; anything unreadable is left out rather than refused. */
export function parseOrderListFilter(query: Record<string, unknown>): OrderListFilter {
  const view = (ORDER_VIEWS as readonly string[]).includes(String(query.view)) ? (query.view as OrderView) : 'to_pack';
  const q = typeof query.q === 'string' ? query.q.trim().slice(0, 80) : '';
  return {
    view,
    from: isoOrUndefined(query.from),
    to: isoOrUndefined(query.to),
    before: isoOrUndefined(query.before),
    ...(q ? { q } : {}),
  };
}

export function parsePaging(query: Record<string, unknown>): { page: number; pageSize: number } {
  const page = Math.max(1, Math.floor(Number(query.page) || 1));
  const pageSize = Math.min(LIST_PAGE_MAX, Math.max(1, Math.floor(Number(query.pageSize) || 50)));
  return { page, pageSize };
}

/** One order as the bulk screen shows it, with what a packing slip and an export need. */
export interface BulkOrderRow {
  orderId: string;
  trackingNumber: string;
  /** This seller's own progress on the order. */
  status: FulfillmentStatus;
  orderStatus: string;
  awaitingPayment: boolean;
  state: BulkState;
  recipientName: string;
  phone: string;
  streetAddress: string;
  destinationId: string;
  itemsSummary: string;
  items: Array<{ title: string; quantity: number }>;
  quantity: number;
  totalSLE: number;
  createdAt: string;
  paymentMethod: string;
  paymentHeld: boolean;
  riderName: string;
  riderPhone: string;
}

interface LineOrder {
  id?: string;
  tracking_number?: string | null;
  order_status?: string | null;
  recipient_name?: string | null;
  phone?: string | null;
  street_address?: string | null;
  landmark?: string | null;
  destination_id?: string | null;
  payment_method?: string | null;
  payment_status?: string | null;
  escrow_status?: string | null;
  rider_name?: string | null;
  rider_phone?: string | null;
}

/** A seller's order line with its order, as the database returns it. */
export interface SellerOrderLine {
  order_id: string;
  title: string;
  quantity: number | string;
  unit_price_sle: number | string;
  created_at: string;
  fulfillment_status: string | null;
  orders: LineOrder | LineOrder[] | null;
}

const num = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/**
 * One row per order, newest first, from the seller's lines. `isUnpaid` is the shop's
 * payment gate, passed in so this module stays free of the database.
 */
export function groupOrderLines(
  lines: SellerOrderLine[],
  isUnpaid: (order: LineOrder) => boolean,
): BulkOrderRow[] {
  const byOrder = new Map<string, SellerOrderLine[]>();
  for (const line of lines) {
    const list = byOrder.get(line.order_id);
    if (list) list.push(line);
    else byOrder.set(line.order_id, [line]);
  }

  const rows: BulkOrderRow[] = [];
  for (const [orderId, orderLines] of byOrder) {
    const first = orderLines[0];
    const order = (Array.isArray(first.orders) ? first.orders[0] : first.orders) ?? {};
    // The same line the single-order step reads, so the list and the action agree.
    const open = orderLines.find((line) => line.fulfillment_status !== 'cancelled') ?? first;
    const status = normalizeStatus(open.fulfillment_status);
    const awaitingPayment = Boolean(first.orders) && isUnpaid(order);
    const orderStatus = order.order_status || 'placed';
    const items = orderLines.map((line) => ({ title: line.title, quantity: num(line.quantity) }));
    const titles = items.map((item) => item.title);
    const total = orderLines.reduce((sum, line) => sum + num(line.quantity) * num(line.unit_price_sle), 0);
    rows.push({
      orderId,
      trackingNumber: order.tracking_number || '',
      status,
      orderStatus,
      awaitingPayment,
      state: bulkOrderState({ status, orderStatus, awaitingPayment }),
      recipientName: order.recipient_name || '',
      phone: order.phone || '',
      streetAddress: [order.street_address, order.landmark].filter(Boolean).join(', '),
      destinationId: order.destination_id || '',
      itemsSummary: titles.length > 2 ? `${titles.slice(0, 2).join(', ')} +${titles.length - 2} more` : titles.join(', '),
      items,
      quantity: items.reduce((sum, item) => sum + item.quantity, 0),
      totalSLE: Math.round(total * 100) / 100,
      createdAt: first.created_at,
      paymentMethod: order.payment_method || 'cash',
      paymentHeld: order.escrow_status === 'held',
      riderName: order.rider_name || '',
      riderPhone: order.rider_phone || '',
    });
  }
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Whether an order passes the date and search parts of the filter (not the tab). */
function inRangeAndSearch(row: BulkOrderRow, filter: OrderListFilter): boolean {
  if (filter.from && row.createdAt < filter.from) return false;
  if (filter.to && row.createdAt > filter.to) return false;
  if (filter.before && row.createdAt > filter.before) return false;
  if (filter.q) {
    const needle = filter.q.toLowerCase();
    const digits = filter.q.replace(/\D/g, '');
    const haystack = [row.trackingNumber, row.orderId, row.recipientName, row.streetAddress, ...row.items.map((item) => item.title)]
      .join(' ')
      .toLowerCase();
    const phoneHit = digits.length >= 4 && row.phone.replace(/\D/g, '').includes(digits);
    if (!haystack.includes(needle) && !phoneHit) return false;
  }
  return true;
}

export function inView(row: BulkOrderRow, view: OrderView): boolean {
  return view === 'all' || VIEW_STATES[view].includes(row.state);
}

export function matchesFilter(row: BulkOrderRow, filter: OrderListFilter): boolean {
  return inRangeAndSearch(row, filter) && inView(row, filter.view);
}

/** How many orders each tab holds under the current date and search, for the tab badges. */
export function viewCounts(rows: BulkOrderRow[], filter: OrderListFilter): Record<OrderView, number> {
  const counts = Object.fromEntries(ORDER_VIEWS.map((view) => [view, 0])) as Record<OrderView, number>;
  for (const row of rows) {
    if (!inRangeAndSearch(row, filter)) continue;
    for (const view of ORDER_VIEWS) if (inView(row, view)) counts[view] += 1;
  }
  return counts;
}

export type BulkOutcome = 'updated' | 'unchanged' | 'skipped';

export interface BulkResult {
  orderId: string;
  outcome: BulkOutcome;
  /** Why it was skipped, in words the seller can act on. */
  reason?: string;
}

export interface BulkSummary {
  updated: number;
  unchanged: number;
  skipped: number;
  results: BulkResult[];
}

/** Reads the order ids of a bulk request: strings only, each once, at most one chunk. */
export function readBulkOrderIds(value: unknown): { ids: string[]; error?: string } {
  if (!Array.isArray(value)) return { ids: [], error: 'Choose the orders to update' };
  const ids = [...new Set(value.filter((id): id is string => typeof id === 'string').map((id) => id.trim()))].filter(
    (id) => id.length > 0 && id.length <= 80 && /^[\w-]+$/.test(id),
  );
  if (!ids.length) return { ids: [], error: 'Choose the orders to update' };
  if (ids.length > BULK_CHUNK_MAX) {
    return { ids: [], error: `Send at most ${BULK_CHUNK_MAX} orders at a time` };
  }
  return { ids };
}

/** Runs `work` over `items`, at most `limit` at a time, keeping the input order in the answer. */
export async function mapLimited<T, R>(items: T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const lanes = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      out[index] = await work(items[index]);
    }
  });
  await Promise.all(lanes);
  return out;
}

const reasonOf = (error: unknown): string =>
  error instanceof Error && error.message ? error.message : 'Could not update this order. Please try again.';

/**
 * Moves each order with the single-order step. One refusal never stops the others; it is
 * reported against its order. `announce` runs only for orders that really moved.
 */
export async function runBulkAdvance(input: {
  orderIds: string[];
  advance: (orderId: string) => Promise<{ changed: boolean }>;
  announce?: (orderId: string) => Promise<void>;
  concurrency?: number;
}): Promise<BulkSummary> {
  const results = await mapLimited(input.orderIds, input.concurrency ?? BULK_CONCURRENCY, async (orderId): Promise<BulkResult> => {
    try {
      const { changed } = await input.advance(orderId);
      if (!changed) return { orderId, outcome: 'unchanged' };
      if (input.announce) await input.announce(orderId).catch(() => undefined);
      return { orderId, outcome: 'updated' };
    } catch (error) {
      return { orderId, outcome: 'skipped', reason: reasonOf(error) };
    }
  });
  return {
    updated: results.filter((result) => result.outcome === 'updated').length,
    unchanged: results.filter((result) => result.outcome === 'unchanged').length,
    skipped: results.filter((result) => result.outcome === 'skipped').length,
    results,
  };
}
