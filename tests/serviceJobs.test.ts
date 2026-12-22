import assert from 'node:assert/strict';
import fs from 'node:fs';
import { beforeEach, mock, test } from 'node:test';
import { StepRefused, fakeDatabase, supabaseExports, type Row } from './helpers/fakeDatabase.ts';

/**
 * Hiring an artisan: who may do what at each stage, what each side is told, and the requests
 * nobody answers. What happens to the money is tests/orderFlow.test.ts. The locked steps are
 * simplified here; the real ones are SQL (supabase/migrations/20261222100000_service_jobs.sql).
 */

const ID = '11111111-1111-4111-8111-111111111111';
const START = Date.parse('2026-12-20T10:00:00Z');
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const artisan = { id: 'user_ibrahim', email: 'ibrahim@example.com' };
const customer = { id: 'user_aminata', email: 'aminata@example.com' };

let clashes = 0;
const booking = () => db.tables.service_bookings[0];
const order = () => db.tables.orders[0];
const db = fakeDatabase(
  {},
  {
    steps: {
      accept_booking: ({ p_booking_id, p_price, p_note }) => {
        if (clashes-- > 0) throw new StepRefused('duplicate tracking number', '23505');
        if (booking().status !== 'requested') throw new StepRefused('ALREADY_ANSWERED');
        const orderId = `job-${p_booking_id}`;
        Object.assign(booking(), { status: 'accepted', order_id: orderId, price: p_price, artisan_note: p_note || null });
        return orderId;
      },
      close_booking_request: ({ p_closed_by, p_reason }) => {
        if (booking().order_id) throw new StepRefused('ALREADY_ANSWERED');
        Object.assign(booking(), { status: p_closed_by === 'artisan' ? 'declined' : 'cancelled', closed_by: p_closed_by, reason: p_reason || null });
      },
      reprice_job: ({ p_price }) => void Object.assign(booking(), { price: p_price }),
      advance_order_lines: ({ p_to }) => {
        if (order().payment_method !== 'cash' && order().payment_status !== 'paid') throw new StepRefused('NOT_PAID');
        booking().status = p_to === 'dispatched' ? 'started' : 'done';
      },
    },
  },
);
mock.module(new URL('../server/supabase.ts', import.meta.url).href, { namedExports: supabaseExports(db.client) });
let mails: Row[] = [];
mock.module(new URL('../server/mailer.ts', import.meta.url).href, {
  namedExports: { sendBookingUpdate: async (mail: Row) => mails.push(mail) },
});

const { OrderFlowError, refusal } = await import('../server/orderFlow.ts');
const { createServiceJobs, jobRefusal } = await import('../server/serviceJobs.ts');

/** What the money side was asked to do. */
let asked: Array<[string, ...unknown[]]>;
let paymentCloses: boolean;
const flow: any = {
  cancelOrder: async (...args: unknown[]) => (asked.push(['cancel', ...args]), { refund: 'returned' }),
  confirmDelivery: async (...args: unknown[]) => (asked.push(['confirm', ...args]), { escrow: 'released' }),
  declineOrder: async (...args: unknown[]) => void asked.push(['decline', ...args]),
  reportProblem: async (...args: unknown[]) => void asked.push(['report', ...args]),
  settle: async (...args: unknown[]) => void asked.push(['settle', ...args]),
  stopPayment: async (...args: unknown[]) => (asked.push(['stop payment', ...args]), paymentCloses),
};
const jobs = createServiceJobs({ flow, onlineAllowed: () => true, now: () => Date.now() });

