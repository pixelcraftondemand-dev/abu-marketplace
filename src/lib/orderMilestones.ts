import type { Order } from '../types';
import type { AppNotification } from '../services/api';
import { i18nKey, t } from './i18n';
import { isWaitingForPayment } from './paymentMethods';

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
  'order_disputed',
  'order_refunded',
  'order_funds_released',
]);

/** A message to a seller about something they sold, rather than something they bought. */
export function isSaleNotification(notification: Pick<AppNotification, 'entity_type'>): boolean {
  return Boolean(notification.entity_type?.startsWith('sale'));
}

/** News about hiring an artisan, for either side; its `entity_id` is the booking. */
export function isBookingNotification(notification: Pick<AppNotification, 'entity_type'>): boolean {
  return Boolean(notification.entity_type?.startsWith('booking'));
}

/** True when this notification should pop up: a delivery milestone, a sale or a booking. */
export function isOrderMilestoneNotification(notification: AppNotification): boolean {
  return (
    isBookingNotification(notification) ||
    ((notification.entity_type === 'order' || isSaleNotification(notification)) &&
      MILESTONE_NOTIFICATION_TYPES.has(notification.type))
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
export function orderStatusLabel(
  order: Pick<Order, 'orderStatus' | 'shipmentStatus' | 'paymentMethod' | 'paymentStatus'>,
): string {
  if (isWaitingForPayment(order)) return t('Awaiting payment');
  return t(STATUS_LABELS[String(order.shipmentStatus || order.orderStatus)] || 'Order received');
}

/** Why it was called off: a person's own words, or what the shop's clean-up left as a code. */
export function closedReason(reason: string): string {
  if (reason === 'unpaid') return t('It was not paid for in time.');
  if (reason === 'unanswered') return t('No answer came in time.');
  if (reason === 'not_delivered') return t('It had not arrived, so you took your money back.');
  return `“${reason}”`;
}

/** The order stopped before (or after) its last stage, so nothing comes next on its own. */
export function orderStopped(order: Pick<Order, 'orderStatus'>): boolean {
  return order.orderStatus === 'cancelled' || order.orderStatus === 'refunded' || order.orderStatus === 'disputed';
}

/** How far the parcel really got: 0 placed, 1 packed, 2 on the way, 3 delivered. */
export function orderReached(
  order: Pick<Order, 'orderStatus' | 'timeline' | 'dispatchedAt' | 'deliveredAt'>,
): 0 | 1 | 2 | 3 {
  if (!orderStopped(order)) {
    if (order.orderStatus === 'packed') return 1;
    if (order.orderStatus === 'in_transit') return 2;
    return order.orderStatus === 'delivered' || order.orderStatus === 'completed' ? 3 : 0;
  }
  // A stopped order says nothing about the parcel itself; what was recorded on the way does.
  const seen = (stage: string) => order.timeline?.some((item) => item.status === stage);
  if (order.deliveredAt || seen('delivered')) return 3;
  if (order.dispatchedAt || seen('dispatched')) return 2;
  return seen('packed') ? 1 : 0;
}

/** Delivered, cancelled, refunded and completed are the end of the road. */
export function isFinishedOrder(order: Pick<Order, 'orderStatus' | 'shipmentStatus'>): boolean {
  return ['delivered', 'completed', 'cancelled', 'refunded'].includes(
    String(order.shipmentStatus || order.orderStatus),
  );
}
