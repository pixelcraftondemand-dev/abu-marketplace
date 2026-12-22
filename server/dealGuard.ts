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