const steps = () => db.calls.map((call) => call.step);
const inbox = (person: { id: string }) => db.tables.notifications.filter((row) => row.user_id === person.id);
const refused = (code: string) => (error: unknown) => error instanceof OrderFlowError && error.code === code;

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date'], now: START });
  asked = [];
  mails = [];
  clashes = 0;
  paymentCloses = true;
  db.calls.length = 0;
  db.broken.clear();
  Object.assign(db.tables, {
    notifications: [],
    orders: [],
    disputes: [],
    service_reviews: [],
    store_submissions: [
      {
        id: 'sub', kind: 'service', status: 'approved', created_store_id: 'srv-taps', owner_id: artisan.id,
        payload: { id: 'srv-taps', providerName: 'Ibrahim Sesay', phone: '088 123 456', avatar: '/ibrahim.webp' },
      },
    ],
    service_bookings: [
      {
        id: ID, service_id: 'srv-taps', service_title: 'Fix taps', artisan_id: artisan.id, artisan_email: artisan.email,
        customer_id: customer.id, customer_name: 'Aminata Kamara', customer_phone: '+23276123456', customer_email: customer.email,
        location: '15 Main Motor Road', preferred_time: 'Weekend', issue_description: 'It drips', callout_fee: '100.00', currency: 'SLE',
        status: 'requested', order_id: null, payment_method: 'anbarr', price: null, artisan_note: null, reason: null, closed_by: null,
        created_at: new Date(START).toISOString(), updated_at: new Date(START).toISOString(),
      },
    ],
  });
});

/** The booking, accepted, with its order as given. */
function accepted(status: string, orderRow: Row = {}, bookingRow: Row = {}) {
  Object.assign(booking(), { status, order_id: `job-${ID}`, price: 250, ...bookingRow });
  db.tables.orders = [
    {
      id: `job-${ID}`, tracking_number: 'ABU-SL-ABCD-2345', order_status: 'placed', payment_method: booking().payment_method,
      payment_status: 'awaiting_payment', total_sle: 250, refunded_amount: 0, refund_due: false, escrow_status: 'pending', escrow_hold_id: null,
      delivered_at: null, delivery_confirmed_by: null, ...orderRow,
    },
  ];
}
const PAID = { payment_status: 'paid', escrow_status: 'held', escrow_hold_id: 'anbarr:chk' };

test('the artisan accepts at their price, and the customer is told how to pay', async () => {
  await jobs.accept(ID, artisan, { price: '250', note: 'Parts included' });
  const [{ args }] = db.calls;
  assert.deepEqual([args.p_price, args.p_note, args.p_artisan_id, args.p_destination_id], [250, 'Parts included', artisan.id, 'country-sl']);
  assert.match(args.p_tracking_number, /^ABU-SL-/);
  const [message] = inbox(customer);
  assert.equal(message.title, 'Ibrahim Sesay accepted your booking');
  assert.equal(message.body, 'Fix taps for SLE 250. Pay with Anbarr Pay so they can start. DealGuard holds your money until the job is done. “Parts included”');
  assert.deepEqual([message.entity_type, message.entity_id, message.link], ['booking', ID, `/?booking=${ID}`]);
  assert.deepEqual(mails.map((mail) => [mail.to, mail.button]), [[customer.email, 'Pay for the job']]);
  assert.equal(inbox(artisan).length, 0, 'nobody is told what they just did');
});

test('a price has to be a real one, and no price means the listed fee', async () => {
  for (const price of ['', null, 0, -5, 'ten', 1_000_001]) {
    await assert.rejects(jobs.accept(ID, artisan, { price: price ?? '', note: '' }), refused('BAD_PRICE'), String(price));
  }
  assert.deepEqual(steps(), []);
  clashes = 1; // another order drew the same number in the same moment
  await jobs.accept(ID, artisan, { price: undefined, note: '' });
  assert.deepEqual(db.calls.map((call) => call.args.p_price), [100, 100]);
  assert.notEqual(db.calls[0].args.p_tracking_number, db.calls[1].args.p_tracking_number);
});

