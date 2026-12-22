import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { fakeDatabase, supabaseExports, type Row } from './helpers/fakeDatabase.ts';

/**
 * A booking is saved, then goes straight to the artisan who listed the service: a note in their
 * ABU inbox and an email with the customer's number. A booking that reaches nobody is kept as
 * undelivered for support and refused, so the customer is never told it was sent.
 */

const db = fakeDatabase({});
const { tables } = db;
let notifications: Row[] = [];
let mails: Row[] = [];
let mailStatus: 'sent' | 'logged' | 'failed' = 'sent';
let inboxWorks = true;

mock.module(new URL('../server/supabase.ts', import.meta.url).href, { namedExports: supabaseExports(db.client) });
mock.module(new URL('../server/notifications.ts', import.meta.url).href, {
  namedExports: {
    createNotification: async (userId: string, type: string, title: string, body: string, options: Row = {}) => {
      if (!inboxWorks) return null;
      const row = { user_id: userId, type, title, body, ...options };
      notifications.push(row);
      return row;
    },
  },
});
mock.module(new URL('../server/mailer.ts', import.meta.url).href, {
  namedExports: {
    sendArtisanNewBooking: async (input: Row) => {
      mails.push(input);
      return { status: mailStatus };
    },
  },
});

const { bookingReachedArtisan, findBookableService, findSameRequest, notifyArtisanOfBooking, recordBookingDelivery, saveBooking } = await import(
  '../server/serviceBookings.ts'
);

const service = {
  id: 'srv-1',
  title: 'Solar wiring',
  providerName: 'Ibrahim Sesay',
  phone: '088 123 456',
  calloutFeeSLE: 150,
  tradeCategory: 'Solar & Inverter Technician',
} as any;

const request = {
  customerName: 'Aminata Kamara',
  customerPhone: '076 123 456',
  location: '15 Main Motor Road, Congo Cross',
  preferredTime: 'Weekend Appointment',
  issueDescription: 'Inverter beeps at night',
};
const customer = { id: 'user_aminata', email: 'aminata@example.com' };

function seed() {
  tables.store_submissions = [
    { kind: 'service', status: 'approved', owner_id: 'user_ibrahim', owner_email: 'ibrahim@example.com', owner_name: 'Ibrahim', payload: service },
    { kind: 'service', status: 'pending', owner_id: 'user_x', owner_email: 'x@example.com', owner_name: 'X', payload: { ...service, id: 'srv-2' } },
  ];
  tables.service_bookings = [];
  db.broken.clear();
  notifications = [];
  mails = [];
  mailStatus = 'sent';
  inboxWorks = true;
}

test('an approved listing is found with the person who listed it; a pending or unknown one is not', async () => {
  seed();
  const found = await findBookableService('srv-1');
  assert.equal(found?.service.title, 'Solar wiring');
  assert.deepEqual(found?.owner, { id: 'user_ibrahim', email: 'ibrahim@example.com', name: 'Ibrahim' });
  assert.equal(await findBookableService('srv-2'), null);
  assert.equal(await findBookableService('nope'), null);
  // A listing that only lives in this server's memory is still found, with nobody to tell.
  const local = await findBookableService('srv-local', [{ ...service, id: 'srv-local' }]);
  assert.equal(local?.owner, null);
});

test('the artisan gets an inbox note and an email with the customer’s full number', async () => {
  seed();
  const found = (await findBookableService('srv-1'))!;
  const delivery = await notifyArtisanOfBooking(found, request);
  assert.deepEqual(delivery, { inbox: true, email: 'sent' });
  assert.equal(bookingReachedArtisan(delivery), true);
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].user_id, 'user_ibrahim');
  assert.equal(notifications[0].type, 'booking_new');
  assert.match(notifications[0].body, /Aminata Kamara \(\+23276123456\) wants you at 15 Main Motor Road.*Accept it or turn it down/);
  assert.equal(mails[0].to, 'ibrahim@example.com');
  assert.equal(mails[0].customerPhone, '+23276123456');
  assert.match(mails[0].feeText, /150/);
  assert.equal(mails[0].paysOnline, false, 'the customer pays in cash unless they chose Anbarr Pay');
  await notifyArtisanOfBooking(found, { ...request, paymentMethod: 'anbarr' });
  assert.equal(mails[1].paysOnline, true);
});

