import assert from 'node:assert/strict';
import test from 'node:test';
import { buildMerchantNewOrderEmail } from '../server/mailer.ts';

/**
 * The merchant notice is what tells a store to pack an order, so these tests pin the
 * facts it must carry: the tracking number, the buyer's contact details, the store's own
 * lines and the store's own total — not the whole multi-store basket.
 */

const order = {
  to: 'owner@example.com',
  ownerName: 'Fatmata Sesay',
  storeName: 'Bo Solar Works',
  trackingNumber: 'ABU-SL-90210',
  recipientName: 'Aminata Kamara',
  phone: '076 123 456',
  destinationName: 'Bo',
  items: [
    { title: '200W Solar Panel', quantity: 2, unitPriceSLE: 1500 },
    { title: 'Charge Controller', quantity: 1, unitPriceSLE: 240 },
  ],
  totalSLE: 3240,
  paymentMethod: 'orange',
};

test('the notice names the tracking number, buyer and the store’s own total', () => {
  const email = buildMerchantNewOrderEmail(order);

  assert.match(email.subject, /ABU-SL-90210/);
  assert.match(email.subject, /3 items/);
  assert.ok(email.html.includes('ABU-SL-90210'));
  assert.ok(email.text.includes('ABU-SL-90210'));
  assert.ok(email.text.includes('Aminata Kamara'));
  assert.ok(email.text.includes('076 123 456'));
  assert.ok(email.text.includes('SLE 3,240'));
  assert.ok(email.text.includes('Orange Money'));
});

test('only the lines given for this store are listed', () => {
  const email = buildMerchantNewOrderEmail(order);

  assert.ok(email.text.includes('2 x 200W Solar Panel'));
  assert.ok(email.text.includes('1 x Charge Controller'));
  assert.ok(!email.text.includes('Delivery Fee'));
});

test('a product title is escaped in HTML and kept verbatim in text', () => {
  const email = buildMerchantNewOrderEmail({
    ...order,
    items: [{ title: '<b>Panel</b> & cable', quantity: 1, unitPriceSLE: 100 }],
    totalSLE: 100,
  });

  assert.ok(!email.html.includes('<b>Panel</b>'));
  assert.ok(email.html.includes('&lt;b&gt;Panel&lt;/b&gt; &amp; cable'));
  assert.ok(email.text.includes('<b>Panel</b> & cable'));
});

test('the notice points the merchant at their hub and the support desk', () => {
  const email = buildMerchantNewOrderEmail(order);

  assert.ok(email.html.includes('merchant hub'));
  assert.ok(email.text.includes('merchant hub'));
  assert.ok(email.html.includes('+232 71 110 054'));
});