test('only the artisan it was sent to can answer, and only the customer can cancel, confirm or report', async () => {
  accepted('accepted', PAID);
  for (const someone of [{ id: 'user_stranger' }, customer]) {
    for (const act of [
      jobs.accept(ID, someone, { price: 1, note: '' }),
      jobs.decline(ID, someone, ''),
      jobs.reprice(ID, someone, { price: 1, note: '' }),
      jobs.start(ID, someone),
      jobs.finish(ID, someone),
      jobs.view(ID, someone, 'artisan'),
    ]) await assert.rejects(act, refused('BOOKING_NOT_FOUND'));
  }
  for (const someone of [{ id: 'user_stranger' }, artisan]) {
    for (const act of [jobs.cancel(ID, someone), jobs.confirm(ID, someone), jobs.report(ID, someone, 'It still leaks'), jobs.view(ID, someone, 'customer')]) {
      await assert.rejects(act, refused('BOOKING_NOT_FOUND'));
    }
  }
  await assert.rejects(jobs.view('not-an-id', customer, 'customer'), refused('BOOKING_NOT_FOUND'));
  assert.deepEqual([steps(), asked], [[], []]);
});

test('each side is offered only what they can do next', async () => {
  const can = async () => [(await jobs.view(ID, artisan, 'artisan')).can, (await jobs.view(ID, customer, 'customer')).can];
  assert.deepEqual(await can(), [['accept', 'decline'], ['cancel']]);
  accepted('accepted');
  assert.deepEqual(await can(), [['reprice', 'give_up'], ['pay', 'pay_cash', 'cancel']], 'waiting for the payment');
  accepted('accepted', PAID);
  assert.deepEqual(await can(), [['start', 'finish', 'give_up'], ['confirm', 'cancel']]);
  accepted('started', { ...PAID, order_status: 'in_transit' });
  assert.deepEqual(await can(), [['finish', 'give_up'], ['confirm', 'report']]);
  accepted('done', { ...PAID, order_status: 'delivered', delivered_at: new Date(START).toISOString() });
  assert.deepEqual(await can(), [[], ['confirm', 'report', 'review']]);
  accepted('disputed', { ...PAID, order_status: 'disputed' });
  assert.deepEqual(await can(), [[], []], 'support decides now');
  accepted('cancelled', { order_status: 'cancelled' });
  assert.deepEqual(await can(), [[], []]);

  accepted('accepted', { payment_status: 'pending_delivery_inspection' }, { payment_method: 'cash' });
  assert.deepEqual(await can(), [['start', 'finish', 'reprice', 'give_up'], ['confirm', 'pay_online', 'cancel']]);
  accepted('accepted', { payment_status: 'pending_delivery_inspection' }, { payment_method: 'cash', currency: 'GHS' });
  assert.deepEqual((await can())[1], ['confirm', 'cancel'], 'Anbarr Pay takes Leones only');
});

test('a finished job can be reported for 14 days, once, and reviewed once', async () => {
  accepted('completed', { ...PAID, order_status: 'completed', escrow_status: 'released', delivered_at: new Date(START).toISOString() });
  const can = async () => (await jobs.view(ID, customer, 'customer')).can;
  assert.deepEqual(await can(), ['report', 'review']);
  mock.timers.setTime(START + 15 * DAY);
  assert.deepEqual(await can(), ['review']);
  mock.timers.setTime(START + DAY);
  db.tables.disputes.push({ order_id: `job-${ID}`, status: 'dismissed' });
  assert.deepEqual(await can(), ['review']);
  db.tables.service_reviews.push({ booking_id: ID });
  assert.deepEqual(await can(), []);
  db.tables.service_reviews = [];
  booking().artisan_id = customer.id;
  assert.deepEqual(await can(), [], 'nobody reviews their own service');
});

test('each side sees the other’s name and number, and where the money is', async () => {
  accepted('done', { ...PAID, order_status: 'delivered', delivered_at: new Date(START).toISOString() });
  const theirs = await jobs.view(ID, customer, 'customer');
  assert.deepEqual([theirs.name, theirs.phone, theirs.avatar], ['Ibrahim Sesay', '+23288123456', '/ibrahim.webp']);
  assert.deepEqual([theirs.money, theirs.releaseAt], ['held', new Date(START + 3 * DAY).toISOString()]);
  const his = await jobs.view(ID, artisan, 'artisan');
  assert.deepEqual([his.name, his.phone, his.location, his.price], ['Aminata Kamara', '+23276123456', '15 Main Motor Road', 250]);

  const money = async (orderRow: Row, status = 'completed') => {
    accepted(status, orderRow);
    return (await jobs.view(ID, customer, 'customer')).money;
  };
  assert.equal(await money({}, 'accepted'), 'to_pay');
  assert.equal(await money({ order_status: 'cancelled' }, 'cancelled'), 'none');
  assert.equal(await money({ ...PAID, refund_due: true }, 'cancelled'), 'returning');
  assert.equal(await money({ ...PAID, escrow_status: 'refunded' }, 'cancelled'), 'returned');
  assert.equal(await money({ ...PAID, escrow_status: 'released' }), 'released');
  assert.equal(await money({ payment_method: 'cash' }), 'cash');
});

