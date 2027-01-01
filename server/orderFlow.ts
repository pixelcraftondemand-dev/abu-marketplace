import { ONLINE_METHODS, isOnlineMethod, toMinorUnits, type AnbarrClient } from './anbarrPay.js';
import { afterReply } from './background.js';
import {
  anbarrHoldId,
  autoReleaseDecision,
  buyerRefundOpensAt,
  buyerRefundWaitMinutes,
  checkoutIdFromHold,
  isAnbarrHold,
} from './dealGuard.js';
import { planDisputeClose, type DisputeAction } from './disputes.js';
import { findDeliveryKeyInText, generateDeliveryKey, generateSalt, hashDeliveryKey } from './escrow.js';
import { createNotification, notificationHistory, notifyBuyerOfMilestone, type NotificationType } from './notifications.js';
import { claimSend } from './jobRuns.js';
import { packReminderMinutes, unpaidOrderMinutes } from './jobSettings.js';
import { nudgeSeller } from './sellerNudges.js';
import { closeOpenPayment, refreshPayment, PaymentRequestError, type PaymentRecord, type PaymentStore } from './payments.js';
import { notifySellersOfStoredOrder, type SaleDetails, type SaleEvent } from './sellers.js';
import { isSupabaseConfigured, supabaseAdmin } from './supabase.js';
import { currencyOf, destinationCountry, formatMoneyText } from '../src/lib/westAfrica.js';

/**
 * The life of an order after checkout: paid and held by DealGuard, delivered, paid out,
 * cancelled, turned down, refunded, reported.
 *
 * Two rules keep the money right:
 *
 * 1. The order changes first, in one locked step in the database (migration
 *    20261222090000_order_flow.sql). Two people pressing at once can never leave it half done.
 * 2. The money then follows the order. What is owed is written on the order before anything
 *    moves, every movement can be repeated without paying twice, and whatever could not be done
 *    now (Anbarr Pay unreachable, server stopped) is finished by the sweep.
 */

/** A refusal the person can act on. */
export class OrderFlowError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'OrderFlowError';
  }
}

/** What each refusal raised by the database means to the person who pressed the button. */
const REFUSALS: Record<string, [status: number, message: string]> = {
  ORDER_NOT_FOUND: [404, 'Order not found'],
  NOT_THE_BUYER: [404, 'Order not found'],
  ALREADY_CANCELLED: [409, 'This order is already cancelled.'],
  IN_DISPUTE: [409, 'A problem was reported on this order. ABU support is looking into it.'],
  ALREADY_DELIVERED: [409, 'This delivery has already been confirmed.'],
  ALREADY_PROCESSED: [
    409,
    'The seller has already prepared your order, so it can no longer be cancelled. ' +
      'If there is a problem when it arrives, report it: DealGuard keeps your payment held until it is resolved.',
  ],
  ALREADY_SENT: [409, 'You have already handed this parcel over, so it can no longer be turned down.'],
  NOTHING_TO_DECLINE: [409, 'There is nothing left to turn down on this order.'],
  PAYMENT_NOT_HELD: [409, 'This order is paid and needs support to cancel. Report a problem and we will sort it out.'],
  ORDER_PAID: [409, 'This order has been paid for.'],
  NOT_PAID: [409, 'This order has not been paid for yet.'],
  NOT_ON_ITS_WAY: [409, 'This parcel is not out for delivery yet.'],
  ORDER_CHANGED: [409, 'This order has just changed. Refresh and try again.'],
  DISPUTE_OPEN: [409, 'This order already has an open report. ABU support is reviewing it.'],
  CANCEL_INSTEAD: [
    409,
    'The seller has not started on this order yet, so you can cancel it. Anything you paid comes straight back.',
  ],
  ALREADY_DECIDED: [409, 'ABU support has already decided on this order. Contact support if something is still wrong.'],
  TOO_LATE: [409, 'This order was delivered more than 14 days ago. Please contact ABU support.'],
  NOT_A_PARCEL: [409, 'A job has no delivery to wait for. Report a problem if something went wrong.'],
  PAY_ON_DELIVERY: [409, 'This order is paid on delivery, so there is nothing to give back. You can turn the parcel down at the door.'],
  ALREADY_RELEASED: [409, 'The seller has already been paid for this order. Report a problem and ABU support will look into it.'],
  NOT_HELD: [409, 'DealGuard is not holding a payment for this order, so there is nothing to give back here.'],
  PART_DELIVERED: [
    409,
    'Part of this order has already been handed over. Report a problem and ABU support will sort out the rest.',
  ],
  TOO_SOON: [409, 'Your parcel may still be on its way. Your order shows from when you can ask for your money back.'],
};

export function refusal(code: string): OrderFlowError {
  const [status, message] = REFUSALS[code] ?? REFUSALS.ORDER_CHANGED;
  return new OrderFlowError(status, code, message);
}

/** Runs one locked step. A known refusal comes back in words; anything else is a failure. */
export async function orderStep<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabaseAdmin.rpc(name, args);
  if (!error) return data as T;
  if (REFUSALS[error.message]) throw refusal(error.message);
  throw new Error(`${name}: ${error.message}`);
}

export interface FlowOrder {
  id: string;
  kind: 'goods' | 'service';
  buyer_id: string | null;
  tracking_number: string;
  destination_id: string | null;
  order_status: string;
  payment_method: string | null;
  payment_status: string | null;
  subtotal_sle: number | string;
  total_sle: number | string;
  refunded_amount: number | string;
  refund_due: boolean;
  escrow_hold_id: string | null;
  escrow_status: string | null;
  delivery_key_hash: string | null;
  delivery_key_salt: string | null;
  delivery_key_used_at: string | null;
  created_at: string;
  escrow_held_at: string | null;
  dispatched_at: string | null;
}

const ORDER_COLUMNS =
  'id, kind, buyer_id, tracking_number, destination_id, order_status, payment_method, payment_status, subtotal_sle, ' +
  'total_sle, refunded_amount, refund_due, escrow_hold_id, escrow_status, delivery_key_hash, delivery_key_salt, ' +
  'delivery_key_used_at, created_at, escrow_held_at, dispatched_at';

export async function loadFlowOrder(orderId: string): Promise<FlowOrder | null> {
  const { data, error } = await supabaseAdmin.from('orders').select(ORDER_COLUMNS).eq('id', orderId).maybeSingle();
  if (error) throw new Error(`Could not load the order: ${error.message}`);
  return (data as unknown as FlowOrder | null) ?? null;
}

export const isDelivered = (status: string) => status === 'delivered' || status === 'completed';
const isClosed = (status: string) => status === 'cancelled' || status === 'refunded';
const reasonOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Money on this order that DealGuard is holding at Anbarr Pay. */
export function isHeld(order: Pick<FlowOrder, 'escrow_status' | 'escrow_hold_id'>): boolean {
  return order.escrow_status === 'held' && isAnbarrHold(order.escrow_hold_id);
}

