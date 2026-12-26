import assert from 'node:assert/strict';
import test from 'node:test';
import { buildOrderConfirmationEmail } from '../server/mailer.ts';

/**
 * The receipt is best-effort: it is sent after the order is committed, so these tests
 * pin what the shopper must find in it — the tracking number, the amount and the
 * pay-on-delivery wording — without depending on a mail provider.
 */

const order = {
  to: 'shopper@example.com',
  recipientName: 'Aminata Kamara',
  trackingNumber: 'ABU-SL-48213',
  totalSLE: 1865,
  deliveryFeeSLE: 15,
  paymentMethod: 'cash',
  destinationName: 'Freetown (Central / CBD)',
  itemCount: 2,
};

test('the receipt names the tracking number, total and pay-on-delivery terms', () => {
  const email = buildOrderConfirmationEmail(order);

  assert.match(email.subject, /ABU-SL-48213/);
  assert.ok(email.html.includes('ABU-SL-48213'));
  assert.ok(email.text.includes('ABU-SL-48213'));
  assert.ok(email.html.includes('SLE 1,865'));
  assert.ok(email.text.includes('SLE 1,865'));
  assert.ok(email.html.includes('Pay on Delivery'));
  assert.ok(email.text.includes('Pay on Delivery'));
  assert.ok(email.text.includes('Freetown (Central / CBD)'));
  assert.ok(email.text.includes('2 items'));
});

test('a shopper-entered name is escaped in HTML and kept verbatim in text', () => {
  const email = buildOrderConfirmationEmail({
    ...order,
    recipientName: '<b>Aminata</b> & Co',
  });

  assert.ok(!email.html.includes('<b>Aminata</b>'));
  assert.ok(email.html.includes('&lt;b&gt;Aminata&lt;/b&gt; &amp; Co'));
  assert.ok(email.text.includes('<b>Aminata</b> & Co'));
});

test('a single item is not described as plural', () => {
  const email = buildOrderConfirmationEmail({ ...order, itemCount: 1 });
  assert.ok(email.text.includes('Items: 1 item\n'));
  assert.ok(!email.text.includes('1 items'));
});

test('the support desk number is on the receipt', () => {
  const email = buildOrderConfirmationEmail(order);
  assert.ok(email.html.includes('+232 71 110 054'));
  assert.ok(email.text.includes('+232 71 110 054'));
});

test('an order paid through Anbarr Pay carries the buyer’s DealGuard delivery key', () => {
  const email = buildOrderConfirmationEmail({ ...order, paymentMethod: 'anbarr', deliveryKey: 'K7Q3MZ' });
  assert.match(email.html, /K7Q3MZ/);
  assert.match(email.text, /Your delivery key: K7Q3MZ/);
  assert.match(email.text, /only when the parcel is in your hands/);
});

test('without a key, or with something that is not one, the email shows no key', () => {
  assert.doesNotMatch(buildOrderConfirmationEmail(order).text, /delivery key/i);
  const odd = buildOrderConfirmationEmail({ ...order, deliveryKey: '<b>x</b>' });
  assert.doesNotMatch(odd.html, /<b>x<\/b>/);
  assert.doesNotMatch(odd.text, /delivery key/i);
});
