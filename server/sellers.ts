import { isSupabaseConfigured, supabaseAdmin } from './supabase.js';
import { createNotification, type NotificationType } from './notifications.js';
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
}

interface SellerRow {
  id: string;
  kind: string;
  created_store_id: string | null;
  owner_id: string | null;
  owner_email: string | null;
  owner_name: string | null;
  name: string;
}

const SELLER_COLUMNS = 'id, kind, created_store_id, owner_id, owner_email, owner_name, name';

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
  };
}

async function approvedSellers(ownerId?: string): Promise<Seller[]> {
  if (!isSupabaseConfigured()) return [];
  let query = supabaseAdmin
    .from('store_submissions')
    .select(SELLER_COLUMNS)
    .in('kind', ['store', 'product'])
    .eq('status', 'approved');
  if (ownerId) query = query.eq('owner_id', ownerId);
  const { data, error } = await query;
  if (error) throw new Error(`Could not load sellers: ${error.message}`);
  return ((data || []) as SellerRow[]).map(toSeller).filter((seller): seller is Seller => Boolean(seller));
}

/** Every seller id this account owns: its store and each single listing. */
export async function sellerIdsForOwner(ownerId: string): Promise<string[]> {
  return (await approvedSellers(ownerId)).map((seller) => seller.sellerId);
}

/** The people behind a set of order lines, keyed by seller id. */
export async function sellersByIds(ids: string[]): Promise<Map<string, Seller>> {
  const wanted = new Set(ids);
  const sellers = wanted.size ? await approvedSellers() : [];
  return new Map(sellers.filter((seller) => wanted.has(seller.sellerId)).map((seller) => [seller.sellerId, seller]));
}

export type SaleEvent = 'sold' | 'paid' | 'delivered' | 'cancelled';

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
    awaitingPayment?: boolean;
    currency?: CurrencyCode;
  },
): { type: NotificationType; title: string; body: string } {
  const items = lines.map((line) => `${line.quantity} × ${line.title}`).join(', ');
  const total = money(lines.reduce((sum, line) => sum + line.quantity * line.unitPriceSLE, 0), order.currency);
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
      (order.awaitingPayment
        ? 'Wait for the payment message before you pack it.'
        : 'Pack it and update the tracking from your inbox.') +
      ` Order ${order.trackingNumber}.`,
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
    awaitingPayment?: boolean;
    currency?: CurrencyCode;
  },
  lines: SaleLine[],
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
  await Promise.all(
    sales.map(async ({ seller, lines: own }) => {
      const message = saleMessage(event, own, order);
      await createNotification(seller.ownerId, message.type, message.title, message.body, {
        link: '/?inbox=1',
        entityType: 'sale',
        entityId: order.id,
      });
    }),
  );
  return sales;
}

/** The same, for an order that is already stored. */
export async function notifySellersOfStoredOrder(event: SaleEvent, orderId: string): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const [{ data: order, error: orderError }, { data: items, error: itemsError }] = await Promise.all([
    supabaseAdmin.from('orders').select('id, tracking_number, recipient_name, destination_id').eq('id', orderId).maybeSingle(),
    supabaseAdmin.from('order_items').select('store_id, title, quantity, unit_price_sle').eq('order_id', orderId),
  ]);
  if (orderError || itemsError) throw new Error((orderError || itemsError)!.message);
  if (!order) return;
  await notifySellers(
    event,
    {
      id: order.id,
      trackingNumber: order.tracking_number,
      recipientName: order.recipient_name,
      currency: currencyOf(destinationCountry(order.destination_id)),
    },
    ((items || []) as Array<{ store_id: string | null; title: string; quantity: number; unit_price_sle: number | string }>).map(
      (item) => ({
        sellerId: item.store_id,
        title: item.title,
        quantity: Number(item.quantity) || 1,
        unitPriceSLE: Number(item.unit_price_sle) || 0,
      }),
    ),
  );
}
