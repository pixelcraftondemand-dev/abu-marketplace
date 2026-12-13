import type { Order } from '../types';
import type { AppNotification } from '../services/api';
import { i18nKey, t } from './i18n';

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
  placed: i18nKey('Order received'),
  pending_payment: i18nKey('Awaiting payment'),
  paid_in_escrow: i18nKey('Payment secured'),
  confirmed: i18nKey('Confirmed by merchant'),
  packed: i18nKey('Packed'),
  handed_to_rider: i18nKey('Handed to rider'),
  in_transit: i18nKey('On the way'),
  delivered: i18nKey('Delivered'),
  completed: i18nKey('Completed'),
  cancelled: i18nKey('Cancelled'),
  disputed: i18nKey('Under review'),
  refunded: i18nKey('Refunded'),
  failed: i18nKey('Delivery attempt failed'),
};

/** A short, human-readable state for an order card. */
export function orderStatusLabel(order: Pick<Order, 'orderStatus' | 'shipmentStatus'>): string {
  return t(STATUS_LABELS[String(order.shipmentStatus || order.orderStatus)] || 'Order received');
}

/** Delivered, cancelled, refunded and completed are the end of the road. */
export function isFinishedOrder(order: Pick<Order, 'orderStatus' | 'shipmentStatus'>): boolean {
  return ['delivered', 'completed', 'cancelled', 'refunded'].includes(
    String(order.shipmentStatus || order.orderStatus),
  );
}
