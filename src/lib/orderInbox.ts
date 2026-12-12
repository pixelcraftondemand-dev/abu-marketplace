import type { MerchantSaleRow } from '../services/api';
import { mergeInboxMessages, type InboxMessage } from './inbox';

const money = (value: number) =>
  `SLE ${Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

/** What the store owner needs to do next, given this order's stage. */
const NEXT_STEP: Record<MerchantSaleRow['status'], { title: string; hint: string }> = {
  placed: { title: 'New order received', hint: 'Pack it, then mark it as packed.' },
  packed: { title: 'Order packed', hint: 'Send it out when you are ready.' },
  dispatched: { title: 'Order on the way', hint: 'Mark it as delivered once the buyer has it.' },
  delivered: { title: 'Order delivered', hint: 'The buyer has the parcel.' },
  cancelled: { title: 'Order cancelled', hint: 'This order is no longer active.' },
  failed: {
    title: 'Delivery attempt failed',
    hint: 'The courier could not hand the parcel over. Retry or contact the buyer.',
  },
};

/**
 * Turns a store's recent orders into inbox messages. The id is stable across status
 * changes, so packing an order updates its message without turning it unread again.
 */
export function buildOrderInbox(
  orders: MerchantSaleRow[],
  readIds: Record<string, true>,
  limit = 30,
): InboxMessage[] {
  const messages: InboxMessage[] = orders.map((order) => {
    const id = `${order.orderId}:order:${order.createdAt}`;
    const step = NEXT_STEP[order.status] || NEXT_STEP.placed;
    return {
      id,
      kind: 'order',
      title: step.title,
      body:
        `${order.itemsSummary} × ${order.quantity} for ${order.recipientName || 'a buyer'} — ` +
        `${money(order.totalSLE)}. ${step.hint}`,
      date: order.createdAt,
      unread: !readIds[id],
      orderId: order.orderId,
      trackingNumber: order.trackingNumber,
      orderStatus: order.status,
      sale: order,
    };
  });

  return mergeInboxMessages(messages, limit);
}