const amountText = (order: Pick<FlowOrder, 'destination_id'>, amount: number) =>
  formatMoneyText(Math.round(amount * 100) / 100, currencyOf(destinationCountry(order.destination_id)));

export interface OrderActor {
  id?: string | null;
  role?: string | null;
}

/** Who says the parcel arrived. A seller only counts here with the buyer's delivery key. */
export type Confirmer = 'customer' | 'rider' | 'merchant';

/** What happened to an artisan's job, for server/serviceJobs.ts to tell the customer and the artisan. */
export type JobEvent = SaleEvent | 'declined' | 'refunded' | 'unpaid';

export interface OrderFlowDeps {
  gateway: AnbarrClient | null;
  payments: PaymentStore;
  /**
   * The "order confirmed" email; an online order gets it once its money has arrived, with the
   * buyer's delivery key in it.
   */
  sendReceipt?: (orderId: string, extras?: { deliveryKey?: string }) => Promise<unknown>;
  /** The "new order" email to the sellers; for an online order, only once its money has arrived. */
  emailSellers?: (orderId: string, sales: Awaited<ReturnType<typeof notifySellersOfStoredOrder>>) => Promise<unknown>;
  /** The "an order is waiting" email to a seller who has not packed it, with each nudge. */
  emailPackReminder?: (sale: PackReminderSale) => Promise<unknown>;
  /** How long an online order for goods waits for its money, in minutes (ABU_UNPAID_ORDER_MINUTES). */
  unpaidGoodsMinutes?: number;
  /** When an unpacked paid order's sellers are nudged, in minutes after it was paid (ABU_PACK_REMINDER_MINUTES). */
  packReminderMinutes?: number[];
  /** Marks one message as sent before it goes; false when it already went (server/jobRuns.ts). */
  claimSend?: (job: string, key: string) => Promise<boolean>;
  /** The "delivered" email. */
  sendDelivered?: (orderId: string) => Promise<unknown>;
  tellJob?: (event: JobEvent, order: FlowOrder, details: SaleDetails) => Promise<unknown>;
  now?: () => number;
  /** The delivery time promised for a destination, e.g. "48–72 hrs": a refund for a late parcel waits for it. */
  transitTimeOf?: (destinationId: string | null) => string | undefined;
}

/** One seller nudged about an order they have not packed. */
export interface PackReminderSale {
  seller: Awaited<ReturnType<typeof notifySellersOfStoredOrder>>[number]['seller'];
  lines: Awaited<ReturnType<typeof notifySellersOfStoredOrder>>[number]['lines'];
  trackingNumber: string;
  orderId: string;
  /** 1 for the first nudge. */
  reminderNumber: number;
  totalReminders: number;
  /** DealGuard holds the payment (an online order); false for Pay on Delivery. */
  held: boolean;
}

export interface CancelResult {
  /** `pending`: the money is on its way back and the sweep keeps at it. */
  refund: 'none' | 'returned' | 'pending';
  amountSLE: number;
  paymentMethod: string;
}

