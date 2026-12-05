/**
 * The order lifecycle. A parcel moves one step at a time; cancelling is allowed from any
 * active stage, and a dispute can be refunded or completed once it has been opened.
 */
export const ORDER_STATUS_TRANSITIONS: Record<string, readonly string[]> = {
  pending_payment: ['paid_in_escrow', 'cancelled'],
  paid_in_escrow: ['confirmed', 'cancelled'],
  confirmed: ['packed', 'cancelled'],
  packed: ['handed_to_rider', 'cancelled'],
  handed_to_rider: ['in_transit', 'cancelled'],
  in_transit: ['delivered', 'cancelled'],
  delivered: ['completed', 'disputed'],
  completed: [],
  cancelled: [],
  disputed: ['refunded', 'completed'],
  refunded: [],
};

/** True only when the move is one of the allowed next steps. */
export function canTransitionStatus(from: string, to: string): boolean {
  const allowed = ORDER_STATUS_TRANSITIONS[from] || [];
  return allowed.includes(to);
}
