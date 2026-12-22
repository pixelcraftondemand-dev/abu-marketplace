/**
 * Shipment tracking.
 *
 * Marketplaces converge on the same model here (Shopify's `FulfillmentEvent`, Amazon's
 * shipment events, Jumia's seller statuses): a parcel's journey is a sequence of
 * timestamped milestones, not one mutable status field. That gives three properties worth
 * copying:
 *
 *   1. Stages only move forward. Dispatching before packing is refused, not silently
 *      reordered, so the buyer never sees "with courier" for goods nobody packed.
 *   2. Repeating a stage is a no-op. A double tap on "Hand to courier" returns the current
 *      state instead of appending a duplicate event.
 *   3. Every event records who did it, when, and (at handover) which courier carries it,
 *      which is what makes a later dispute answerable.
 *
 * This module is pure: the routes and the merchant data layer own persistence.
 */

export const FULFILLMENT_STATUSES = ['placed', 'packed', 'dispatched', 'delivered', 'cancelled', 'failed'] as const;

export type FulfillmentStatus = (typeof FULFILLMENT_STATUSES)[number];

/** The stages a parcel passes through, in order. `cancelled` is a terminal side exit. */
export const ORDER_STAGES = ['placed', 'packed', 'dispatched', 'delivered'] as const;

export type OrderStage = (typeof ORDER_STAGES)[number];

/** What a merchant may set from the dashboard. Cancelling is not a merchant action. */
export const MERCHANT_ACTIONS: readonly FulfillmentStatus[] = ['packed', 'dispatched', 'delivered'];

const STAGE_RANK: Record<OrderStage, number> = {
  placed: 0,
  packed: 1,
  dispatched: 2,
  delivered: 3,
};

export const STAGE_LABELS: Record<FulfillmentStatus, string> = {
  placed: 'Order placed',
  packed: 'Packed and ready',
  dispatched: 'Handed to courier',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  failed: 'Delivery attempt failed',
};

export function isFulfillmentStatus(value: unknown): value is FulfillmentStatus {
  return typeof value === 'string' && (FULFILLMENT_STATUSES as readonly string[]).includes(value);
}

/**
 * The order-level lifecycle uses different words for the same journey (`in_transit`,
 * `handed_to_rider`, `confirmed`, `completed`). The tracker reads both vocabularies so an
 * in-transit order is never reported as merely placed. Unknown codes read as the first
 * stage rather than breaking the tracker.
 */
export function normalizeStatus(value: unknown): FulfillmentStatus {
  if (isFulfillmentStatus(value)) return value;
  switch (value) {
    case 'in_transit':
    case 'handed_to_rider':
    case 'out_for_delivery':
      return 'dispatched';
    case 'delivered':
    case 'completed':
      return 'delivered';
    case 'cancelled':
    case 'refunded':
      return 'cancelled';
    default:
      return 'placed';
  }
}

function isOrderStage(status: FulfillmentStatus): status is OrderStage {
  return status !== 'cancelled';
}

export interface AdvanceCheck {
  /** False when the move is not legal from the current stage. */
  allowed: boolean;
  /** False when the parcel is already at the requested stage (an idempotent no-op). */
  changed: boolean;
  error?: string;
}

/**
 * Whether a merchant may move their lines to `next`.
 *
 * Repeating the current stage is allowed but reports `changed: false`, so the caller can
 * skip the write and the buyer-facing event. Skipping a stage is refused with wording the
 * merchant can act on.
 */
export function checkMerchantAdvance(current: FulfillmentStatus, next: unknown): AdvanceCheck {
  if (!isFulfillmentStatus(next) || !MERCHANT_ACTIONS.includes(next)) {
    return { allowed: false, changed: false, error: 'An order can only be marked packed, dispatched or delivered' };
  }
  if (current === 'cancelled') {
    return { allowed: false, changed: false, error: 'This order was cancelled, so it cannot be fulfilled' };
  }
  if (!isOrderStage(current)) {
    return { allowed: false, changed: false, error: 'This order is in an unknown state. Refresh and try again.' };
  }

  const from = STAGE_RANK[current];
  const to = STAGE_RANK[next as OrderStage];

  if (to === from) return { allowed: true, changed: false };
  if (to < from) {
    return {
      allowed: false,
      changed: false,
      error: `This order is already ${STAGE_LABELS[current].toLowerCase()}, so it cannot go back to ${STAGE_LABELS[next].toLowerCase()}`,
    };
  }

  if (next === 'dispatched' && current === 'placed') {
    return { allowed: false, changed: false, error: 'Mark the goods as packed before handing them to a courier' };
  }
  if (next === 'delivered' && current !== 'dispatched') {
    return { allowed: false, changed: false, error: 'A courier must collect the parcel before it can be marked delivered' };
  }

  return { allowed: true, changed: true };
}

