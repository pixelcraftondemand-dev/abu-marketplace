import { isSupabaseConfigured, supabaseAdmin } from './supabase.js';
import { createNotification, type NotificationType } from './notifications.js';
import { afterReply } from './background.js';
import { alertSellersOfNewOrder, type NewOrderAlert } from './sellerAlerts.js';
import { currencyOf, destinationCountry, formatMoneyText, type CurrencyCode } from '../src/lib/westAfrica.js';

/**
 * Anyone with something on sale: a store, or a person who listed a single product.
 *
 * Every order line carries the id of its seller in `order_items.store_id`. For a store that
 * is the store id; for a single listing it is the listing's own id, which is what an
 * approved listing already stores in `created_store_id`. One lookup therefore covers both.
 */
export interface Seller {
  sellerId: string;
  kind: 'store' | 'product';
  ownerId: string;
  ownerName: string;
  email: string;
  name: string;
  phone: string;
  /** Where it trades, such as "Lumley". */
  place: string;
}

interface SellerRow {
  id: string;
  kind: string;
  status: string;
  created_store_id: string | null;
  owner_id: string | null;
  owner_email: string | null;
  owner_name: string | null;
  name: string;
  phone: string | null;
  location_hub: string | null;
  street_address: string | null;
}

const SELLER_COLUMNS =
  'id, kind, status, created_store_id, owner_id, owner_email, owner_name, name, phone, location_hub, street_address';

/** The seller id an order line gets when it is sold. */
export function sellerIdForProduct(product: { id: string; storeId?: string | null }): string {
  return product.storeId || product.id;
}

function toSeller(row: SellerRow): Seller | null {
  const sellerId = row.created_store_id || (row.kind === 'store' ? `store-${row.id.slice(0, 8)}` : '');
  if (!sellerId || !row.owner_id) return null;
  return {
    sellerId,
    kind: row.kind === 'store' ? 'store' : 'product',
    ownerId: row.owner_id,
    ownerName: row.owner_name || '',
    email: (row.owner_email || '').trim().toLowerCase(),
    name: row.name,
    phone: row.phone || '',
    place: [row.street_address, row.location_hub].filter(Boolean).join(', '),
  };
}

/**
 * Everyone who has, or had, something live. A listing that was taken down keeps its seller: they
 * still have to send what was already ordered, and what it earned is still theirs.
 */
async function liveSellers(kinds: string[], ownerId: string): Promise<Seller[]> {
  if (!isSupabaseConfigured()) return [];
  const { data, error } = await supabaseAdmin
    .from('store_submissions')
    .select(SELLER_COLUMNS)
    .in('kind', kinds)
    .eq('owner_id', ownerId);
  if (error) throw new Error(`Could not load sellers: ${error.message}`);
  return toSellers(data);
}

function toSellers(rows: unknown): Seller[] {
  return ((rows || []) as SellerRow[])
    .filter((row) => row.status === 'approved' || row.created_store_id)
    .map(toSeller)
    .filter((seller): seller is Seller => Boolean(seller));
}

/** Every live store and single-product seller, with its owner, across all accounts. */
export async function allGoodsSellers(): Promise<Array<{ sellerId: string; ownerId: string }>> {
  if (!isSupabaseConfigured()) return [];
  const sellers: Array<{ sellerId: string; ownerId: string }> = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabaseAdmin
      .from('store_submissions')
      .select(SELLER_COLUMNS)
      .in('kind', ['store', 'product'])
      .order('id')
      .range(from, from + 999);
    if (error) throw new Error(`Could not load sellers: ${error.message}`);
    sellers.push(...toSellers(data).map(({ sellerId, ownerId }) => ({ sellerId, ownerId })));
    if ((data || []).length < 1000) return sellers;
  }
}

/** Every seller id this account sells goods under: its store and each single listing. */
export async function sellerIdsForOwner(ownerId: string): Promise<string[]> {
  return (await liveSellers(['store', 'product'], ownerId)).map((seller) => seller.sellerId);
}

/** Whether this person sold something on this order. */
export async function soldOnOrder(ownerId: string, orderId: string): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  const { data, error } = await supabaseAdmin.from('order_items').select('store_id').eq('order_id', orderId);
  if (error) throw new Error(`Could not load the order: ${error.message}`);
  const sold = new Set(((data || []) as Array<{ store_id: string | null }>).map((line) => line.store_id));
  return (await sellerIdsForOwner(ownerId)).some((id) => sold.has(id));
}

/** Every id this account earns money under: what it sells, and the services it offers. */
export async function earningIdsForOwner(ownerId: string): Promise<string[]> {
  return (await liveSellers(['store', 'product', 'service'], ownerId)).map((seller) => seller.sellerId);
}

