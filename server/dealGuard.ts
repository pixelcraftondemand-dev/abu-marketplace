/**
 * DealGuard: buyer and seller protection for what is paid through Anbarr Pay.
 *
 * 1. Hold. The payment is an Anbarr Pay escrow checkout: the money is there, but nobody can
 *    spend it. ABU records the hold as `anbarr:<checkout id>` and gives the buyer a delivery key.
 * 2. Release. When the buyer confirms receipt, or the rider enters the buyer's delivery key,
 *    the hold is released and each seller's wallet is credited.
 * 3. Cancel. A buyer may cancel, and is refunded in full, until a seller has started on the
 *    order. A seller who cannot send something turns it down and that part goes straight back.
 * 4. Reports. A problem reported by the buyer freezes the money until support decides: all of it
 *    back, part of it back, or paid to the seller.
 *
 * The steps themselves are in server/orderFlow.ts and the migration it names.
 */

export const ANBARR_HOLD_PREFIX = 'anbarr:';

export function anbarrHoldId(checkoutId: string): string {
  return `${ANBARR_HOLD_PREFIX}${checkoutId}`;
}

export function isAnbarrHold(holdId: string | null | undefined): boolean {
  return String(holdId || '').startsWith(ANBARR_HOLD_PREFIX);
}

export function checkoutIdFromHold(holdId: string): string {
  if (!isAnbarrHold(holdId)) throw new Error(`${holdId} is not an Anbarr Pay hold`);
  return holdId.slice(ANBARR_HOLD_PREFIX.length);
}

/** How long a buyer has to report a problem after a delivery they did not confirm themselves. */
export const AUTO_RELEASE_AFTER_MS = 3 * 24 * 60 * 60 * 1000;

export interface AutoReleaseInput {
  orderStatus: string;
  escrowStatus: string | null;
  escrowHoldId: string | null;
  deliveredAt: string | null;
  /** True when the buyer confirmed receipt or the rider entered the buyer's key. */
  buyerConfirmed: boolean;
}

/**
 * What the sweep does with one order:
 * - `release`: pay the seller now. Either the buyer confirmed (an earlier release failed and
 *   is retried) or the buyer's time to report a problem has passed.
 * - `wait`: delivered, but the buyer may still report a problem.
 * - `skip`: nothing to release here (not held, not ours, not delivered, or reported).
 */
export function autoReleaseDecision(input: AutoReleaseInput, now: number = Date.now()): 'release' | 'wait' | 'skip' {
  if (input.escrowStatus !== 'held' || !isAnbarrHold(input.escrowHoldId)) return 'skip';
  if (!['delivered', 'completed'].includes(input.orderStatus)) return 'skip';
  if (input.buyerConfirmed) return 'release';
  const delivered = input.deliveredAt ? Date.parse(input.deliveredAt) : NaN;
  if (!Number.isFinite(delivered)) return 'wait';
  return now - delivered >= AUTO_RELEASE_AFTER_MS ? 'release' : 'wait';
}

/** How long after paying a buyer waits before they can take their money back themselves. */
export const DEFAULT_BUYER_REFUND_WAIT_MINUTES = 120;
const MAX_BUYER_REFUND_WAIT_MINUTES = 30 * 24 * 60;

/**
 * The wait before a buyer whose parcel has not arrived can refund it themselves, in minutes.
 * One setting, ABU_BUYER_REFUND_AFTER_MINUTES; two hours when it is missing or not a number.
 */
export function buyerRefundWaitMinutes(env: Record<string, string | undefined> = process.env): number {
  const raw = String(env.ABU_BUYER_REFUND_AFTER_MINUTES ?? '').trim();
  if (!/^\d+$/.test(raw)) return DEFAULT_BUYER_REFUND_WAIT_MINUTES;
  return Math.min(Number(raw), MAX_BUYER_REFUND_WAIT_MINUTES);
}

export interface BuyerRefundInput {
  kind?: string | null;
  paymentMethod?: string | null;
  orderStatus: string;
  escrowStatus: string | null;
  escrowHoldId: string | null;
  /** When DealGuard started holding the money (the order's creation for orders from before this was kept). */
  heldAt: string | null;
  deliveryKeyUsedAt: string | null;
  /** True when any part of the order was handed over. */
  partDelivered: boolean;
}

/**
 * When the buyer of an undelivered parcel may take their money back themselves, or null when
 * they may not at all: not paid through DealGuard, already handed over (the key was given or a
 * part arrived), released, reported, or closed. The database checks the same rules again.
 */
export function buyerRefundOpensAt(input: BuyerRefundInput, waitMinutes = buyerRefundWaitMinutes()): string | null {
  if ((input.kind ?? 'goods') !== 'goods') return null;
  if (!input.paymentMethod || input.paymentMethod === 'cash') return null;
  if (input.escrowStatus !== 'held' || !isAnbarrHold(input.escrowHoldId)) return null;
  if (!['placed', 'packed', 'handed_to_rider', 'in_transit'].includes(input.orderStatus)) return null;
  if (input.deliveryKeyUsedAt || input.partDelivered) return null;
  const held = Date.parse(input.heldAt || '');
  if (!Number.isFinite(held)) return null;
  return new Date(held + waitMinutes * 60 * 1000).toISOString();
}
