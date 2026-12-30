import type { SendLedger } from './jobRuns.js';

/**
 * Hourly: finds parcels that have been with a rider for longer than ABU_STUCK_DELIVERY_HOURS
 * (24 unless set) without being delivered, and tells the admins once per order: an alert in the
 * operations center, and one email listing every parcel newly found in that run.
 */

export const STUCK_DELIVERY = 'stuck_delivery';

export interface StuckParcel {
  orderId: string;
  trackingNumber: string;
  /** When the seller handed it to the rider (ISO). */
  dispatchedAt: string;
  riderName: string | null;
  riderPhone: string | null;
  orderStatus: string;
}

export interface StuckDeliveryDeps {
  hours: number;
  /** Parcels handed to a rider before this time that are still not delivered. */
  parcels(beforeIso: string): Promise<StuckParcel[]>;
  ledger: Pick<SendLedger, 'claim'>;
  /** Opens the alert in the operations center. */
  raise(parcel: StuckParcel, hoursWithRider: number): Promise<unknown>;
  /** Emails the admins about the parcels newly found. */
  emailAdmins(parcels: Array<StuckParcel & { hoursWithRider: number }>): Promise<unknown>;
  now?: () => number;
}

export interface StuckDeliverySummary {
  stuck: number;
  flagged: number;
  failed: number;
}

export async function checkStuckDeliveries(deps: StuckDeliveryDeps): Promise<StuckDeliverySummary> {
  const now = (deps.now ?? Date.now)();
  const summary: StuckDeliverySummary = { stuck: 0, flagged: 0, failed: 0 };
  const before = new Date(now - deps.hours * 60 * 60 * 1000).toISOString();
  const fresh: Array<StuckParcel & { hoursWithRider: number }> = [];
  for (const parcel of await deps.parcels(before)) {
    summary.stuck += 1;
    try {
      if (!(await deps.ledger.claim(STUCK_DELIVERY, parcel.orderId))) continue;
      const hoursWithRider = Math.floor((now - Date.parse(parcel.dispatchedAt)) / (60 * 60 * 1000));
      await deps.raise(parcel, hoursWithRider);
      fresh.push({ ...parcel, hoursWithRider });
      summary.flagged += 1;
    } catch (err) {
      summary.failed += 1;
      console.error(`[deliveries] could not flag ${parcel.orderId}:`, err instanceof Error ? err.message : err);
    }
  }
  if (fresh.length) {
    try {
      await deps.emailAdmins(fresh);
    } catch (err) {
      // The alerts are in the operations center either way.
      console.error('[deliveries] could not email the admins:', err instanceof Error ? err.message : err);
    }
  }
  return summary;
}

/** The operations center's words for one parcel. */
export function stuckParcelAlert(parcel: StuckParcel, hoursWithRider: number) {
  const rider = [parcel.riderName, parcel.riderPhone].filter(Boolean).join(', ');
  return {
    unit: 'deliveries' as const,
    rule: 'delivery-stuck',
    severity: 'medium' as const,
    title: 'A parcel has been with the rider too long',
    detail:
      `Order ${parcel.trackingNumber} was handed to ${rider ? `the rider (${rider})` : 'a rider'} ${hoursWithRider} hours ago ` +
      'and is still not delivered.',
    advice: 'Call the rider and the buyer. If the parcel is lost, cancel the order so the buyer gets their money back.',
    subject: parcel.trackingNumber,
  };
}