/** The one action the dashboard offers next, or null once the parcel is closed. */
export function nextMerchantAction(status: unknown): {
  status: OrderStage;
  action: string;
  description: string;
} | null {
  switch (normalizeStatus(status)) {
    case 'placed':
      return { status: 'packed', action: 'Mark packed', description: 'Goods are boxed and ready for a courier' };
    case 'packed':
      return {
        status: 'dispatched',
        action: 'Hand to courier',
        description: 'Record the courier carrying this parcel and start delivery',
      };
    case 'dispatched':
      return { status: 'delivered', action: 'Mark delivered', description: 'The buyer has received the parcel' };
    default:
      return null;
  }
}

export interface TrackingEventRow {
  status?: string | null;
  at?: string | null;
  actorRole?: string | null;
  message?: string | null;
  storeName?: string | null;
}

export interface TrackingMilestone {
  status: FulfillmentStatus;
  label: string;
  at: string | null;
  message: string | null;
  actorRole: string | null;
  storeName: string | null;
}

export interface TrackingTimeline {
  status: FulfillmentStatus;
  /** Stages the order has completed, in order. */
  completed: OrderStage[];
  next: ReturnType<typeof nextMerchantAction>;
  /** Chronological, one entry per stage occurrence (a multi-store order can dispatch twice). */
  milestones: TrackingMilestone[];
  /** Delivery window estimated from the destination's published transit time. */
  eta: { from: string; to: string } | null;
  updatedAt: string | null;
}

export interface TimelineInput {
  placedAt: string | null | undefined;
  status: unknown;
  events: TrackingEventRow[];
  dispatchedAt?: string | null;
  /** The destination's transit time, e.g. "Same-Day (2–4 hrs)" or "24–48 hrs". */
  transitTime?: string | null;
}

const HOUR = 60 * 60 * 1000;

/**
 * Turns a destination's free-text transit time into an hours range.
 *
 * The location table writes these by hand ("Same-Day (2–4 hrs)", "Next-Day (24 hrs)",
 * "48–72 hrs"), so this reads the first number range and its unit instead of expecting a
 * stricter format. A string it cannot read yields null: a wrong ETA is worse than none.
 */
export function transitHours(transitTime: string | null | undefined): { min: number; max: number } | null {
  if (!transitTime) return null;
  const match = /(\d+)\s*(?:[–—-]\s*(\d+))?\s*(hrs?|hours?|days?)\b/i.exec(transitTime);
  if (!match) return null;
  const min = Number.parseInt(match[1], 10);
  const max = match[2] ? Number.parseInt(match[2], 10) : min;
  const multiplier = /^d/i.test(match[3]) ? 24 : 1;
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
  const low = Math.min(min, max) * multiplier;
  const high = Math.max(min, max) * multiplier;
  return low > 0 ? { min: low, max: high } : null;
}

/** The promised delivery window, counted from dispatch (or from the order when unshipped). */
export function estimateDeliveryWindow(
  transitTime: string | null | undefined,
  from: string | null | undefined,
): { from: string; to: string } | null {
  if (!from) return null;
  const start = Date.parse(from);
  const span = transitHours(transitTime);
  if (!Number.isFinite(start) || !span) return null;
  return {
    from: new Date(start + span.min * HOUR).toISOString(),
    to: new Date(start + span.max * HOUR).toISOString(),
  };
}

function validTime(value: string | null | undefined): number | null {
  if (!value) return null;
  const at = Date.parse(value);
  return Number.isFinite(at) ? at : null;
}

