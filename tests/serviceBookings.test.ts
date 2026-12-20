import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

/**
 * A booking is saved, then goes straight to the artisan who listed the service: a note in their
 * ABU inbox and an email with the customer's number. A booking that reaches nobody is kept as
 * undelivered for support and refused, so the customer is never told it was sent.
 */

type Row = Record<string, any>;
let submissions: Row[] = [];
let bookings: Row[] = [];
let saveFails = false;
let notifications: Row[] = [];
let mails: Row[] = [];
let mailStatus: 'sent' | 'logged' | 'failed' = 'sent';
let inboxWorks = true;

function query(table: string) {
  const rows = () => (table === 'store_submissions' ? submissions : bookings);
  const filters: Array<(row: Row) => boolean> = [];
  let inserted: Row | null = null;
  let changes: Row | null = null;
  const run = () => {
    if (inserted) {
      if (saveFails) return { data: null, error: { message: 'database is down' } };
      const row = { id: `bk-${bookings.length + 1}`, ...inserted };
      bookings.push(row);
      return { data: { id: row.id }, error: null };
    }
    const hit = rows().filter((row) => filters.every((keep) => keep(row)));
    if (changes) for (const row of hit) Object.assign(row, changes);
    return { data: hit, error: null };
  };
  const builder: any = {
    select: () => builder,
    insert: (row: Row) => ((inserted = row), builder),
    update: (values: Row) => ((changes = values), builder),
    single: () => builder,
    eq: (col: string, value: unknown) => (filters.push((row) => row[col] === value), builder),
    then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => Promise.resolve(run()).then(resolve, reject),
  };
  return builder;
}

mock.module(new URL('../server/supabase.ts', import.meta.url).href, {
  namedExports: { isSupabaseConfigured: () => true, supabaseAdmin: { from: (table: string) => query(table) } },
});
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

const { bookingReachedArtisan, findBookableService, notifyArtisanOfBooking, recordBookingDelivery, saveBooking } = await import(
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

function seed() {
  submissions = [
    { kind: 'service', status: 'approved', owner_id: 'user_ibrahim', owner_email: 'ibrahim@example.com', owner_name: 'Ibrahim', payload: service },
    { kind: 'service', status: 'pending', owner_id: 'user_x', owner_email: 'x@example.com', owner_name: 'X', payload: { ...service, id: 'srv-2' } },
  ];
  bookings = [];
  saveFails = false;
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
  assert.match(notifications[0].body, /\+23276123456/);
  assert.equal(mails[0].to, 'ibrahim@example.com');
  assert.equal(mails[0].customerPhone, '+23276123456');
  assert.match(mails[0].feeText, /150/);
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
  const saved = await saveBooking(found, request, 'user_aminata');
  assert.deepEqual(saved, { id: 'bk-1' });
  const row = bookings[0];
  assert.equal(row.service_id, 'srv-1');
  assert.equal(row.artisan_id, 'user_ibrahim');
  assert.equal(row.customer_id, 'user_aminata');
  assert.equal(row.customer_phone, '+23276123456');
  assert.equal(row.location, '15 Main Motor Road, Congo Cross');
  assert.equal(row.callout_fee, 150);
  assert.equal(row.currency, 'SLE');
  assert.equal(row.status, 'requested');

  // The inbox note points at the saved booking.
  await notifyArtisanOfBooking(found, request, saved!.id);
  assert.equal(notifications[0].entityType, 'booking');
  assert.equal(notifications[0].entityId, 'bk-1');
});

test('who was told is written on the booking; a booking that reached nobody is kept as undelivered', async () => {
  seed();
  const found = (await findBookableService('srv-1'))!;
  const first = await saveBooking(found, request, 'user_aminata');
  await recordBookingDelivery(first!.id, { inbox: true, email: 'sent' });
  assert.deepEqual([bookings[0].told_inbox, bookings[0].told_email, bookings[0].status], [true, 'sent', 'requested']);

  const second = await saveBooking(found, request, 'user_aminata');
  await recordBookingDelivery(second!.id, { inbox: false, email: 'logged' });
  assert.deepEqual([bookings[1].told_inbox, bookings[1].told_email, bookings[1].status], [false, 'logged', 'undelivered']);
  assert.equal(bookings[0].status, 'requested', 'only that booking changes');
});

test('a booking that cannot be saved is not sent', async () => {
  seed();
  saveFails = true;
  const found = (await findBookableService('srv-1'))!;
  await assert.rejects(saveBooking(found, request, 'user_aminata'), /Could not save the booking: database is down/);
  assert.equal(bookings.length, 0);
});