/** The people behind a set of order lines, keyed by seller id. */
export async function sellersByIds(ids: string[]): Promise<Map<string, Seller>> {
  const found = new Map<string, Seller>();
  const wanted = [...new Set(ids)];
  if (!wanted.length || !isSupabaseConfigured()) return found;
  const named = await supabaseAdmin
    .from('store_submissions')
    .select(SELLER_COLUMNS)
    .in('kind', ['store', 'product'])
    .in('created_store_id', wanted);
  if (named.error) throw new Error(`Could not load sellers: ${named.error.message}`);
  for (const seller of toSellers(named.data)) found.set(seller.sellerId, seller);
  if (wanted.every((id) => found.has(id))) return found;

  // The first stores were approved before their id was written on the application.
  const older = await supabaseAdmin
    .from('store_submissions')
    .select(SELLER_COLUMNS)
    .eq('kind', 'store')
    .eq('status', 'approved')
    .is('created_store_id', null);
  if (older.error) throw new Error(`Could not load sellers: ${older.error.message}`);
  for (const seller of toSellers(older.data)) {
    if (wanted.includes(seller.sellerId)) found.set(seller.sellerId, seller);
  }
  return found;
}

/** What to call these accounts: their store, or the name they listed under. */
export async function sellerNames(ownerIds: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const wanted = [...new Set(ownerIds)];
  if (!wanted.length || !isSupabaseConfigured()) return names;
  const { data, error } = await supabaseAdmin
    .from('store_submissions')
    .select('kind, name, owner_id, owner_name')
    .in('owner_id', wanted)
    .neq('status', 'rejected');
  if (error) throw new Error(`Could not load sellers: ${error.message}`);
  for (const row of (data || []) as Array<Pick<SellerRow, 'kind' | 'name' | 'owner_id' | 'owner_name'>>) {
    if (row.kind === 'store') names.set(row.owner_id!, row.name);
    else if (!names.has(row.owner_id!) && row.owner_name) names.set(row.owner_id!, row.owner_name);
  }
  return names;
}

export type SaleEvent =
  | 'sold'
  | 'paid'
  | 'delivered'
  | 'released'
  /** The buyer cancelled. */
  | 'cancelled'
  /** The parcel had not arrived in time, so the buyer took their money back. */
  | 'not_delivered'
  /** Nobody paid in time, so ABU cancelled it. */
  /** Still not packed. */
  | 'reminder'
  /** The buyer reported a problem. */
  | 'disputed'
  | 'dispute_closed';

/** What a message needs beyond the order itself. */
export interface SaleDetails {
  /** Only these sellers (ids as on the order lines). */
  onlySellers?: string[];
  /** What reached the seller's wallet. */
  amountSLE?: number;
  /** The buyer's words, or support's decision. */
  reason?: string;
  /** DealGuard is holding the payment. */
  held?: boolean;
  /** Files the message under its own heading, so it can be counted and spaced out. */
  entityType?: string;
  /** Leaves this person out when it answers true. */
  unless?: (ownerId: string) => Promise<boolean>;
}

export interface SaleLine {
  sellerId: string | null;
  title: string;
  quantity: number;
  unitPriceSLE: number;
}

/** An order total in the order's currency (Leones unless the order says otherwise). */
const money = (value: number, currency: CurrencyCode = 'SLE') => formatMoneyText(Math.round(value * 100) / 100, currency);

/** The message a seller reads, for their own lines only. */
export function saleMessage(
  event: SaleEvent,
  lines: SaleLine[],
  order: {
    trackingNumber: string;
    recipientName?: string;
    destinationName?: string;
    currency?: CurrencyCode;
  },
  details: SaleDetails = {},
): { type: NotificationType; title: string; body: string } {
  const items = lines.map((line) => `${line.quantity} × ${line.title}`).join(', ');
  const total = money(lines.reduce((sum, line) => sum + line.quantity * line.unitPriceSLE, 0), order.currency);
  if (event === 'released') {
    return {
      type: 'order_funds_released',
      title: 'Money in your wallet',
      body: `${money(details.amountSLE ?? 0, order.currency)} for ${items} is in your ABU wallet. Order ${order.trackingNumber}.`,
    };
  }
  if (event === 'reminder') {
    return {
      type: 'order_paid_in_escrow',
      title: details.held ? 'A paid order is waiting' : 'An order is waiting',
      body:
        `${items} (${total}) ${details.held ? 'is paid for and' : 'is'} not packed yet. ` +
        `Pack it, or tell the buyer you cannot send it, from your inbox. Order ${order.trackingNumber}.`,
    };
  }
  if (event === 'disputed') {
    return {
      type: 'order_disputed',
      title: 'Your buyer reported a problem',
      body:
        `${items}: “${details.reason ?? ''}” ` +
        (details.held ? 'DealGuard keeps the payment held until ABU support decides.' : 'ABU support will contact you both.') +
        ` Order ${order.trackingNumber}.`,
    };
  }
  if (event === 'dispute_closed') {
    return { type: 'order_disputed', title: 'The report is closed', body: details.reason ?? '' };
  }
  if (event === 'paid') {
    return {
      type: 'order_paid_in_escrow',
      title: 'Payment received. Pack the order',
      body: `${items} (${total}) is paid for. Pack it and update the tracking from your inbox. Order ${order.trackingNumber}.`,
    };
  }
  if (event === 'delivered') {
    return {
      type: 'order_delivered',
      title: 'Your buyer has the parcel',
      body: `${items} was delivered. Order ${order.trackingNumber}.`,
    };
  }
  if (event === 'not_delivered') {
    return {
      type: 'order_cancelled',
      title: 'Order refunded: not delivered in time',
      body:
        `The buyer had not received ${items}, so they took their money back and the order is cancelled. ` +
        `Do not hand it over. If a rider has it, call them back. Order ${order.trackingNumber}.`,
    };
  }
  if (event === 'cancelled') {
    return {
      type: 'order_cancelled',
      title: 'Order cancelled',
      body: `The buyer cancelled ${items}. Do not send it. Order ${order.trackingNumber}.`,
    };
  }
  const who = [order.recipientName, order.destinationName].filter(Boolean).join(' in ');
  return {
    type: 'order_new',
    title: 'You made a sale',
    body:
      `${items} for ${total}${who ? `, going to ${who}` : ''}. ` +
      `Pack it and update the tracking from your inbox. Order ${order.trackingNumber}.`,
  };
}

