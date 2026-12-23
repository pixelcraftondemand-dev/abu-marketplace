import type { MerchantSaleRow } from '../services/api';
import { mergeInboxMessages, type InboxMessage } from './inbox';

const money = (value: number) =>
  `SLE ${Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

export type SaleState = MerchantSaleRow['status'] | 'awaiting_payment' | 'disputed' | 'refunded';

/** Where a sale stands for its seller. What happened to the whole order counts before their own part of it. */
export function saleState(sale: Pick<MerchantSaleRow, 'status' | 'orderStatus' | 'awaitingPayment'>): SaleState {
  if (sale.orderStatus === 'disputed' || sale.orderStatus === 'refunded' || sale.orderStatus === 'cancelled') {
    return sale.orderStatus;
  }
  if (sale.status === 'cancelled') return 'cancelled';
  return sale.awaitingPayment ? 'awaiting_payment' : sale.status;
}

/** What the store owner needs to do next, given this order's stage. */
const NEXT_STEP: Record<SaleState, { title: string; hint: string }> = {
  awaiting_payment: { title: 'New order, not paid yet', hint: 'Do not send it until the payment arrives.' },
  placed: { title: 'New order received', hint: 'Pack it, then mark it as packed.' },
  packed: { title: 'Order packed', hint: 'Send it out when you are ready.' },
  dispatched: { title: 'Order on the way', hint: 'Mark it as delivered once the buyer has it.' },
  delivered: { title: 'Order delivered', hint: 'The buyer has the parcel.' },
  cancelled: { title: 'Order cancelled', hint: 'Do not send it.' },
  refunded: { title: 'Order refunded', hint: 'The buyer got their money back.' },
  disputed: { title: 'The buyer reported a problem', hint: 'ABU support will decide what happens.' },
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
  // An online order is a sale once it is paid for; until then there is nothing for its seller to do.
  const messages: InboxMessage[] = orders.filter((order) => !order.awaitingPayment).map((order) => {
    const id = `${order.orderId}:order:${order.createdAt}`;
    const step = NEXT_STEP[saleState(order)] || NEXT_STEP.placed;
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