test('work starts once the money is there, and pressing twice does it once', async () => {
  accepted('accepted');
  await assert.rejects(jobs.start(ID, artisan), refused('NOT_PAID'));
  assert.deepEqual(asked, [['settle', `job-${ID}`]], 'Anbarr Pay is asked first: the news may be late');
  assert.equal(inbox(customer).length, 0);
  Object.assign(order(), PAID);
  await jobs.start(ID, artisan);
  await jobs.start(ID, artisan);
  await jobs.finish(ID, artisan);
  await jobs.finish(ID, artisan);
  assert.deepEqual(db.calls.slice(1).map((call) => [call.args.p_from, call.args.p_to]), [['placed', 'dispatched'], ['dispatched', 'delivered']]);
  assert.deepEqual(inbox(customer).map((row) => row.title), ['Ibrahim Sesay has started', 'Is the job done?']);
  assert.match(inbox(customer)[1].body, /report it within 3 days\. After that they are paid/);
  assert.deepEqual(await jobs.confirm(ID, customer), { paid: 'released' });
});

test('a new price stops the old one from being paid, and the customer hears about it', async () => {
  accepted('accepted');
  await assert.rejects(jobs.reprice(ID, artisan, { price: 250, note: '' }), refused('SAME_PRICE'));
  paymentCloses = false; // they paid in this very moment
  await assert.rejects(jobs.reprice(ID, artisan, { price: 300, note: '' }), refused('PRICE_PAID'));
  assert.deepEqual(steps(), []);
  paymentCloses = true;
  await jobs.reprice(ID, artisan, { price: 300, note: 'New pipe' });
  assert.deepEqual(steps(), ['reprice_job']);
  assert.match(inbox(customer)[0].body, /now asks SLE 300 for Fix taps.*Pay to go ahead, or cancel the booking/);
});

test('turning it down before accepting is a plain no; afterwards the order is undone', async () => {
  await jobs.decline(ID, artisan, 'I am away');
  assert.deepEqual([booking().status, asked], ['declined', []]);
  assert.equal(inbox(customer)[0].title, 'Ibrahim Sesay cannot take this job');
  assert.match(inbox(customer)[0].body, /^Fix taps\. I am away\. You can book another artisan/);
  assert.equal(mails[0].link, '/services');
  accepted('started', PAID);
  await jobs.decline(ID, artisan, 'Broken leg');
  assert.deepEqual(asked, [['decline', `job-${ID}`, ['srv-taps'], { id: artisan.id, role: 'artisan' }, { reason: 'Broken leg' }]]);
});

test('a customer who cancels as the artisan accepts cancels the job', async () => {
  assert.deepEqual(await jobs.cancel(ID, customer), { refund: 'none' });
  assert.match(inbox(artisan)[0].body, /Aminata Kamara no longer needs Fix taps/);

  booking().status = 'requested';
  // The answer arrives between reading the booking and closing it.
  const { rpc } = db.client;
  db.client.rpc = async (...args) => {
    db.client.rpc = rpc;
    accepted('accepted', PAID);
    return rpc(...args);
  };
  assert.deepEqual(await jobs.cancel(ID, customer), { refund: 'returned' });
  assert.deepEqual(asked, [['cancel', `job-${ID}`, customer.id]]);
});

test('a message that cannot be sent never undoes the step', async () => {
  db.broken.add('notifications');
  db.broken.add('store_submissions');
  const errors = mock.method(console, 'error', () => {});
  await jobs.decline(ID, artisan, 'I am away');
  assert.equal(booking().status, 'declined');
  assert.ok(errors.mock.callCount() > 0);
  errors.mock.restore();
});

