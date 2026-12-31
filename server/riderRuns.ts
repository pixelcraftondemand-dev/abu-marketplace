import crypto from 'crypto';
import { deliveryKeyLength } from './escrow.js';
import { orderStep } from './orderFlow.js';
import { sellersByIds } from './sellers.js';
import { isSupabaseConfigured, supabaseAdmin } from './supabase.js';
import { currencyOf, destinationCountry, type CurrencyCode } from '../src/lib/westAfrica.js';

/**
 * The rider's side of a delivery.
 *
 * A rider needs no account. Each delivery has its own code, which reaches them in the link its
 * seller or ABU sends, and it opens that one delivery only: never another buyer's name or address.
 */

const CLOSED = ['delivered', 'completed', 'cancelled', 'refunded'];
const NO_LINK = 'This delivery link does not work. Ask the seller or ABU to send it again.';
const LOCKED = 'Too many wrong codes were tried for this delivery. Try again in a few minutes, or ask the seller or ABU.';

/**
 * Six digits are easy to guess when tries are free, so each order counts its own wrong codes in
 * the database (every server instance sees the same count). After this many it refuses every code,
 * the right one too, for a while.
 */
export const RIDER_CODE_LIMIT = { maxMisses: 10, lockMinutes: 15 } as const;

/** True while an order refuses every code because too many wrong ones were tried. */
export function isRunLocked(lockedUntil: unknown, now = Date.now()): boolean {
  if (!lockedUntil) return false;
  const until = new Date(String(lockedUntil)).getTime();
  return Number.isFinite(until) && until > now;
}

/** A code that looks like one but is wrong: count it against the order. */
async function noteMiss(orderId: string): Promise<void> {
  const { error } = await supabaseAdmin.rpc('note_rider_code_miss', {
    p_order_id: orderId,
    p_max_misses: RIDER_CODE_LIMIT.maxMisses,
    p_lock_minutes: RIDER_CODE_LIMIT.lockMinutes,
  });
  if (error) console.error('[rider] could not count a wrong code:', error.message);
}

/** A right code clears the count of wrong ones, so a rider's typing slips do not add up. */
async function clearMisses(orderId: string): Promise<void> {
  const { error } = await supabaseAdmin.from('orders').update({ rider_code_misses: 0 }).eq('id', orderId).gt('rider_code_misses', 0);
  if (error) console.error('[rider] could not clear wrong codes:', error.message);
}

/** Looks like a code at all. Anything else is a typing slip, not a guess, and is not counted. */
const looksLikeCode = (code: unknown): code is string => typeof code === 'string' && /^\d{6}$/.test(code);

/** Worked out from the order rather than stored, so only the server can tell it. */
export function runCode(orderId: string): string {
  const digest = crypto
    .createHmac('sha256', process.env.SUPABASE_SECRET_KEY?.trim() || '')
    .update(`rider-run:${orderId}`)
    .digest();
  return String(digest.readUInt32BE(0) % 1_000_000).padStart(6, '0');
}

export function isRunCode(orderId: string, code: unknown): boolean {
  if (!isSupabaseConfigured() || !looksLikeCode(code)) return false;
  return crypto.timingSafeEqual(Buffer.from(code), Buffer.from(runCode(orderId)));
}

export interface RiderRun {
  id: string;
  code: string;
  trackingNumber: string;
  orderStatus: string;
  recipientName: string;
  /** Where it goes. Empty once the delivery is closed: the rider has no more need of it. */
  phone: string;
  streetAddress: string;
  landmark: string;
  destinationId: string;
  itemsSummary: string;
  quantity: number;
  currency: CurrencyCode;
  /** Cash to take at the door; null when it is already paid. */
  collectSLE: number | null;
  /** DealGuard holds the payment, so only the buyer's key closes this delivery. */
  needsKey: boolean;
  /** How many characters the buyer's key has: 6, or 5 for a key issued before the change. */
  keyLength: number;
  /** Who the parcel is collected from. */
  sellers: Array<{ name: string; phone: string; place: string }>;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  createdAt: string;
}