export interface SweepSummary {
  released: number;
  refunded: number;
  secured: number;
  expired: number;
  reminded: number;
  failed: number;
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const MINUTE_MS = 60 * 1000;
/**
 * How long an order chosen to be paid online waits for its money before it is cancelled and its
 * items go back on sale. Goods: ABU_UNPAID_ORDER_MINUTES (45 minutes unless set). A job keeps the
 * artisan's week, as before.
 */
const UNPAID_SERVICE_MS = 7 * DAY_MS;
/** An unpaid order is left alone while its payment had news this recently: the buyer may be paying. */
const PAYING_NOW_MS = 10 * MINUTE_MS;
/**
 * An order nobody has packed: each of its sellers is nudged at these times after it was paid
 * (ABU_PACK_REMINDER_MINUTES; 30 minutes, 90 minutes and a day unless set). With the last nudge the
 * buyer is told they can cancel. A nudge that is late (the schedule was off) never follows the one
 * before it sooner than the gap between them. After REMINDER_UNTIL_MS an unpacked order is a
 * matter for the buyer or support, not for reminders.
 */
const REMINDER_UNTIL_MS = 14 * DAY_MS;
const SALE_REMINDER = 'sale_reminder';
/** A server that claimed a refund and then stopped gives it up after this long. */
const REFUND_CLAIM_MS = 2 * 60 * 1000;
/** An open payment is asked about by the sweep only when no news has come for this long. */
const QUIET_PAYMENT_MS = 2 * 60 * 1000;
/** The sweep starts nothing new after this long: a host may stop it, and the next run carries on. */
const SWEEP_BUDGET_MS = 40 * 1000;

/** "45 minutes", "an hour", "a day": how long a wait was, for a message. */
function waitText(ms: number): string {
  const minutes = Math.round(ms / MINUTE_MS);
  if (minutes % (24 * 60) === 0) return minutes === 24 * 60 ? 'a day' : `${minutes / (24 * 60)} days`;
  if (minutes % 60 === 0) return minutes === 60 ? 'an hour' : `${minutes / 60} hours`;
  return `${minutes} minutes`;
}

export function createOrderFlow(deps: OrderFlowDeps) {
  const { gateway, payments } = deps;
  const now = deps.now ?? Date.now;
  const iso = (ms: number) => new Date(ms).toISOString();
  const unpaidMs = { goods: (deps.unpaidGoodsMinutes ?? unpaidOrderMinutes()) * MINUTE_MS, service: UNPAID_SERVICE_MS };
  const reminderMs = (deps.packReminderMinutes?.length ? deps.packReminderMinutes : packReminderMinutes()).map(
    (minutes) => minutes * MINUTE_MS,
  );
  const claim = deps.claimSend ?? claimSend;

  /** Nothing that only informs people may undo or hide what has already happened to the order. */
  async function quietly(label: string, work: Promise<unknown> | undefined): Promise<void> {
    try {
      await work;
    } catch (err) {
      console.error(`[orders] ${label} failed:`, reasonOf(err));
    }
  }

  function tellBuyer(order: FlowOrder, type: NotificationType, title: string, body: string): Promise<unknown> {
    if (!order.buyer_id) return Promise.resolve(null);
    return createNotification(order.buyer_id, type, title, body, {
      link: `/order/${order.id}`,
      entityType: 'order',
      entityId: order.id,
    });
  }

  /** The history of held money. The order row is the truth, so a failed note stops nothing. */
  async function audit(
    order: FlowOrder,
    eventType: 'hold' | 'release' | 'refund' | 'auto_release',
    actor: OrderActor,
    amount: number,
    metadata: Record<string, unknown> = {},
  ): Promise<void> {
    const { error } = await supabaseAdmin.from('escrow_audit_log').insert({
      event_type: eventType,
      order_id: order.id,
      hold_id: order.escrow_hold_id,
      amount,
      actor_id: actor.id || null,
      actor_role: actor.role || 'system',
      metadata: { provider: 'anbarr_pay', ...metadata },
    });
    if (error) console.error('[dealguard] could not write the money history:', error.message);
  }

  /** Writes down that money must go back. `payBack` moves it. */
  async function oweBack(order: FlowOrder, amounts: Record<string, number>): Promise<void> {
    const { error } = await supabaseAdmin
      .from('orders')
      .update({ ...amounts, refund_due: true, refund_started_at: null, updated_at: iso(now()) })
      .eq('id', order.id);
    if (error) throw new Error(`Could not record the refund: ${error.message}`);
  }

  /**
   * The payment is in and Anbarr Pay is holding it. Records the hold, gives the buyer their
   * delivery key and tells the seller to pack. It does this once per order however often it is
   * called, and throws when it could not be recorded, so that a webhook is delivered again.
   */
  async function secure(record: PaymentRecord): Promise<void> {
    if (!isSupabaseConfigured()) return;
    const key = generateDeliveryKey();
    const salt = generateSalt();
    const { data, error } = await supabaseAdmin
      .from('orders')
      .update({
        escrow_hold_id: anbarrHoldId(record.checkoutId),
        escrow_status: 'held',
        escrow_held_at: iso(now()),
        delivery_key_hash: hashDeliveryKey(key, salt),
        delivery_key_salt: salt,
        updated_at: iso(now()),
      })
      .eq('id', record.orderId)
      .is('escrow_hold_id', null)
      .select(ORDER_COLUMNS);
    if (error) throw new Error(`Could not record the payment being held: ${error.message}`);
    const order = (data as unknown as FlowOrder[] | null)?.[0];
    if (!order) return; // already secured by an earlier delivery of the same news

    const paid = record.amountMinor / 100;
    const total = Number(order.total_sle);
    await audit(order, 'hold', {}, paid);
    if (isClosed(order.order_status)) {
      // Paid in the same moment as the order was cancelled: all of it goes back.
      await oweBack(order, { total_sle: Math.max(total, paid), refunded_amount: Math.max(total, paid) });
      await payBack(order.id);
      return;
    }
    if (paid > total) {
      // A seller turned down their part while the buyer was paying the old total.
      const extra = Math.round((paid - total) * 100) / 100;
      await oweBack(order, {
        subtotal_sle: Number(order.subtotal_sle) + extra,
        total_sle: paid,
        refunded_amount: extra,
        declined_amount: extra,
      });
      await payBack(order.id);
    } else if (paid < total && order.kind === 'service') {
      // The artisan raised the price just as the customer paid the earlier one.
      await orderStep('job_price_is_what_was_paid', { p_order_id: order.id, p_paid: paid });
    }

    if (order.kind === 'service') {
      await quietly('telling the artisan', deps.tellJob?.('paid', order, { amountSLE: Math.min(paid, total) }));
    } else {
      // This is the first the seller hears of an online order: until now it was only a basket.
      await quietly(
        'telling the seller',
        notifySellersOfStoredOrder('paid', order.id).then((sales) => deps.emailSellers?.(order.id, sales)),
      );
      await quietly('telling the buyer', sendDeliveryKey(order, key, `We received ${amountText(order, paid)} for`));
    }
    await quietly(
      'the paid-order receipt',
      deps.sendReceipt?.(order.id, order.kind === 'service' ? undefined : { deliveryKey: key }),
    );
  }

  /** The buyer's key travels only in this message; the order keeps no readable copy. */
  function sendDeliveryKey(order: FlowOrder, key: string, opening: string): Promise<unknown> {
    return tellBuyer(
      order,
      'payment_secured',
      'Payment received',
      `${opening} order ${order.tracking_number}. DealGuard is holding your payment until your order arrives. ` +
        `Your delivery key is: ${key}. Keep it safe and give it to the rider or seller only when you have your parcel.`,
    );
  }

  /**
   * Asks Anbarr Pay about the order's payment and secures the money if it has arrived. It is also
   * the repair for an order that was paid while the database was failing: marked paid, but with
   * nothing recorded as held, so no seller could ever be paid for it.
   */
  async function settle(orderId: string, staleAfterMs?: number): Promise<PaymentRecord | null> {
    const { record, changed } = await refreshPayment(orderId, {
      store: payments,
      gateway,
      now: () => new Date(now()),
      staleAfterMs,
    });
    if (record?.status !== 'paid') return record;
    if (!changed && isSupabaseConfigured()) {
      const order = await loadFlowOrder(orderId);
      if (!order || order.escrow_hold_id || !gateway) return record;
      // Only money Anbarr Pay is really holding for this order counts as held.
      const checkout = await gateway.getCheckout(record.checkoutId);
      if (!checkout.escrow || checkout.escrow_status !== 'held') return record;
    }
    await secure(record);
    return record;
  }

  /** What Anbarr Pay has already given back on a held payment, in the order's money. */
  async function refundedSoFar(holdId: string): Promise<number> {
    if (!gateway) throw new Error('Anbarr Pay is not configured, so this payment cannot be moved yet');
    return ((await gateway.getCheckout(checkoutIdFromHold(holdId))).refunded_minor ?? 0) / 100;
  }

  /** Makes sure the buyer has had `target` back in total, and says how much that now is. Safe to repeat. */
  async function refundTo(holdId: string, target: number): Promise<number> {
    const back = await refundedSoFar(holdId);
    if (back >= target) return back;
    const targetMinor = toMinorUnits(target);
    const after = await gateway!.refundCheckout(checkoutIdFromHold(holdId), targetMinor - toMinorUnits(back), targetMinor);
    return (after.refunded_minor ?? targetMinor) / 100;
  }

  /**
   * Returns what the order says is owed to the buyer. `pending` means it could not be finished
   * now; the sweep keeps at it. One server at a time works on an order's refund.
   */
  async function payBack(orderId: string): Promise<'none' | 'returned' | 'pending'> {
    const due = () =>
      supabaseAdmin.from('orders').update({ refund_started_at: iso(now()) }).eq('id', orderId).eq('refund_due', true);
    let claimed = await due().is('refund_started_at', null).select(ORDER_COLUMNS);
    if (!claimed.error && !claimed.data?.length) {
      claimed = await due().lt('refund_started_at', iso(now() - REFUND_CLAIM_MS)).select(ORDER_COLUMNS);
    }
    if (claimed.error) {
      console.error('[dealguard] could not start a refund:', claimed.error.message);
      return 'pending';
    }
    const order = (claimed.data as unknown as FlowOrder[] | null)?.[0];
    if (!order) {
      const current = await loadFlowOrder(orderId).catch(() => null);
      return current && !current.refund_due ? 'none' : 'pending';
    }

    const target = Number(order.refunded_amount);
    const whole = target >= Number(order.total_sle);
    const letGo = () => supabaseAdmin.from('orders').update({ refund_started_at: null }).eq('id', orderId);
    try {
      if (!isAnbarrHold(order.escrow_hold_id)) throw new Error('no money is held for this order');
      await refundTo(order.escrow_hold_id!, target);
      const { data: done, error } = await supabaseAdmin
        .from('orders')
        .update({
          refund_due: false,
          refund_started_at: null,
          updated_at: iso(now()),
          ...(whole ? { escrow_status: 'refunded', payment_status: 'refunded' } : {}),
        })
        .eq('id', orderId)
        .eq('refunded_amount', order.refunded_amount)
        .select('id');
      if (error) throw new Error(error.message);
      if (!done?.length) {
        // More became owed while this was on its way: do the rest now.
        await letGo();
        return payBack(orderId);
      }
    } catch (err) {
      console.error('[dealguard] refund not finished; it stays due:', orderId, reasonOf(err));
      await letGo();
      return 'pending';
    }
    await audit(order, 'refund', {}, target);
    if (order.kind === 'service') {
      await quietly('telling the customer', deps.tellJob?.('refunded', order, { amountSLE: target }));
    } else {
      await quietly(
        'telling the buyer',
        tellBuyer(
          order,
          'order_refunded',
          'Your money is back',
          order.payment_method === 'anbarr'
            ? `${amountText(order, target)} from order ${order.tracking_number} is back in your Anbarr Pay wallet.`
            : `${amountText(order, target)} from order ${order.tracking_number} is on its way back to the number you paid with.`,
        ),
      );
    }
    return 'returned';
  }

  /** The delivery is settled: the money DealGuard holds becomes the sellers'. Safe to repeat. */
  async function release(
    orderId: string,
    actor: OrderActor,
    eventType: 'release' | 'auto_release' = 'release',
  ): Promise<'none' | 'released' | 'release_pending'> {
    if (!isSupabaseConfigured()) return 'none';
    let order: FlowOrder | null;
    try {
      order = await loadFlowOrder(orderId);
      if (order?.payment_status === 'paid' && !order.escrow_hold_id && isOnlineMethod(order.payment_method)) {
        await settle(orderId);
        order = await loadFlowOrder(orderId);
      }
      if (!order || !isHeld(order) || !isDelivered(order.order_status)) return 'none';
      // What a seller turned down goes back to the buyer before the rest is paid out.
      if (order.refund_due && (await payBack(orderId)) === 'pending') return 'release_pending';
      if (!gateway) throw new Error('Anbarr Pay is not configured');
      const checkout = await gateway.releaseCheckout(checkoutIdFromHold(order.escrow_hold_id!));
      // Staff may have given some back in Anbarr Pay itself; sellers are credited with what is left.
      const back = (checkout.refunded_minor ?? 0) / 100;
      const { data, error } = await supabaseAdmin
        .from('orders')
        .update({
          escrow_status: 'released',
          updated_at: iso(now()),
          ...(back > Number(order.refunded_amount) ? { refunded_amount: back } : {}),
        })
        .eq('id', orderId)
        .eq('escrow_status', 'held')
        .select('id');
      if (error) throw new Error(error.message);
      if (!data?.length) return 'none'; // another server has just finished the same release
    } catch (err) {
      // The delivery stands; the sweep pays the seller as soon as it can.
      console.error('[dealguard] release not finished; still held:', orderId, reasonOf(err));
      return 'release_pending';
    }
    await audit(order, eventType, actor, Number(order.total_sle) - Number(order.refunded_amount));
    await tellSellersPaid(order);
    return 'released';
  }

  /** Each seller reads what reached their wallet: exactly what the database has just credited. */
  async function tellSellersPaid(order: FlowOrder): Promise<void> {
    const { data, error } = await supabaseAdmin
      .from('seller_wallet_credits')
      .select('seller_id, amount_sle')
      .eq('order_id', order.id);
    if (error) {
      console.error('[dealguard] could not read the wallet credits:', error.message);
      return;
    }
    for (const credit of (data || []) as Array<{ seller_id: string; amount_sle: number | string }>) {
      const details: SaleDetails = { onlySellers: [credit.seller_id], amountSLE: Number(credit.amount_sle) };
      await quietly(
        'telling the seller they were paid',
        order.kind === 'service' ? deps.tellJob?.('released', order, details) : notifySellersOfStoredOrder('released', order.id, details),
      );
    }
  }

  /**
   * The parcel changed hands. The buyer's own word, or their delivery key given to whoever
   * brought it, settles it and pays the seller. Without either, the money waits for the buyer's
   * three days.
   */
  async function confirmDelivery(
    orderId: string,
    input: { by: Confirmer; actorId?: string | null; usedKey?: boolean },
  ): Promise<{ orderStatus: string; complete: boolean; confirmedBy: Confirmer; escrow: string }> {
    const usedKey = Boolean(input.usedKey);
    if (input.by === 'customer') {
      const mine = await loadFlowOrder(orderId);
      if (!mine || !input.actorId || mine.buyer_id !== input.actorId) throw refusal('ORDER_NOT_FOUND');
    }
    const result = await orderStep<{ complete: boolean; orderStatus: string; first: boolean }>('confirm_delivery', {
      p_order_id: orderId,
      p_confirmed_by: input.by,
      p_actor_id: input.actorId ?? null,
      p_used_key: usedKey,
      p_message: usedKey
        ? "Handed over with the buyer's delivery key"
        : input.by === 'customer'
          ? 'Delivery confirmed by the buyer'
          : 'Handover confirmed by the rider',
    });
    const order = await loadFlowOrder(orderId);
    if (order && result.first) {
      if (order.kind === 'service') {
        await quietly('telling the artisan', deps.tellJob?.('delivered', order, {}));
      } else if (result.complete) {
        await quietly('telling the buyer', notifyBuyerOfMilestone(orderId, 'delivered', { buyerId: order.buyer_id }));
        await quietly('telling the seller', notifySellersOfStoredOrder('delivered', orderId));
        if (deps.sendDelivered) afterReply(deps.sendDelivered(orderId), 'buyer delivery email');
      } else {
        await quietly(
          'telling the buyer',
          tellBuyer(
            order,
            'order_in_transit',
            'Part of your order has arrived',
            `The rest of order ${order.tracking_number} is still coming from another seller.` +
              (isHeld(order) ? ' DealGuard keeps your payment held until you have everything.' : ''),
          ),
        );
      }
    }
    const settled = result.complete && (usedKey || input.by === 'customer');
    const escrow = settled
      ? await release(orderId, { id: input.actorId, role: input.by === 'customer' ? 'buyer' : input.by })
      : 'none';
    return { orderStatus: result.orderStatus, complete: result.complete, confirmedBy: input.by, escrow };
  }

  /**
   * Closes whatever payment is open, so that nobody can pay the old amount. False when the buyer
   * has just paid: that money is now secured. Throws when Anbarr Pay cannot say.
   */
  async function stopPayment(orderId: string): Promise<boolean> {
    const latest = await payments.latest(orderId);
    if (!latest) return true;
    try {
      await closeOpenPayment(latest, { store: payments, gateway, now: () => new Date(now()) });
    } catch (err) {
      if (!(err instanceof PaymentRequestError && err.code === 'ALREADY_PAID')) throw err;
      await settle(orderId, 0);
      return false;
    }
    return latest.status !== 'paid';
  }

  /** Closes a payment still open on an order that no longer wants it. */
  async function closePayment(orderId: string): Promise<void> {
    try {
      // One made a moment ago finds the order cancelled when it is secured, and goes back.
      await stopPayment(orderId);
    } catch (err) {
      console.error('[orders] a payment is still open on a closed order; the sweep will look again:', orderId, reasonOf(err));
    }
  }

  /** The sellers still due to send something, and what each is sending. */
  async function activeLines(orderId: string): Promise<Array<{ store_id: string | null; title: string; quantity: number; fulfillment_status: string }>> {
    const { data, error } = await supabaseAdmin
      .from('order_items')
      .select('store_id, title, quantity, fulfillment_status')
      .eq('order_id', orderId);
    if (error) throw new Error(`Could not load the order: ${error.message}`);
    return ((data || []) as Array<{ store_id: string | null; title: string; quantity: number; fulfillment_status: string }>).filter(
      (line) => line.fulfillment_status !== 'cancelled',
    );
  }
  const sellersOf = (lines: Array<{ store_id: string | null }>) =>
    [...new Set(lines.map((line) => line.store_id).filter((id): id is string => Boolean(id)))];

  /** A paid order whose money was never recorded as held is put right before it is decided on. */
  async function repairHold(order: FlowOrder): Promise<void> {
    if (order.payment_status === 'paid' && !order.escrow_hold_id && isOnlineMethod(order.payment_method)) await settle(order.id);
  }

  /** The buyer cancels, which they may do until a seller has started on the order. */
  async function cancelOrder(orderId: string, buyerId: string): Promise<CancelResult> {
    const order = await loadFlowOrder(orderId);
    if (!order || order.buyer_id !== buyerId) throw refusal('ORDER_NOT_FOUND');
    await repairHold(order);
    const lines = await activeLines(orderId);
    const result = await orderStep<{ refundDue: boolean; amount: number }>('cancel_order', {
      p_order_id: orderId,
      p_actor_id: buyerId,
      p_cancelled_by: 'buyer',
      p_reason: '',
      p_message: 'Cancelled by the buyer',
    });
    const amount = Number(result.amount) || 0;
    const refund = result.refundDue ? await payBack(orderId) : 'none';
    if (!result.refundDue) await closePayment(orderId);
    if (order.kind === 'service') {
      await quietly('telling the artisan', deps.tellJob?.('cancelled', order, { amountSLE: amount }));
    } else {
      await quietly(
        'telling the buyer',
        tellBuyer(
          order,
          'order_cancelled',
          'Order cancelled',
          `You cancelled order ${order.tracking_number}. ` +
            (result.refundDue ? `Your ${amountText(order, amount)} is going back to you.` : 'Nothing was charged.'),
        ),
      );
      // An online order nobody paid for was never announced to its sellers.
      if (order.payment_method === 'cash' || result.refundDue) {
        await quietly('telling the seller', notifySellersOfStoredOrder('cancelled', orderId, { onlySellers: sellersOf(lines) }));
      }
    }
    return { refund, amountSLE: amount, paymentMethod: order.payment_method || 'cash' };
  }

  /**
   * The parcel has not arrived and its promised delivery time is over: the buyer takes back everything
   * DealGuard holds, the order closes, its stock goes back on sale and the sellers are told not to
   * hand it over. Refused once the delivery key was given, once any part arrived, once the sellers
   * were paid, while a report is open, and for Pay on Delivery. Pressing it twice gives the same
   * refund, never a second one.
   */
  async function refundUndelivered(orderId: string, buyerId: string): Promise<CancelResult> {
    const order = await loadFlowOrder(orderId);
    if (!order || order.buyer_id !== buyerId) throw refusal('ORDER_NOT_FOUND');
    const paymentMethod = order.payment_method || 'cash';
    const again = async (): Promise<CancelResult | null> => {
      const current = await supabaseAdmin
        .from('orders')
        .select('order_status, cancel_reason, refund_due, refunded_amount')
        .eq('id', orderId)
        .maybeSingle();
      const row = current.data as { order_status: string; cancel_reason: string | null; refund_due: boolean; refunded_amount: number | string } | null;
      if (!row || row.order_status !== 'cancelled' || row.cancel_reason !== 'not_delivered') return null;
      const refund = row.refund_due ? await payBack(orderId) : 'returned';
      return { refund: refund === 'none' ? 'returned' : refund, amountSLE: Number(row.refunded_amount) || 0, paymentMethod };
    };
    const earlier = await again();
    if (earlier) return earlier;

    const lines = await activeLines(orderId);
    const heldAt = order.escrow_held_at || order.created_at;
    let waitMinutes = buyerRefundWaitMinutes(deps.transitTimeOf?.(order.destination_id));
    const opensAt = buyerRefundOpensAt(
      {
        kind: order.kind,
        paymentMethod: order.payment_method,
        orderStatus: order.order_status,
        escrowStatus: order.escrow_status,
        escrowHoldId: order.escrow_hold_id,
        heldAt,
        dispatchedAt: order.dispatched_at,
        deliveryKeyUsedAt: order.delivery_key_used_at,
        partDelivered: lines.some((line) => line.fulfillment_status === 'delivered'),
      },
      waitMinutes,
    );
    // No time at all means it may not be refunded; the database step below says why.
    if (opensAt) {
      if (Date.parse(opensAt) > now()) throw refusal('TOO_SOON');
      // The step counts from the payment, so the time before the parcel left is part of its wait.
      waitMinutes = Math.floor((Date.parse(opensAt) - Date.parse(heldAt)) / MINUTE_MS);
    }
    let result: { amount: number };
    try {
      result = await orderStep<{ amount: number }>('refund_undelivered_order', {
        p_order_id: orderId,
        p_buyer_id: buyerId,
        p_wait_minutes: waitMinutes,
        p_message: 'Not delivered in time: the buyer took their money back',
      });
    } catch (err) {
      // The same request from another tap or screen got there first.
      if (err instanceof OrderFlowError && err.code === 'ALREADY_CANCELLED') {
        const done = await again();
        if (done) return done;
      }
      throw err;
    }
    const amount = Number(result.amount) || 0;
    const refund = await payBack(orderId);
    await quietly(
      'telling the seller',
      notifySellersOfStoredOrder('not_delivered', orderId, { onlySellers: sellersOf(lines) }),
    );
    await quietly(
      'telling the buyer',
      tellBuyer(
        order,
        'order_cancelled',
        'Order cancelled',
        `Order ${order.tracking_number} had not arrived, so you took your money back. ` +
          `Your ${amountText(order, amount)} is going back to you. If a rider still brings it, please turn it down.`,
      ),
    );
    return { refund, amountSLE: amount, paymentMethod };
  }

  /** Nobody paid for this order in time: it is closed and its items go back on sale. */
  async function expireUnpaid(orderId: string): Promise<boolean> {
    const order = await loadFlowOrder(orderId);
    if (!order) return false;
    // Here the payment closes first. If the buyer is paying right now, or Anbarr Pay cannot say,
    // the order is left alone and looked at again next time.
    const latest = await payments.latest(orderId);
    if (latest) {
      if (now() - Date.parse(latest.updatedAt) < PAYING_NOW_MS) return false;
      try {
        if (!(await stopPayment(orderId))) return false;
      } catch {
        return false;
      }
    }
    try {
      await orderStep('cancel_order', {
        p_order_id: orderId,
        p_actor_id: null,
        p_cancelled_by: 'system',
        p_reason: 'unpaid',
        p_message: 'Not paid in time',
      });
    } catch (err) {
      if (err instanceof OrderFlowError) return false; // paid, packed or cancelled a moment ago
      throw err;
    }
    if (order.kind === 'service') {
      await quietly('telling the artisan', deps.tellJob?.('unpaid', order, {}));
    } else {
      await quietly(
        'telling the buyer',
        tellBuyer(
          order,
          'order_cancelled',
          'Order cancelled',
          `Order ${order.tracking_number} was not paid for within ${waitText(unpaidMs.goods)}, so we cancelled it. ` +
            'Nothing was charged. You can order again any time.',
        ),
      );
      // Its sellers were never told about it, so there is nothing to take back.
    }
    return true;
  }

  /** A seller cannot send what was ordered. The buyer gets that part back straight away. */
  async function declineOrder(
    orderId: string,
    sellerIds: string[],
    actor: OrderActor,
    input: { reason: string; outOfStock?: boolean },
  ): Promise<CancelResult & { orderCancelled: boolean }> {
    const order = await loadFlowOrder(orderId);
    const lines = order ? await activeLines(orderId) : [];
    const mine = lines.filter((line) => line.store_id && sellerIds.includes(line.store_id));
    if (!order || !mine.length) throw new OrderFlowError(404, 'ORDER_NOT_FOUND', 'That order does not contain anything you sold');
    await repairHold(order);
    const result = await orderStep<{ orderCancelled: boolean; refundDue: boolean; amount: number }>('decline_order_lines', {
      p_order_id: orderId,
      p_seller_ids: sellerIds,
      p_actor_id: actor.id ?? null,
      p_reason: input.reason,
      p_message: `The seller could not send this: ${input.reason}`,
      p_out_of_stock: Boolean(input.outOfStock),
    });
    const amount = Number(result.amount) || 0;
    const refund = result.refundDue ? await payBack(orderId) : 'none';
    // The open payment asks for the old total (or for an order that no longer exists).
    if (!result.refundDue) await closePayment(orderId);
    if (order.kind === 'service') {
      await quietly('telling the customer', deps.tellJob?.('declined', order, { amountSLE: amount, reason: input.reason }));
    } else {
      const items = mine.map((line) => `${line.quantity} × ${line.title}`).join(', ');
      const money = result.refundDue
        ? ` ${amountText(order, amount)} is going back to you.`
        : isOnlineMethod(order.payment_method) && !result.orderCancelled
          ? ' Your order now costs less. Open it to pay for the rest.'
          : '';
      await quietly(
        'telling the buyer',
        tellBuyer(
          order,
          'order_cancelled',
          result.orderCancelled ? 'The seller could not send your order' : 'Part of your order was cancelled',
          `${items}: ${input.reason}${/[.!?]$/.test(input.reason) ? '' : '.'}${money} Order ${order.tracking_number}.`,
        ),
      );
    }
    return { refund, amountSLE: amount, paymentMethod: order.payment_method || 'cash', orderCancelled: result.orderCancelled };
  }

  /** The buyer reports a problem: the money stays where it is until support decides. */
  async function reportProblem(orderId: string, buyerId: string, reason: string): Promise<void> {
    const order = await loadFlowOrder(orderId);
    if (!order || order.buyer_id !== buyerId) throw refusal('ORDER_NOT_FOUND');
    // A report must get through even while Anbarr Pay cannot be reached.
    await quietly('checking the payment', repairHold(order));
    await orderStep('open_dispute', { p_order_id: orderId, p_buyer_id: buyerId, p_reason: reason });
    const held = isHeld((await loadFlowOrder(orderId)) ?? order);
    if (order.kind === 'service') {
      await quietly('telling the artisan', deps.tellJob?.('disputed', order, { reason, held }));
      return;
    }
    await quietly(
      'telling the buyer',
      tellBuyer(
        order,
        'order_disputed',
        'We are looking into it',
        `ABU support has your report about order ${order.tracking_number}.` +
          (held ? ' The seller is not paid until it is settled.' : ' We will contact you and the seller.'),
      ),
    );
    await quietly('telling the seller', notifySellersOfStoredOrder('disputed', orderId, { reason, held }));
  }

  /**
   * Support closes a report. The money moves first: if Anbarr Pay cannot be reached the report
   * stays open and closing it again carries on where it stopped, without paying anyone twice.
   */
  async function closeDispute(
    disputeId: string,
    input: { action: DisputeAction; resolution: string; refundSLE: number | null; outsideAbu: boolean },
    actor: OrderActor,
  ): Promise<{ orderId: string; refundedSLE: number | null; released: boolean; held: boolean; orderStatus: string }> {
    const { data: dispute, error } = await supabaseAdmin
      .from('disputes')
      .select('id, order_id, status, opened_from')
      .eq('id', disputeId)
      .maybeSingle();
    if (error) throw new Error(`Could not load the report: ${error.message}`);
    if (!dispute) throw new OrderFlowError(404, 'DISPUTE_NOT_FOUND', 'Dispute not found');
    if (dispute.status !== 'open') throw new OrderFlowError(409, 'DISPUTE_CLOSED', 'This dispute is already closed');
    let order = await loadFlowOrder(dispute.order_id);
    if (!order) throw new OrderFlowError(404, 'ORDER_NOT_FOUND', 'The disputed order no longer exists');
    if (order.refund_due) {
      if ((await payBack(order.id)) === 'pending') {
        throw new OrderFlowError(503, 'REFUND_PENDING', 'An earlier refund on this order is still on its way. Try again in a few minutes.');
      }
      order = (await loadFlowOrder(order.id)) ?? order;
    }

    const held = isHeld(order);
    const recorded = Number(order.refunded_amount);
    // An earlier try may have returned money and then stopped before the report was closed.
    let refundTotal = held ? Math.max(recorded, await refundedSoFar(order.escrow_hold_id!)) : recorded;
    const stoodAt = await orderStep<string>('order_status_from_lines', { p_order_id: order.id });
    let plan;
    try {
      plan = planDisputeClose(
        input.action,
        {
          stoodAt: dispute.opened_from && isDelivered(dispute.opened_from) ? 'delivered' : stoodAt,
          escrowStatus: order.escrow_status,
          held,
          totalSLE: Number(order.total_sle),
          // Not what an earlier try moved: this decision names the amount for the whole report, and
          // `refundTo` moves only what is still missing from it.
          refundedSLE: recorded,
        },
        { refundSLE: input.refundSLE, outsideAbu: input.outsideAbu },
      );
    } catch (err) {
      throw new OrderFlowError(409, 'DISPUTE_CONFLICT', reasonOf(err));
    }

    const lines = await activeLines(order.id);
    if (plan.refundTotalSLE !== null) refundTotal = await refundTo(order.escrow_hold_id!, plan.refundTotalSLE);
    if (plan.release) await gateway!.releaseCheckout(checkoutIdFromHold(order.escrow_hold_id!));

    const upheld = input.action === 'resolve';
    const moved = refundTotal - recorded;
    const { error: closeError } = await supabaseAdmin.rpc('close_dispute', {
      p_dispute_id: dispute.id,
      p_dispute_status: upheld ? 'resolved' : 'dismissed',
      p_order_status: plan.nextOrderStatus,
      p_escrow_status: plan.nextEscrowStatus,
      p_resolution: input.resolution,
      p_actor_id: actor.id || null,
      p_actor_role: actor.role || 'admin',
      p_escrow_event: moved > 0 ? 'refund' : plan.release ? 'release' : null,
      p_hold_id: order.escrow_hold_id,
      p_notification_title: upheld ? 'Your report was upheld' : 'Your report was closed',
      p_notification_body:
        `ABU support looked into order ${order.tracking_number}.` +
        (moved > 0 ? ` ${amountText(order, moved)} is back with you.` : '') +
        (input.resolution ? ` ${input.resolution}` : ''),
      p_refund_amount: moved > 0 ? refundTotal : null,
    });
    if (closeError) {
      if (closeError.message === 'DISPUTE_ALREADY_CLOSED') {
        throw new OrderFlowError(409, 'DISPUTE_CLOSED', 'This dispute is already closed');
      }
      throw new Error(`Could not close the dispute: ${closeError.message}`);
    }
    const closedText =
      `ABU support closed the report about order ${order.tracking_number}.` +
      (moved > 0 ? ` ${amountText(order, moved)} went back to the buyer.` : ' No money went back to the buyer.') +
      (input.resolution ? ` ${input.resolution}` : '');
    if (order.kind === 'service') {
      await quietly('telling the artisan', deps.tellJob?.('dispute_closed', order, { reason: closedText }));
    } else {
      await quietly(
        'telling the seller',
        notifySellersOfStoredOrder('dispute_closed', order.id, { reason: closedText, onlySellers: sellersOf(lines) }),
      );
    }
    if (plan.release) await tellSellersPaid(order);
    return {
      orderId: order.id,
      refundedSLE: moved > 0 ? moved : null,
      released: plan.release,
      held: held && !plan.nextEscrowStatus,
      orderStatus: plan.nextOrderStatus,
    };
  }

  /**
   * The buyer's delivery key. It is read back from the message that carried it and checked
   * against the order. If that message was never written, a new key is issued: without one the
   * rider could not complete the handover and the seller could not be paid.
   */
  async function deliveryKey(orderId: string, buyerId: string): Promise<{ deliveryKey: string; used: boolean; orderStatus: string }> {
    let order = await loadFlowOrder(orderId);
    if (!order) throw refusal('ORDER_NOT_FOUND');
    if (order.kind === 'service') {
      throw new OrderFlowError(404, 'NO_DELIVERY_KEY', 'A job needs no delivery key. Confirm it yourself when it is done.');
    }
    if (!order.buyer_id || order.buyer_id !== buyerId) {
      throw new OrderFlowError(403, 'NOT_THE_BUYER', 'Only the buyer can view this delivery key');
    }
    if (!order.delivery_key_hash) {
      await repairHold(order);
      order = (await loadFlowOrder(orderId)) ?? order;
    }
    if (!order.delivery_key_hash || !order.delivery_key_salt) {
      throw new OrderFlowError(404, 'NO_DELIVERY_KEY', 'No delivery key has been generated for this order');
    }
    const { data, error } = await supabaseAdmin
      .from('notifications')
      .select('body')
      .eq('user_id', buyerId)
      .eq('type', 'payment_secured')
      .eq('entity_id', orderId)
      .order('created_at', { ascending: false })
      .limit(5);
    if (error) throw new Error(`Could not load the delivery key: ${error.message}`);
    const used = Boolean(order.delivery_key_used_at);
    for (const message of data || []) {
      const found = findDeliveryKeyInText(message.body || '', order.delivery_key_salt, order.delivery_key_hash);
      if (found) return { deliveryKey: found, used, orderStatus: order.order_status };
    }
    if (used || isClosed(order.order_status) || isDelivered(order.order_status)) {
      throw new OrderFlowError(404, 'NO_DELIVERY_KEY', 'This order no longer needs a delivery key');
    }

    const key = generateDeliveryKey();
    const salt = generateSalt();
    const { data: saved, error: saveError } = await supabaseAdmin
      .from('orders')
      .update({ delivery_key_hash: hashDeliveryKey(key, salt), delivery_key_salt: salt })
      .eq('id', orderId)
      .eq('delivery_key_salt', order.delivery_key_salt)
      .select('id');
    if (saveError) throw new Error(`Could not issue a delivery key: ${saveError.message}`);
    if (!saved?.length) return deliveryKey(orderId, buyerId); // issued by another request just now
    await sendDeliveryKey(order, key, 'We have your payment for');
    return { deliveryKey: key, used: false, orderStatus: order.order_status };
  }

  /** Orders matching a filter, oldest first; a failed read is logged and the sweep goes on. */
  async function pick(label: string, query: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<any[]> {
    const { data, error } = await query;
    if (!error) return (data as any[]) || [];
    console.error(`[orders] sweep could not list ${label}:`, error.message);
    return [];
  }

  /**
   * Finishes what was left undone: refunds owed, payments Anbarr Pay never told us about,
   * deliveries that are settled, orders nobody paid for, and paid orders nobody has packed.
   * Safe to run anywhere, any number of times.
   */
  async function sweep(limit = 40): Promise<SweepSummary> {
    const summary: SweepSummary = { released: 0, refunded: 0, secured: 0, expired: 0, reminded: 0, failed: 0 };
    if (!isSupabaseConfigured()) return summary;
    const orders = () => supabaseAdmin.from('orders');
    const t = now();
    const started = Date.now();
    const attempt = async (label: string, id: string, work: () => Promise<void>) => {
      if (Date.now() - started > SWEEP_BUDGET_MS) return;
      try {
        await work();
      } catch (err) {
        summary.failed += 1;
        console.error(`[orders] sweep: ${label}:`, id, reasonOf(err));
      }
    };

    if (gateway) {
      for (const { id } of await pick('refunds', orders().select('id').eq('refund_due', true).order('updated_at').limit(limit))) {
        await attempt('refund', id, async () => {
          const outcome = await payBack(id);
          if (outcome === 'returned') summary.refunded += 1;
          else if (outcome === 'pending') summary.failed += 1;
        });
      }

      const open = await pick(
        'open payments',
        supabaseAdmin
          .from('order_payments')
          .select('order_id')
          .in('status', ['awaiting_payment', 'processing'])
          .lt('updated_at', iso(t - QUIET_PAYMENT_MS))
          .order('updated_at')
          .limit(limit),
      );
      const unheld = await pick(
        'paid orders with nothing held',
        orders().select('id').eq('payment_status', 'paid').neq('payment_method', 'cash').is('escrow_hold_id', null).limit(limit),
      );
      for (const id of new Set([...open.map((row) => row.order_id as string), ...unheld.map((row) => row.id as string)])) {
        await attempt('payment', id, async () => {
          const record = await settle(id, 0);
          if (record?.status === 'paid' && (await loadFlowOrder(id))?.escrow_hold_id) summary.secured += 1;
        });
      }

      const delivered = await pick(
        'deliveries to pay out',
        orders()
          .select('id, order_status, escrow_status, escrow_hold_id, delivered_at, delivery_confirmed_by, delivery_key_used_at')
          .eq('escrow_status', 'held')
          .in('order_status', ['delivered', 'completed'])
          .order('delivered_at')
          .limit(200),
      );
      for (const order of delivered) {
        const buyerConfirmed = order.delivery_confirmed_by === 'customer' || Boolean(order.delivery_key_used_at);
        const decision = autoReleaseDecision(
          {
            orderStatus: order.order_status,
            escrowStatus: order.escrow_status,
            escrowHoldId: order.escrow_hold_id,
            deliveredAt: order.delivered_at,
            buyerConfirmed,
          },
          t,
        );
        if (decision !== 'release') continue;
        await attempt('release', order.id, async () => {
          const outcome = await release(order.id, { role: 'system' }, buyerConfirmed ? 'release' : 'auto_release');
          if (outcome === 'released') summary.released += 1;
          else if (outcome === 'release_pending') summary.failed += 1;
        });
      }
    }

    for (const kind of ['goods', 'service'] as const) {
      const unpaid = await pick(
        'unpaid orders',
        orders()
          .select('id')
          .eq('kind', kind)
          .eq('order_status', 'placed')
          .in('payment_method', [...ONLINE_METHODS])
          .in('payment_status', ['awaiting_payment', 'failed', 'expired', 'cancelled'])
          .lt('created_at', iso(t - unpaidMs[kind]))
          .order('created_at')
          .limit(limit),
      );
      for (const { id } of unpaid) {
        await attempt('unpaid order', id, async () => {
          if (await expireUnpaid(id)) summary.expired += 1;
        });
      }
    }

    const waiting = await pick(
      'orders to pack',
      orders()
        .select(`${ORDER_COLUMNS}, created_at`)
        .eq('kind', 'goods')
        .eq('order_status', 'placed')
        // An order is paid after it was placed, so nothing younger than the first nudge can be due.
        .lt('created_at', iso(t - reminderMs[0]))
        .gt('created_at', iso(t - REMINDER_UNTIL_MS))
        .order('created_at')
        .limit(200),
    );
    for (const order of waiting as Array<FlowOrder & { created_at: string }>) {
      if (!isHeld(order) && order.payment_method !== 'cash') continue; // not paid for yet
      await attempt('reminder', order.id, async () => {
        if (await remindSellers(order, t)) summary.reminded += 1;
      });
    }
    return summary;
  }

  /** When the seller's wait began: the money arriving for an online order, placing it for Pay on Delivery. */
  async function waitingSince(order: FlowOrder & { created_at: string }): Promise<number> {
    const placedAt = Date.parse(order.created_at);
    if (order.payment_method === 'cash') return placedAt;
    const record = await payments.latest(order.id);
    const paidAt = record?.status === 'paid' ? Date.parse(record.updatedAt) : NaN;
    return Number.isFinite(paidAt) ? Math.max(paidAt, placedAt) : placedAt;
  }

  /**
   * Nudges the sellers who have not packed an order, at the times in `reminderMs` after it was paid,
   * in their inbox, by email and through any faster seller channel plugged in. With the last nudge
   * the buyer is told as well, because they can still cancel and have everything back. Each nudge is
   * claimed before it goes, so two sweeps at the same moment send it once.
   */
  async function remindSellers(order: FlowOrder & { created_at: string }, t: number): Promise<boolean> {
    const { data, error } = await supabaseAdmin
      .from('order_items')
      .select('store_id')
      .eq('order_id', order.id)
      .eq('fulfillment_status', 'placed');
    if (error) throw new Error(error.message);
    const since = await waitingSince(order);
    const total = reminderMs.length;
    const nudged = new Map<string, number>();
    let last = false;
    const sales = await notifySellersOfStoredOrder('reminder', order.id, {
      onlySellers: sellersOf((data || []) as Array<{ store_id: string | null }>),
      held: isHeld(order),
      entityType: SALE_REMINDER,
      unless: async (ownerId) => {
        const history = await notificationHistory(ownerId, SALE_REMINDER, order.id);
        const next = history.count;
        if (next >= total) return true;
        if (t - since < reminderMs[next]) return true;
        const gap = next === 0 ? 0 : reminderMs[next] - reminderMs[next - 1];
        if (history.lastAt !== null && t - Date.parse(history.lastAt) < gap) return true;
        if (!(await claim(SALE_REMINDER, `${order.id}:${ownerId}:${next + 1}`))) return true;
        nudged.set(ownerId, next + 1);
        if (next === total - 1) last = true;
        return false;
      },
    });
    for (const { seller, lines } of sales) {
      const number = nudged.get(seller.ownerId);
      if (!number) continue;
      await quietly(
        'emailing the seller',
        deps.emailPackReminder?.({
          seller,
          lines,
          trackingNumber: order.tracking_number,
          orderId: order.id,
          reminderNumber: number,
          totalReminders: total,
          held: isHeld(order),
        }),
      );
      await nudgeSeller({
        kind: 'pack_reminder',
        ownerId: seller.ownerId,
        title: isHeld(order) ? 'A paid order is waiting' : 'An order is waiting',
        body: `Order ${order.tracking_number} is not packed yet. Pack it, or tell the buyer you cannot send it.`,
        link: '/?inbox=1',
        entityId: order.id,
      });
    }
    if (last) {
      await tellBuyer(
        order,
        'system',
        'The seller has not packed your order yet',
        `Order ${order.tracking_number} is still waiting. We have reminded the seller. You can keep waiting, or cancel it` +
          (isHeld(order) ? ' and get your money back.' : '.'),
      );
    }
    return nudged.size > 0;
  }

  return {
    cancelOrder,
    closeDispute,
    confirmDelivery,
    declineOrder,
    deliveryKey,
    expireUnpaid,
    payBack,
    refundUndelivered,
    release,
    reportProblem,
    secure,
    settle,
    stopPayment,
    sweep,
  };
}

export type OrderFlow = ReturnType<typeof createOrderFlow>;