test('a refusal reads like a job, never like a parcel', () => {
  const sql = fs.readFileSync(new URL('../supabase/migrations/20261222090000_order_flow.sql', import.meta.url), 'utf8');
  // Everything the order steps may refuse with, less what an order for a job cannot meet.
  const codes = [...new Set([...sql.matchAll(/raise exception '([A-Z_]+)'/g)].map((found) => found[1]))].filter(
    (code) => !['OUT_OF_STOCK', 'INVALID_DISPUTE_STATUS', 'DISPUTE_NOT_FOUND', 'DISPUTE_ALREADY_CLOSED', 'ORDER_PAID'].includes(code),
  );
  assert.ok(codes.length > 12);
  for (const code of codes) {
    for (const side of ['customer', 'artisan'] as const) {
      assert.doesNotMatch(jobRefusal(refusal(code), side), /parcel|order|seller|deliver/i, `${code} for the ${side}`);
    }
  }
  assert.match(jobRefusal(refusal('NOT_PAID'), 'artisan'), /The customer has not paid yet/);
  assert.equal(jobRefusal(new OrderFlowError(400, 'BAD_PRICE', 'Enter your price for this job.'), 'artisan'), 'Enter your price for this job.');
});

/** Runs the daily clean-up at this many days, and says what each side has been told since the last one. */
async function sweepAt(days: number) {
  mock.timers.setTime(START + days * DAY);
  const known = db.tables.notifications.length;
  const summary = await jobs.sweep();
  assert.equal(summary.failed, 0);
  return { summary, told: db.tables.notifications.slice(known).map((row) => [row.user_id === artisan.id ? 'artisan' : 'customer', row.title]) };
}

test('an artisan who does not answer is reminded twice, and after three days the request closes', async () => {
  assert.deepEqual((await sweepAt(0.5)).told, []);
  assert.deepEqual((await sweepAt(1.1)).told, [['artisan', 'A customer is waiting for your answer']]);
  assert.deepEqual((await sweepAt(1.4)).told, [], 'not twice in a day');
  assert.deepEqual((await sweepAt(2.2)).told, [['artisan', 'A customer is waiting for your answer']]);
  const { summary, told } = await sweepAt(3.1);
  assert.equal(summary.closed, 1);
  assert.deepEqual(told.sort(), [['artisan', 'A booking request has closed'], ['customer', 'Ibrahim Sesay did not answer']]);
  assert.deepEqual([booking().status, booking().closed_by, booking().reason], ['cancelled', 'system', 'unanswered']);
});

test('a customer who has not paid is reminded, and a paid job nobody starts becomes the customer’s choice', async () => {
  accepted('accepted');
  assert.deepEqual((await sweepAt(1.1)).told, [['customer', 'Ibrahim Sesay is waiting for your payment']]);
  assert.deepEqual((await sweepAt(2.2)).told.length, 1);
  assert.deepEqual((await sweepAt(3.3)).told, [], 'two reminders are enough; the unpaid job closes by itself');

  Object.assign(order(), PAID);
  assert.deepEqual((await sweepAt(4.4)).told, [['artisan', 'A paid job is waiting']]);
  assert.deepEqual((await sweepAt(5.5)).told, [['artisan', 'A paid job is waiting']]);
  assert.deepEqual((await sweepAt(6.6)).told, [['artisan', 'A paid job is waiting'], ['customer', 'Your job has not started yet']]);
  assert.deepEqual((await sweepAt(7.7)).told, []);
});

test('a cash job the customer never answered about is taken as done after three days', async () => {
  accepted('done', { kind: 'service', order_status: 'delivered', delivery_confirmed_by: 'merchant', delivered_at: new Date(START).toISOString() }, { payment_method: 'cash' });
  assert.equal((await sweepAt(2.9)).summary.completed, 0);
  assert.equal((await sweepAt(3.1)).summary.completed, 1);
  assert.equal(order().order_status, 'completed');
});
