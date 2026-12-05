export type DisputeAction = 'resolve' | 'dismiss';
export type DisputeSettlement = 'escrow' | 'manual';

export interface DisputableOrder {
  order_status: string;
  escrow_status: string | null;
  escrow_hold_id: string | null;
}

export interface DisputeClosePlan {
  nextOrderStatus: 'refunded' | 'completed';
  /** Null means leave the order's escrow status untouched. */
  nextEscrowStatus: 'refunded' | 'released' | null;
  /** Null means no call to the escrow provider (cash or settled outside ABU). */
  moneyMovement: 'refund' | 'release' | null;
}

/**
 * Decides what closing a dispute does to the order and its money.
 *
 * Resolving upholds the buyer and refunds the hold; dismissing rejects the report and
 * releases the hold to the vendor. `manual` closes the case without touching escrow for
 * payments already settled outside ABU. Throws when the escrow state makes the chosen
 * outcome impossible, so the route can report a conflict instead of moving the wrong way.
 */
export function planDisputeClose(
  action: DisputeAction,
  order: DisputableOrder,
  settlement: DisputeSettlement = 'escrow',
): DisputeClosePlan {
  if (settlement === 'escrow') {
    if (action === 'resolve' && order.escrow_status === 'released') {
      throw new Error('The escrow funds were already released; refund the buyer manually');
    }
    if (action === 'dismiss' && order.escrow_status === 'refunded') {
      throw new Error('The escrow funds were already refunded; this dispute cannot be dismissed');
    }
  }

  const hasHeldFunds =
    Boolean(order.escrow_hold_id) && !['released', 'refunded'].includes(order.escrow_status || '');
  const moneyMovement =
    settlement === 'escrow' && hasHeldFunds
      ? action === 'resolve'
        ? 'refund'
        : 'release'
      : null;

  return {
    nextOrderStatus: action === 'resolve' ? 'refunded' : 'completed',
    nextEscrowStatus:
      moneyMovement === 'refund' ? 'refunded' : moneyMovement === 'release' ? 'released' : null,
    moneyMovement,
  };
}