test('a booking that reaches nobody is not counted as sent', async () => {
  seed();
  const found = (await findBookableService('srv-1'))!;
  inboxWorks = false;
  mailStatus = 'logged';
  assert.equal(bookingReachedArtisan(await notifyArtisanOfBooking(found, request)), false);
  mailStatus = 'sent';
  assert.equal(bookingReachedArtisan(await notifyArtisanOfBooking(found, request)), true);
  const nobody = await notifyArtisanOfBooking({ service, owner: null }, request);
  assert.deepEqual(nobody, { inbox: false, email: 'none' });
  assert.equal(bookingReachedArtisan(nobody), false);
});

test('a booking is saved with the customer, the artisan and the fee before anyone is told', async () => {
  seed();
  const found = (await findBookableService('srv-1'))!;
  const saved = await saveBooking(found, request, customer);
  const [row] = tables.service_bookings;
  assert.deepEqual(saved, { id: row.id });
  assert.equal(row.service_id, 'srv-1');
  assert.equal(row.artisan_id, 'user_ibrahim');
  assert.deepEqual([row.customer_id, row.customer_email], ['user_aminata', 'aminata@example.com']);
  assert.equal(row.customer_phone, '+23276123456');
  assert.equal(row.location, '15 Main Motor Road, Congo Cross');
  assert.equal(row.callout_fee, 150);
  assert.equal(row.currency, 'SLE');
  assert.deepEqual([row.status, row.payment_method], ['requested', 'cash']);

  // The inbox note and the email open the saved booking.
  await notifyArtisanOfBooking(found, request, saved!.id);
  assert.deepEqual([notifications[0].entityType, notifications[0].entityId, notifications[0].link], ['booking', row.id, `/?booking=${row.id}`]);
  assert.equal(mails[0].bookingId, row.id);
});

test('the same request sent twice is one booking; a different or older one is its own', async () => {
  seed();
  const found = (await findBookableService('srv-1'))!;
  const saved = await saveBooking(found, request, customer);
  assert.equal(await findSameRequest(found, request, customer.id), saved!.id);
  assert.equal(await findSameRequest(found, { ...request, customerPhone: '+232 76 123456' }, customer.id), saved!.id);
  assert.equal(await findSameRequest(found, { ...request, issueDescription: 'And the fan' }, customer.id), null);
  assert.equal(await findSameRequest(found, request, 'user_other'), null);
  tables.service_bookings[0].created_at = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  assert.equal(await findSameRequest(found, request, customer.id), null);
});

test('who was told is written on the booking; a booking that reached nobody is kept as undelivered', async () => {
  seed();
  const found = (await findBookableService('srv-1'))!;
  const bookings = tables.service_bookings;
  const first = await saveBooking(found, request, customer);
  await recordBookingDelivery(first!.id, { inbox: true, email: 'sent' });
  assert.deepEqual([bookings[0].told_inbox, bookings[0].told_email, bookings[0].status], [true, 'sent', 'requested']);

  const second = await saveBooking(found, request, customer);
  await recordBookingDelivery(second!.id, { inbox: false, email: 'logged' });
  assert.deepEqual([bookings[1].told_inbox, bookings[1].told_email, bookings[1].status], [false, 'logged', 'undelivered']);
  assert.equal(bookings[0].status, 'requested', 'only that booking changes');
});

test('a booking that cannot be saved is not sent', async () => {
  seed();
  const found = (await findBookableService('srv-1'))!;
  db.broken.add('service_bookings');
  await assert.rejects(saveBooking(found, request, customer), /Could not save the booking: service_bookings is not answering/);
  assert.equal(tables.service_bookings.length, 0);
});
