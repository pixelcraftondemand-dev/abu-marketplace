/**
 * DealGuard: buyer and seller protection for orders paid through Anbarr Pay.
 *
 * 1. Hold. A mobile-money payment is made as an Anbarr Pay escrow checkout: the money
 *    reaches the seller's Anbarr wallet but stays on a hold the seller cannot spend.
 *    ABU records the hold as `anbarr:<checkout id>` and gives the buyer a delivery key.
 * 2. Release. When delivery is confirmed (the rider enters the buyer's delivery key, or
 *    the buyer confirms receipt) ABU releases the hold and the seller is paid.
 * 3. Cancel rules. A buyer may cancel, and is refunded in full, only while no seller has
 *    started on the order. Once any seller has packed it, cancelling is refused: a problem
 *    on arrival becomes a dispute, and the money stays held until support decides.
 * 4. Disputes. Support's decision refunds (all or part) or releases through the same hold.
 */

import { toMinorUnits, type AnbarrClient } from './anbarrPay.js';
import type { EscrowProvider } from './escrow.js';

export const ANBARR_HOLD_PREFIX = 'anbarr:';

export function anbarrHoldId(checkoutId: string): string {
  return `${ANBARR_HOLD_PREFIX}${checkoutId}`;
}

export function checkoutIdFromHold(holdId: string): string {
  if (!holdId.startsWith(ANBARR_HOLD_PREFIX)) throw new Error(`${holdId} is not an Anbarr Pay hold`);
  return holdId.slice(ANBARR_HOLD_PREFIX.length);
}

/** The escrow interface the delivery-key and dispute flows already use, backed by Anbarr Pay. */
export class AnbarrEscrowProvider implements EscrowProvider {
  constructor(private readonly gateway: AnbarrClient) {}

  /** Holds are created by the payment itself (server/payments.ts), never on their own. */
  async hold(): Promise<{ holdId: string; success: boolean }> {
    throw new Error('Anbarr Pay holds are created by the payment, not separately');
  }

  async release(holdId: string): Promise<{ transactionId: string; success: boolean }> {
    const checkout = await this.gateway.releaseCheckout(checkoutIdFromHold(holdId));
    return { transactionId: `release-${checkout.id}`, success: checkout.escrow_status === 'released' };
  }

  /** `amount` is in Leones, as the dispute screen enters it; omitted means everything still held. */
  async refund(holdId: string, _reason: string, amount?: number): Promise<{ transactionId: string; success: boolean }> {
    const minor = typeof amount === 'number' && Number.isFinite(amount) && amount > 0 ? toMinorUnits(amount) : undefined;
    const checkout = await this.gateway.refundCheckout(checkoutIdFromHold(holdId), minor);
    return {
      transactionId: `refund-${checkout.id}-${checkout.refunded_minor ?? ''}`,
      success: ['refunded', 'partially_refunded'].includes(checkout.status),
    };
  }
}

export interface CancellationInput {
  orderStatus: string;
  /** Fulfilment stage of each seller's part of the order. */
  itemStatuses: string[];
  paymentMethod: string;
  /** orders.payment_status */
  paymentStatus: string;
  escrowStatus?: string | null;
  escrowHoldId?: string | null;
}

export type CancellationDecision =
  | { allowed: false; code: string; reason: string }
  | {
      allowed: true;
      /** Money is held at Anbarr Pay and goes back to the buyer. */
      refund: boolean;
      /** A payment request is still open and must be closed first. */
      closePayment: boolean;
    };

const STARTED = ['packed', 'dispatched', 'delivered', 'failed'];

/** Whether the buyer may cancel this order now, and what happens to the money if so. */
export function cancellationDecision(input: CancellationInput): CancellationDecision {
  const status = String(input.orderStatus || '');
  if (['cancelled', 'canceled', 'refunded'].includes(status)) {
    return { allowed: false, code: 'ALREADY_CANCELLED', reason: 'This order is already cancelled.' };
  }
  if (['delivered', 'completed'].includes(status)) {
    return {
      allowed: false,
      code: 'ALREADY_DELIVERED',
      reason: 'This order was delivered. If something is wrong, report a problem and DealGuard support will review it.',
    };
  }
  if (status === 'disputed') {
    return { allowed: false, code: 'IN_DISPUTE', reason: 'This order is under review by support.' };
  }
  const started =
    input.itemStatuses.some((s) => STARTED.includes(String(s))) ||
    ['packed', 'handed_to_rider', 'in_transit', 'dispatched'].includes(status);
  if (started) {
    return {
      allowed: false,
      code: 'ALREADY_PROCESSED',
      reason:
        'The seller has already prepared your order, so it can no longer be cancelled. ' +
        'If there is a problem when it arrives, report it: DealGuard keeps your payment held until it is resolved.',
    };
  }
  if (input.paymentStatus === 'processing') {
    return {
      allowed: false,
      code: 'PAYMENT_IN_FLIGHT',
      reason: 'A payment request is still open on your phone. Approve or reject it, or wait for it to expire, then cancel.',
    };
  }
  const held = input.escrowStatus === 'held' && String(input.escrowHoldId || '').startsWith(ANBARR_HOLD_PREFIX);
  if (input.paymentStatus === 'paid' && !held) {
    // Paid but not under DealGuard (an older order, or the hold was already released):
    // money has to come back from the seller, which is a support decision.
    return {
      allowed: false,
      code: 'NEEDS_SUPPORT',
      reason: 'This order is paid and needs support to cancel. Report a problem and we will sort it out.',
    };
  }
  return { allowed: true, refund: held, closePayment: input.paymentStatus === 'awaiting_payment' };
}

/** How long a buyer has to report a problem after a delivery nobody confirmed with the key. */
export const AUTO_RELEASE_AFTER_MS = 3 * 24 * 60 * 60 * 1000;

export interface AutoReleaseInput {
  orderStatus: string;
  escrowStatus: string | null;
  escrowHoldId: string | null;
  deliveredAt: string | null;
  /** True when the buyer confirmed receipt or the rider entered the buyer's key. */
  buyerConfirmed: boolean;
  hasOpenDispute: boolean;
}

/**
 * What the DealGuard sweeper does with one order:
 * - `release`: pay the seller now. Either the buyer confirmed (an earlier release failed and
 *   is retried) or the delivery is older than the report window with no dispute.
 * - `wait`: delivered, but the buyer may still report a problem.
 * - `skip`: nothing to release here (not held, not ours, not delivered, or disputed).
 */
export function autoReleaseDecision(input: AutoReleaseInput, now: number = Date.now()): 'release' | 'wait' | 'skip' {
  if (input.escrowStatus !== 'held') return 'skip';
  if (!input.escrowHoldId || !input.escrowHoldId.startsWith(ANBARR_HOLD_PREFIX)) return 'skip';
  if (input.orderStatus !== 'delivered') return 'skip';
  if (input.hasOpenDispute) return 'skip';
  if (input.buyerConfirmed) return 'release';
  const delivered = input.deliveredAt ? Date.parse(input.deliveredAt) : NaN;
  if (!Number.isFinite(delivered)) return 'wait';
  return now - delivered >= AUTO_RELEASE_AFTER_MS ? 'release' : 'wait';
}