/**
 * Puts one message in the inbox of each person who sold something on this order.
 * Returns the sellers with their own lines, so the caller can email the same people.
 */
export async function notifySellers(
  event: SaleEvent,
  order: {
    id: string;
    trackingNumber: string;
    recipientName?: string;
    destinationName?: string;
    currency?: CurrencyCode;
  },
  lines: SaleLine[],
  details: SaleDetails = {},
): Promise<Array<{ seller: Seller; lines: SaleLine[] }>> {
  const sellers = await sellersByIds(lines.map((line) => line.sellerId || '').filter(Boolean));
  const byOwner = new Map<string, { seller: Seller; lines: SaleLine[] }>();
  for (const line of lines) {
    const seller = line.sellerId ? sellers.get(line.sellerId) : undefined;
    if (!seller) continue;
    const entry = byOwner.get(seller.ownerId);
    if (entry) entry.lines.push(line);
    else byOwner.set(seller.ownerId, { seller, lines: [line] });
  }
  const sales = [...byOwner.values()];
  // A new order to pack also buzzes the seller's phone (server/sellerAlerts.ts).
  const toAlert: NewOrderAlert[] = [];
  await Promise.all(
    sales.map(async ({ seller, lines: own }) => {
      if (await details.unless?.(seller.ownerId)) return;
      const message = saleMessage(event, own, order, details);
      await createNotification(seller.ownerId, message.type, message.title, message.body, {
        link: '/?inbox=1',
        entityType: details.entityType ?? 'sale',
        entityId: order.id,
      });
      if (event === 'sold' || event === 'paid') {
        toAlert.push({ ownerId: seller.ownerId, phone: seller.phone, title: message.title, body: message.body, lines: own });
      }
    }),
  );
  if (toAlert.length) afterReply(alertSellersOfNewOrder(order, toAlert), 'seller phone alerts');
  return sales;
}

/** The same, for an order that is already stored. A line its seller turned down is left out. */
export async function notifySellersOfStoredOrder(
  event: SaleEvent,
  orderId: string,
  details: SaleDetails = {},
): Promise<Array<{ seller: Seller; lines: SaleLine[] }>> {
  if (!isSupabaseConfigured()) return [];
  const [{ data: order, error: orderError }, { data: items, error: itemsError }] = await Promise.all([
    supabaseAdmin.from('orders').select('id, tracking_number, recipient_name, destination_id').eq('id', orderId).maybeSingle(),
    supabaseAdmin
      .from('order_items')
      .select('store_id, title, quantity, unit_price_sle, fulfillment_status')
      .eq('order_id', orderId),
  ]);
  if (orderError || itemsError) throw new Error((orderError || itemsError)!.message);
  if (!order) return [];
  // These come after the lines were closed, so there the caller names who to tell.
  const closed = ['cancelled', 'not_delivered', 'dispute_closed'].includes(event);
  const lines = (
    (items || []) as Array<{
      store_id: string | null;
      title: string;
      quantity: number;
      unit_price_sle: number | string;
      fulfillment_status?: string;
    }>
  ).filter(
    (item) =>
      (closed || item.fulfillment_status !== 'cancelled') &&
      (!details.onlySellers || (item.store_id !== null && details.onlySellers.includes(item.store_id))),
  );
  return notifySellers(
    event,
    {
      id: order.id,
      trackingNumber: order.tracking_number,
      recipientName: order.recipient_name,
      currency: currencyOf(destinationCountry(order.destination_id)),
    },
    lines.map((item) => ({
      sellerId: item.store_id,
      title: item.title,
      quantity: Number(item.quantity) || 1,
      unitPriceSLE: Number(item.unit_price_sle) || 0,
    })),
    details,
  );
}
