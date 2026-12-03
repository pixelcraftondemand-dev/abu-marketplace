import assert from 'node:assert/strict';
import test from 'node:test';
import { buildOrderStatusEmail } from '../server/mailer.ts';

/**
 * Dispatch and delivery notices are sent after the status is committed, so these tests
 * pin what the buyer must be able to act on — the tracking number, where it is going and
 * who is carrying it — without depending on a mail provider.
 */

const dispatched = {
  to: 'shopper@example.com',
  recipientName: 'Aminata Kamara',
  trackingNumber: 'ABU-SL-55120',
  status: 'dispatched' as const,
  destinationName: 'Bo',
  riderName: 'Mohamed Conteh',
  riderPhone: '076 555 121',
};

test('the dispatch notice names the tracking number, destination and rider', () => {
  const email = buildOrderStatusEmail(dispatched);

  assert.match(email.subject, /On the way/);
  assert.match(email.subject, /ABU-SL-55120/);
  assert.ok(email.text.includes('ABU-SL-55120'));
  assert.ok(email.text.includes('on its way to Bo'));
  assert.ok(email.text.includes('Your rider: Mohamed Conteh · 076 555 121'));
  assert.ok(email.html.includes('Mohamed Conteh'));
  assert.ok(email.text.includes('inspected the goods'));
});

test('a dispatch without an assigned rider says nothing about a courier', () => {
  const email = buildOrderStatusEmail({ ...dispatched, riderName: '', riderPhone: '' });

  assert.ok(!email.text.includes('Your rider'));
  assert.ok(!email.html.includes('Your rider'));
});

test('the delivery notice names who confirmed it and invites a rating', () => {
  const email = buildOrderStatusEmail({
    ...dispatched,
    status: 'delivered',
    confirmedBy: 'rider',
  });

  assert.match(email.subject, /Delivered/);
  assert.ok(email.text.includes('was delivered to Bo'));
  assert.ok(email.text.includes('confirmed by the rider'));
  assert.ok(email.html.includes('rate the store'));
});

test('a shopper-entered name is escaped in HTML and kept verbatim in text', () => {
  const email = buildOrderStatusEmail({ ...dispatched, recipientName: '<b>Aminata</b>' });

  assert.ok(!email.html.includes('<b>Aminata</b>'));
  assert.ok(email.html.includes('&lt;b&gt;Aminata&lt;/b&gt;'));
  assert.ok(email.text.includes('<b>Aminata</b>'));
});
