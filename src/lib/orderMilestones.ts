import type { Order } from '../types';
import type { AppNotification } from '../services/api';

/** Notification types that report a parcel moving, rather than a receipt or a system note. */
const MILESTONE_NOTIFICATION_TYPES = new Set([
  'order_new',
  'order_paid_in_escrow',
  'order_confirmed',
  'order_packed',
  'order_handed_to_rider',
  'order_in_transit',
  'order_delivered',
  'order_cancelled',
]);

/** A message to a seller about something they sold, rather than something they bought. */
export function isSaleNotification(notification: Pick<AppNotification, 'entity_type'>): boolean {
  return notification.entity_type === 'sale';
}

/** True when this notification should pop up as a delivery milestone or a sale. */
export function isOrderMilestoneNotification(notification: AppNotification): boolean {
  return (
    (notification.entity_type === 'order' || isSaleNotification(notification)) &&
    MILESTONE_NOTIFICATION_TYPES.has(notification.type)
  );
}

/**
 * The stored order status is richer than the four stages the storefront bucket uses, so a
 * confirmed or handed-over parcel keeps its real label instead of falling back to "placed".
 */
const STATUS_LABELS: Record<string, string> = {
  placed: 'Order received',
  pending_payment: 'Awaiting payment',
  paid_in_escrow: 'Payment secured',
  confirmed: 'Confirmed by merchant',
  packed: 'Packed',
  handed_to_rider: 'Handed to rider',
  in_transit: 'On the way',
  delivered: 'Delivered',
  completed: 'Completed',
  cancelled: 'Cancelled',
  disputed: 'Under review',
  refunded: 'Refunded',
  failed: 'Delivery attempt failed',
};

/** A short, human-readable state for an order card. */
export function orderStatusLabel(order: Pick<Order, 'orderStatus' | 'shipmentStatus'>): string {
  return STATUS_LABELS[String(order.shipmentStatus || order.orderStatus)] || 'Order received';
}

/** Delivered, cancelled, refunded and completed are the end of the road. */
export function isFinishedOrder(order: Pick<Order, 'orderStatus' | 'shipmentStatus'>): boolean {
  return ['delivered', 'completed', 'cancelled', 'refunded'].includes(
    String(order.shipmentStatus || order.orderStatus),
  );
}
