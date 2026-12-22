import { supabaseAdmin } from './supabase.js';
import { currencyOf, destinationCountry, type CurrencyCode } from '../src/lib/westAfrica.js';

/**
 * What closing a buyer's report does to the order and its money.
 *
 * Upholding the report gives the buyer their money back: all of it, or part, in which case the
 * seller is paid the rest and the order is finished. Closing it without a refund pays the seller
 * only when the parcel had already arrived. A parcel still on its way simply carries on, with the
 * money held as before, so nobody is paid for something the buyer does not have.
 */
export type DisputeAction = 'resolve' | 'dismiss';

export interface DisputedOrder {
  /** Where the order stands from its lines, or 'delivered' when the report came after delivery. */
  stoodAt: string;
  escrowStatus: string | null;
  /** DealGuard is holding this order's payment. */
  held: boolean;
  totalSLE: number;
  /** What the buyer had already had back before this report. */
  refundedSLE: number;
}

export interface DisputeDecision {
  /** How much goes back to the buyer; null means everything DealGuard still holds. */
  refundSLE: number | null;
  /** The money was settled between buyer and seller, so ABU moves none. */
  outsideAbu: boolean;
}

export interface DisputeClosePlan {
  nextOrderStatus: string;
  /** Null leaves the order's escrow status as it is. */
  nextEscrowStatus: 'refunded' | 'released' | null;
  /** What the buyer will have had back in total; null moves nothing back. */
  refundTotalSLE: number | null;
  /** What is held (or left after a part refund) goes to the sellers. */
  release: boolean;
}

const round = (value: number) => Math.round(value * 100) / 100;

/** Throws, in words support can act on, when the money's state makes the decision impossible. */
export function planDisputeClose(
  action: DisputeAction,
  order: DisputedOrder,
  decision: DisputeDecision,
): DisputeClosePlan {
  if (order.held && decision.outsideAbu) {
    throw new Error('DealGuard is still holding this payment, so it has to be settled here: refund the buyer or close the report.');
  }

  if (action === 'dismiss') {
    if (order.escrowStatus === 'refunded') {
      throw new Error('The buyer has already been refunded, so this report cannot be dismissed.');
    }
    const arrived = order.stoodAt === 'delivered';
    const release = arrived && order.held;
    return {
      nextOrderStatus: arrived ? 'completed' : order.stoodAt,
      nextEscrowStatus: release ? 'released' : null,
      refundTotalSLE: null,
      release,
    };
  }

  if (order.escrowStatus === 'released' && !decision.outsideAbu) {
    throw new Error('The seller has already been paid. Settle the refund with them, then close this as settled outside ABU.');
  }
  if (!order.held) {
    return { nextOrderStatus: 'refunded', nextEscrowStatus: null, refundTotalSLE: null, release: false };
  }

  const left = round(order.totalSLE - order.refundedSLE);
  const refund = decision.refundSLE === null ? left : round(decision.refundSLE);
  if (refund <= 0) throw new Error('Enter how much goes back to the buyer.');
  if (refund > left) throw new Error(`The refund cannot be more than the ${left} still held.`);
  const part = refund < left;
  return {
    nextOrderStatus: part ? 'completed' : 'refunded',
    nextEscrowStatus: part ? 'released' : 'refunded',
    refundTotalSLE: round(order.refundedSLE + refund),
    release: part,
  };
}

/** A report as support sees it: the buyer's words, and the order they are about. */
export interface DisputeView {
  id: string;
  order_id: string;
  opened_by: string;
  opened_by_role: string | null;
  reason: string;
  status: string;
  resolution: string | null;
  resolved_at: string | null;
  created_at: string;
  order: {
    trackingNumber: string;
    kind: string;
    /** Where the order was when the buyer reported it. */
    stoodAt: string;
    totalSLE: number;
    refundedSLE: number;
    currency: CurrencyCode;
    paymentMethod: string;
    /** DealGuard still holds the payment, so support can send it either way. */
    held: boolean;
    buyerName: string;
    buyerPhone: string;
    items: Array<{ title: string; quantity: number; amountSLE: number; status: string }>;
    sellers: Array<{ name: string; phone: string; email: string }>;
  } | null;
}

/** Every report, newest first, with what is needed to decide it. */
export async function listDisputes(status?: string): Promise<DisputeView[]> {
  let query = supabaseAdmin
    .from('disputes')
    .select('id, order_id, opened_by, opened_by_role, reason, status, resolution, resolved_at, created_at, opened_from')
    .order('created_at', { ascending: false })
    .limit(200);
  if (status) query = query.eq('status', status);
  const { data, error } = await query;
  if (error) throw new Error(`Could not load disputes: ${error.message}`);
  const disputes = (data || []) as Array<Omit<DisputeView, 'order'> & { opened_from: string | null }>;
  if (!disputes.length) return [];

  const orderIds = [...new Set(disputes.map((dispute) => dispute.order_id))];
  const [orders, items] = await Promise.all([
    supabaseAdmin
      .from('orders')
      .select(
        'id, tracking_number, kind, order_status, total_sle, refunded_amount, destination_id, payment_method, escrow_status, recipient_name, phone',
      )
      .in('id', orderIds),
    supabaseAdmin
      .from('order_items')
      .select('order_id, store_id, title, quantity, unit_price_sle, fulfillment_status')
      .in('order_id', orderIds),
  ]);
  if (orders.error || items.error) throw new Error(`Could not load the reported orders: ${(orders.error || items.error)!.message}`);
  const lines = (items.data || []) as Array<{
    order_id: string;
    store_id: string | null;
    title: string;
    quantity: number;
    unit_price_sle: number | string;
    fulfillment_status: string;
  }>;
  const sellerIds = [...new Set(lines.map((line) => line.store_id).filter((id): id is string => Boolean(id)))];
  const sellers = sellerIds.length
    ? await supabaseAdmin.from('store_submissions').select('created_store_id, name, phone, owner_email').in('created_store_id', sellerIds)
    : { data: [], error: null };
  if (sellers.error) console.error('[disputes] could not load the sellers:', sellers.error.message);
  const sellerById = new Map((sellers.data || []).map((row: any) => [row.created_store_id as string, row]));
  const orderById = new Map((orders.data || []).map((row: any) => [row.id as string, row]));

  return disputes.map(({ opened_from, ...dispute }) => {
    const order = orderById.get(dispute.order_id);
    if (!order) return { ...dispute, order: null };
    const own = lines.filter((line) => line.order_id === dispute.order_id);
    return {
      ...dispute,
      order: {
        trackingNumber: order.tracking_number,
        kind: order.kind || 'goods',
        stoodAt: opened_from || order.order_status,
        totalSLE: Number(order.total_sle) || 0,
        refundedSLE: Number(order.refunded_amount) || 0,
        currency: currencyOf(destinationCountry(order.destination_id)),
        paymentMethod: order.payment_method || 'cash',
        held: order.escrow_status === 'held',
        buyerName: order.recipient_name || '',
        buyerPhone: order.phone || '',
        items: own.map((line) => ({
          title: line.title,
          quantity: Number(line.quantity) || 1,
          amountSLE: round((Number(line.quantity) || 1) * (Number(line.unit_price_sle) || 0)),
          status: line.fulfillment_status,
        })),
        sellers: [...new Set(own.map((line) => line.store_id))].flatMap((id) => {
          const seller = id ? sellerById.get(id) : undefined;
          return seller ? [{ name: seller.name || '', phone: seller.phone || '', email: seller.owner_email || '' }] : [];
        }),
      },
    };
  });
}
