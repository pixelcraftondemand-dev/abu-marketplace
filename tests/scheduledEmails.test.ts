import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildAnbarrLinkReminderEmail,
  buildLowStockEmail,
  buildPackReminderEmail,
  buildStuckDeliveriesEmail,
} from '../server/mailer.ts';

test('the pack reminder names the order, links to the inbox and says when the buyer was told', () => {
  const first = buildPackReminderEmail({
    to: 'a@example.com',
    ownerName: 'Aminata',
    trackingNumber: 'ABU-1234',
    items: [{ title: 'Ankara dress', quantity: 2 }],
    held: true,
    reminderNumber: 1,
    totalReminders: 3,
  });
  assert.match(first.subject, /ABU-1234/);
  assert.match(first.html, /2 × Ankara dress/);
  assert.match(first.html, /\/\?inbox=1/);
  assert.match(first.text, /DealGuard/);
  assert.doesNotMatch(first.text, /cancel and get their money back/);
  const last = buildPackReminderEmail({ to: 'a@example.com', trackingNumber: 'ABU-1234', items: [], held: false, reminderNumber: 3, totalReminders: 3 });
  assert.match(last.text, /cancel and get their money back/);
  assert.doesNotMatch(last.text, /DealGuard/);
});

test('the Anbarr Pay link reminder gives the date, then says the listings are hidden', () => {
  const before = buildAnbarrLinkReminderEmail({
    to: 'a@example.com',
    ownerName: 'Aminata',
    sellerNames: ['Aminata Fabrics'],
    hideFrom: '2027-02-01T00:00:00.000Z',
    daysLeft: 7,
  });
  assert.match(before.subject, /before 1 February/);
  assert.match(before.text, /Aminata Fabrics will be hidden from buyers in 7 days/);
  assert.match(before.text, /seller hub/);
  const after = buildAnbarrLinkReminderEmail({ to: 'a@example.com', ownerName: '', sellerNames: [], hideFrom: '2027-02-01T00:00:00.000Z', daysLeft: 0 });
  assert.match(after.subject, /hidden until you link/);
  const tomorrow = buildAnbarrLinkReminderEmail({ to: 'a@example.com', ownerName: '', sellerNames: ['X'], hideFrom: '2027-02-01T00:00:00.000Z', daysLeft: 1 });
  assert.match(tomorrow.text, /hidden from buyers tomorrow/);
});

test('the low stock email separates what sold out from what is almost gone', () => {
  const email = buildLowStockEmail({
    to: 'a@example.com',
    ownerName: 'Aminata',
    items: [
      { productId: 'p1', title: 'Shea butter', stock: 0 },
      { productId: 'p2', title: 'Black soap', stock: 2 },
    ],
    below: 3,
  });
  assert.match(email.text, /Sold out: Shea butter/);
  assert.match(email.text, /Black soap \(2 left\)/);
  assert.match(email.html, /below 3/);
});

test('the stuck delivery email lists each parcel with its rider', () => {
  const email = buildStuckDeliveriesEmail({
    to: 'admin@example.com',
    parcels: [{ trackingNumber: 'ABU-9', hoursWithRider: 30, riderName: 'Mohamed', riderPhone: '+23276000000' }],
  });
  assert.equal(email.subject, 'A parcel has been with the rider too long');
  assert.match(email.text, /ABU-9: 30 hours with Mohamed, \+23276000000/);
  assert.match(email.html, /Delivery Watch/);
});
