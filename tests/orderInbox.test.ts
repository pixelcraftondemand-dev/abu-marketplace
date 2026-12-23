import assert from 'node:assert/strict';
import test from 'node:test';
import { buildOrderInbox, saleState } from '../src/lib/orderInbox.ts';
import { mergeInboxMessages, type InboxMessage } from '../src/lib/inbox.ts';
import type { MerchantSaleRow } from '../src/services/api.ts';

const sale = (overrides: Partial<MerchantSaleRow> = {}): MerchantSaleRow => ({
  orderId: 'ord-1',
  trackingNumber: 'ABU-SL-10001',
  status: 'placed',
  recipientName: 'Aminata Kamara',
  itemsSummary: '12 kg LPG',
  quantity: 1,
  totalSLE: 553,
  createdAt: '2026-12-04T09:00:00.000Z',
  ...overrides,
});

test('a new order becomes an unread message with its tracking number', () => {
  const [message] = buildOrderInbox([sale()], {});

  assert.equal(message.kind, 'order');
  assert.equal(message.title, 'New order received');
  assert.equal(message.trackingNumber, 'ABU-SL-10001');
  assert.equal(message.orderId, 'ord-1');
  assert.equal(message.unread, true);
  assert.match(message.body, /12 kg LPG/);
  assert.match(message.body, /Aminata Kamara/);
  assert.match(message.body, /SLE 553/);
});

test('what happened to the whole order counts before the seller’s own part of it', () => {
  assert.equal(saleState(sale({ awaitingPayment: true })), 'awaiting_payment');
  assert.equal(saleState(sale({ status: 'packed', orderStatus: 'cancelled' })), 'cancelled');
  assert.equal(saleState(sale({ status: 'dispatched', orderStatus: 'disputed' })), 'disputed');
  assert.equal(saleState(sale({ status: 'cancelled', orderStatus: 'in_transit', awaitingPayment: true })), 'cancelled');
  assert.equal(saleState(sale({ status: 'delivered', orderStatus: 'in_transit' })), 'delivered');

  const text = (row: Partial<MerchantSaleRow>) => buildOrderInbox([sale(row)], {})[0];
  assert.equal(text({ awaitingPayment: true }), undefined, 'an unpaid order is not news for its seller');
  assert.equal(text({ orderStatus: 'disputed' }).title, 'The buyer reported a problem');
  assert.match(text({ orderStatus: 'cancelled' }).body, /Do not send it/);
});

test('reading an order clears the badge while its status can still update the text', () => {
  const placed = sale();
  const [first] = buildOrderInbox([placed], {});
  const readIds = { [first.id]: true as const };

  const [packed] = buildOrderInbox([sale({ status: 'packed' })], readIds);
  assert.equal(packed.unread, false);
  assert.equal(packed.id, first.id);
  assert.equal(packed.title, 'Order packed');
});

test('application and order messages merge newest first', () => {
  const messages: InboxMessage[] = [
    {
      id: 'app-1',
      kind: 'application',
      title: 'Application approved',
      body: 'Your store is live.',
      date: '2026-12-04T08:00:00.000Z',
      unread: false,
    },
    ...buildOrderInbox([sale()], {}),
  ];

  const merged = mergeInboxMessages(messages);
  assert.equal(merged[0].kind, 'order');
  assert.equal(merged[1].kind, 'application');
});