/** The deliveries these codes open, newest first. A wrong code opens nothing. */
export async function listRiderRuns(wanted: unknown): Promise<RiderRun[]> {
  if (!isSupabaseConfigured()) return [];
  // One try per order in each request, so codes cannot be guessed in bulk.
  const codes = new Map<string, string>();
  for (const entry of Array.isArray(wanted) ? wanted.slice(0, 40) : []) {
    const order = String(entry?.order ?? '').trim().toUpperCase();
    if (/^ABU[A-Z0-9-]{4,30}$/.test(order)) codes.set(order, String(entry?.code ?? '').trim());
  }
  if (!codes.size) return [];

  const { data, error } = await supabaseAdmin
    .from('orders')
    .select(
      'id, tracking_number, recipient_name, phone, destination_id, street_address, landmark, order_status, payment_method, ' +
        'total_sle, delivery_key_hash, delivery_key_salt, dispatched_at, delivered_at, created_at, ' +
        'rider_code_misses, rider_code_locked_until',
    )
    .eq('kind', 'goods')
    .in('tracking_number', [...codes.keys()])
    .order('created_at', { ascending: false });
  if (error) throw new Error(`Could not load your deliveries: ${error.message}`);
  const orders: Array<Record<string, any>> = [];
  for (const order of (data || []) as unknown as Array<Record<string, any>>) {
    // A locked order opens for nobody, so guesses made while it is locked learn nothing.
    if (isRunLocked(order.rider_code_locked_until)) continue;
    const code = codes.get(order.tracking_number);
    if (isRunCode(order.id, code)) {
      orders.push(order);
      if (Number(order.rider_code_misses) > 0) await clearMisses(order.id);
    } else if (looksLikeCode(code)) {
      await noteMiss(order.id);
    }
  }
  if (!orders.length) return [];

  const { data: items, error: itemsError } = await supabaseAdmin
    .from('order_items')
    .select('order_id, store_id, title, quantity, fulfillment_status')
    .in('order_id', orders.map((order) => order.id));
  if (itemsError) throw new Error(`Could not load your deliveries: ${itemsError.message}`);
  // What its seller turned down is not in the parcel.
  const lines = (
    (items || []) as Array<{ order_id: string; store_id: string | null; title: string; quantity: number; fulfillment_status: string }>
  ).filter((line) => line.fulfillment_status !== 'cancelled');
  const sellers = await sellersByIds(lines.map((line) => line.store_id || '').filter(Boolean));

  return orders.map((order) => {
    const own = lines.filter((line) => line.order_id === order.id);
    const closed = CLOSED.includes(order.order_status);
    return {
      id: order.id,
      code: runCode(order.id),
      trackingNumber: order.tracking_number,
      orderStatus: order.order_status,
      recipientName: order.recipient_name || '',
      phone: closed ? '' : order.phone || '',
      streetAddress: closed ? '' : order.street_address || '',
      landmark: closed ? '' : order.landmark || '',
      destinationId: order.destination_id || '',
      itemsSummary: own.map((line) => `${line.quantity} × ${line.title}`).join(', '),
      quantity: own.reduce((sum, line) => sum + (Number(line.quantity) || 0), 0),
      currency: currencyOf(destinationCountry(order.destination_id)),
      collectSLE: (order.payment_method || 'cash') === 'cash' ? Number(order.total_sle) || 0 : null,
      needsKey: Boolean(order.delivery_key_hash),
      keyLength: deliveryKeyLength(order.delivery_key_salt),
      sellers: [...new Set(own.map((line) => line.store_id))].flatMap((id) => {
        const seller = id ? sellers.get(id) : undefined;
        return seller ? [{ name: seller.name, phone: seller.phone, place: seller.place }] : [];
      }),
      dispatchedAt: order.dispatched_at || null,
      deliveredAt: order.delivered_at || null,
      createdAt: order.created_at || '',
    };
  });
}

/** The delivery a rider is acting on, once its code fits. */
export async function requireRun(orderId: string, code: unknown): Promise<{ status: string; needsKey: boolean }> {
  if (!isSupabaseConfigured() || !looksLikeCode(code)) throw new Error(NO_LINK);
  const { data: order, error } = await supabaseAdmin
    .from('orders')
    .select('order_status, delivery_key_hash, rider_code_misses, rider_code_locked_until')
    .eq('id', orderId)
    .maybeSingle();
  if (error) throw new Error(`Could not load the delivery: ${error.message}`);
  if (!order) throw new Error(NO_LINK);
  if (isRunLocked(order.rider_code_locked_until)) throw new Error(LOCKED);
  if (!isRunCode(orderId, code)) {
    await noteMiss(orderId);
    throw new Error(NO_LINK);
  }
  if (Number(order.rider_code_misses) > 0) await clearMisses(orderId);
  return { status: order.order_status, needsKey: Boolean(order.delivery_key_hash) };
}

/**
 * True when this code opens this delivery. Wrong codes count against the order and a locked order
 * opens for nobody, as with every other way a rider's code is checked.
 */
export async function runCodeFits(orderId: string, code: unknown): Promise<boolean> {
  if (!looksLikeCode(code)) return false;
  try {
    await requireRun(orderId, code);
    return true;
  } catch {
    return false;
  }
}

/**
 * The rider has collected a packed parcel, which puts it on its way so the buyer can follow it.
 * False when the seller had already sent it out, so the buyer is not told twice.
 */
export async function pickUpRun(orderId: string, code: unknown): Promise<boolean> {
  const { status } = await requireRun(orderId, code);
  if (status === 'in_transit') return false;
  if (status === 'placed') throw new Error('The seller has not packed this order yet.');
  await orderStep('advance_order_lines', {
    p_order_id: orderId,
    p_seller_ids: null,
    p_from: 'packed',
    p_to: 'dispatched',
    p_actor_id: null,
    p_actor_role: 'rider',
    p_message: 'Collected by the rider',
    p_rider_name: null,
    p_rider_phone: null,
  });
  return true;
}

/** ABU staff name (or replace) the person carrying an order that is still open. */
export async function assignRider(orderId: string, rider: { name: string; phone: string }): Promise<void> {
  if (!isSupabaseConfigured()) throw new Error('Deliveries cannot be changed just now.');
  const { data, error } = await supabaseAdmin
    .from('orders')
    .update({ rider_name: rider.name, rider_phone: rider.phone, updated_at: new Date().toISOString() })
    .eq('id', orderId)
    .in('order_status', ['placed', 'packed', 'in_transit', 'handed_to_rider', 'disputed'])
    .select('id');
  if (error) throw new Error(`Could not save the rider: ${error.message}`);
  if (!data?.length) throw new Error('This order is already closed.');
}