/**
 * Builds the buyer-facing timeline.
 *
 * Milestones come from recorded events, with two synthetic additions so the tracker is
 * never blank: the placement itself, and a dispatch recorded only as `dispatched_at`.
 * Duplicate milestones for the same stage and store collapse to the earliest occurrence.
 */
export function buildTrackingTimeline(input: TimelineInput): TrackingTimeline {
  const status = normalizeStatus(input.status);
  const milestones: Array<TrackingMilestone & { sort: number }> = [];
  const seen = new Set<string>();

  const push = (event: TrackingEventRow & { status: FulfillmentStatus }) => {
    const key = `${event.status}:${event.storeName || ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    const at = validTime(event.at);
    milestones.push({
      status: event.status,
      label: STAGE_LABELS[event.status],
      at: at === null ? null : new Date(at).toISOString(),
      message: event.message || null,
      actorRole: event.actorRole || null,
      storeName: event.storeName || null,
      sort: at === null ? Number.MAX_SAFE_INTEGER : at,
    });
  };

  push({ status: 'placed', at: input.placedAt || null });

  for (const event of input.events) {
    if (!isFulfillmentStatus(event.status)) continue;
    push({ ...event, status: event.status });
  }

  if (input.dispatchedAt && !milestones.some((milestone) => milestone.status === 'dispatched')) {
    push({ status: 'dispatched', at: input.dispatchedAt });
  }

  // A status updated by a path that recorded no event (an admin override, say) still
  // shows its milestone; it simply has no timestamp.
  if (!milestones.some((milestone) => milestone.status === status)) {
    push({ status });
  }

  milestones.sort((a, b) => a.sort - b.sort);

  const completed = ORDER_STAGES.filter((stage) => {
    if (stage === 'placed') return true;
    // A cancelled or failed parcel has no reliable stage rank: read its actual events.
    if (status === 'cancelled' || status === 'failed') {
      return milestones.some((milestone) => milestone.status === stage);
    }
    return STAGE_RANK[stage] <= STAGE_RANK[status] || milestones.some((m) => m.status === stage);
  });

  const dispatchedAt =
    milestones.find((milestone) => milestone.status === 'dispatched')?.at || input.dispatchedAt || null;
  const eta = status === 'delivered' ? null : estimateDeliveryWindow(input.transitTime, dispatchedAt || input.placedAt);

  return {
    status,
    completed,
    next: nextMerchantAction(status),
    milestones: milestones.map(({ sort: _sort, ...milestone }) => milestone),
    eta,
    updatedAt:
      milestones
        .map((milestone) => milestone.at)
        .filter((at): at is string => Boolean(at))
        .sort()
        .at(-1) || null,
  };
}

export interface StoreDeletionCheck {
  allowed: boolean;
  error?: string;
}

/**
 * Guards "delete my store".
 *
 * A store is only removable once nothing is in flight: deleting it earlier would strand
 * orders whose line items still point at it, and buyers tracking a parcel from a store
 * that no longer exists. The typed name is the confirmation used by the other big
 * seller dashboards, because it makes the destructive action deliberate.
 */
export function checkStoreDeletion(input: {
  storeName: string;
  confirmation: string;
  openOrders: number;
  /** Money in the seller's wallet, held by DealGuard, or on its way out. */
  walletSLE?: number;
}): StoreDeletionCheck {
  if (input.openOrders > 0) {
    const orders = input.openOrders === 1 ? '1 order' : `${input.openOrders} orders`;
    return {
      allowed: false,
      error: `This store still has ${orders} that are not delivered or cancelled. Finish those first, then delete the store.`,
    };
  }
  if (input.walletSLE && input.walletSLE > 0) {
    return {
      allowed: false,
      error: 'There is still money in your ABU wallet, or on its way to it. Take it all out first, then delete the store.',
    };
  }
  const typed = String(input.confirmation || '').trim();
  if (!typed || typed.toLowerCase() !== String(input.storeName || '').trim().toLowerCase()) {
    return { allowed: false, error: `Type "${input.storeName}" exactly to confirm deletion` };
  }
  return { allowed: true };
}
