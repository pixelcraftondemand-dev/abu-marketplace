import assert from 'node:assert/strict';
import test from 'node:test';
import {
  closedReason,
  isFinishedOrder,
  isOrderMilestoneNotification,
  orderReached,
  orderStatusLabel,
  orderStopped,
} from '../src/lib/orderMilestones.ts';

/** What the tracker says about an order: how far the parcel really got, and why it stopped. */

const order = (orderStatus: string, more: object = {}) => ({ orderStatus, ...more }) as any;

test('a parcel on its way is shown as far as it got', () => {
  assert.deepEqual(['placed', 'packed', 'in_transit', 'delivered', 'completed'].map((status) => orderReached(order(status))), [0, 1, 2, 3, 3]);
  assert.equal(orderStopped(order('in_transit')), false);
});

test('an order that stopped shows what had really happened to the parcel, not all of it', () => {
  assert.equal(orderReached(order('cancelled')), 0);
  assert.equal(orderReached(order('cancelled', { timeline: [{ status: 'placed' }, { status: 'packed' }] })), 1);
  assert.equal(orderReached(order('disputed', { dispatchedAt: '2026-12-20T10:00:00Z' })), 2);
  assert.equal(orderReached(order('refunded', { timeline: [{ status: 'dispatched' }, { status: 'delivered' }] })), 3);
  for (const status of ['cancelled', 'refunded', 'disputed']) assert.equal(orderStopped(order(status)), true, status);
  assert.equal(isFinishedOrder(order('disputed')), false, 'support still has to decide');
  assert.equal(isFinishedOrder(order('refunded')), true);
});

test('the reason is a person’s own words, or a sentence where the shop closed it by itself', () => {
  assert.equal(closedReason('unpaid'), 'It was not paid for in time.');
  assert.equal(closedReason('unanswered'), 'No answer came in time.');
  assert.equal(closedReason('Broken in the shop'), '“Broken in the shop”');
});

test('an order still waiting for its payment says so', () => {
  assert.equal(orderStatusLabel(order('placed', { paymentMethod: 'anbarr', paymentStatus: 'awaiting_payment' })), 'Awaiting payment');
  assert.equal(orderStatusLabel(order('placed', { paymentMethod: 'cash', paymentStatus: 'pending_delivery_inspection' })), 'Order received');
  assert.equal(orderStatusLabel(order('cancelled', { paymentMethod: 'anbarr', paymentStatus: 'awaiting_payment' })), 'Cancelled');
});

test('news of a sale, a booking or a parcel pops up; the rest waits in the inbox', () => {
  const note = (type: string, entity_type: string | null) => isOrderMilestoneNotification({ type, entity_type } as any);
  assert.equal(note('order_new', 'sale'), true);
  assert.equal(note('order_paid_in_escrow', 'sale_reminder'), true);
  assert.equal(note('booking_accepted', 'booking'), true);
  assert.equal(note('order_delivered', 'order'), true);
  assert.equal(note('payment_secured', 'order'), false);
  assert.equal(note('system', null), false);
});
