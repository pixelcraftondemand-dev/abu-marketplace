import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { after, beforeEach, mock, test } from 'node:test';
import express from 'express';
import { fakeDatabase, supabaseExports, type Row } from './helpers/fakeDatabase.ts';

/** Hiring an artisan over HTTP: the request, the buttons on a job, and the artisan's reviews. */

const ID = '11111111-1111-4111-8111-111111111111';
const db = fakeDatabase(
  {},
  {
    unique: { service_reviews: ['booking_id'] },
    steps: {
      close_booking_request: ({ p_booking_id, p_closed_by }) =>
        void Object.assign(db.tables.service_bookings.find((row) => row.id === p_booking_id)!, { status: 'cancelled', closed_by: p_closed_by }),
      service_scores: () => {
        const { service_reviews: reviews, service_bookings: bookings } = db.tables;
        return [...new Set(reviews.map((row) => row.service_id))].map((id) => {
          const own = reviews.filter((row) => row.service_id === id);
          return {
            service_id: id,
            rating: String(own.reduce((sum, row) => sum + row.rating, 0) / own.length),
            reviews: own.length,
            jobs: bookings.filter((row) => row.service_id === id && row.status === 'completed').length,
          };
        });
      },
    },
  },
);
mock.module(new URL('../server/supabase.ts', import.meta.url).href, {
  namedExports: { ...supabaseExports(db.client), withAuthCode: (_req: unknown, body: Row) => ({ ...body, code: 'SIGNED_OUT' }) },
});
let mailWorks = true;
mock.module(new URL('../server/mailer.ts', import.meta.url).href, {
  namedExports: { sendBookingUpdate: async () => ({}), sendArtisanNewBooking: async () => ({ status: mailWorks ? 'sent' : 'failed' }) },
});

const { installBookingRoutes } = await import('../server/bookingRoutes.ts');
const { createServiceJobs } = await import('../server/serviceJobs.ts');
const { honestService, serviceScores } = await import('../server/serviceReviews.ts');

let online = true;
const reports: unknown[][] = [];
const app = express();
app.use(express.json());
installBookingRoutes(app, {
  jobs: createServiceJobs({ flow: { reportProblem: async (...args: unknown[]) => void reports.push(args) } as any, onlineAllowed: () => online }),
  actorOf: async (req) => (req.headers['x-user'] ? { id: String(req.headers['x-user']), email: 'someone@example.com' } : null),
  onlineAllowed: () => online,
  unlisted: () => [],
});
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
after(() => server.close());
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

async function send(user: string | null, method: string, path: string, body?: Row) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(user ? { 'x-user': user } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, headers: res.headers, body: (await res.json()) as any };
}

const service = { id: 'srv-taps', title: 'Fix taps', providerName: 'Ibrahim Sesay', phone: '088 123 456', calloutFeeSLE: 100 };
const request = { serviceId: 'srv-taps', customerName: 'Aminata Kamara', customerPhone: '076 123 456', location: '15 Main Motor Road', issueDescription: 'It drips' };
const quiet = mock.method(console, 'error', () => {});

beforeEach(() => {
  online = mailWorks = true;
  reports.length = 0;
  db.broken.clear();
  Object.assign(db.tables, {
    notifications: [], orders: [], disputes: [], service_reviews: [],
    store_submissions: [
      { id: 'sub', kind: 'service', status: 'approved', created_store_id: 'srv-taps', owner_id: 'ibrahim', owner_email: 'i@example.com', owner_name: 'Ibrahim', payload: service },
    ],
    service_bookings: [],
  });
});

function booked(overrides: Row = {}) {
  db.tables.service_bookings = [
    {
      id: ID, service_id: 'srv-taps', service_title: 'Fix taps', artisan_id: 'ibrahim', customer_id: 'aminata', customer_name: 'Aminata Kamara',
      customer_phone: '+23276123456', location: 'Congo Cross', callout_fee: 100, currency: 'SLE', status: 'requested', order_id: null,
      payment_method: 'cash', price: null, updated_at: new Date().toISOString(), created_at: new Date().toISOString(), ...overrides,
    },
  ];
}

test('a request needs an account, and arrives once however often it is sent', async () => {
  assert.deepEqual((await send(null, 'POST', '/api/services/book', request)).body, { success: false, error: 'Please sign in to book a service', code: 'SIGNED_OUT' });
  const first = await send('aminata', 'POST', '/api/services/book', { ...request, paymentMethod: 'anbarr' });
  assert.equal(first.status, 201);
  const again = await send('aminata', 'POST', '/api/services/book', { ...request, paymentMethod: 'anbarr' });
  assert.deepEqual([again.status, again.body.data.bookingId], [200, first.body.data.bookingId]);
  assert.equal(db.tables.service_bookings.length, 1);
  assert.equal(db.tables.notifications.filter((row) => row.user_id === 'ibrahim').length, 1);

  const mine = (await send('aminata', 'GET', '/api/bookings')).body.data;
  assert.deepEqual([mine.bookings.length, mine.jobs.length, mine.isArtisan], [1, 0, false]);
  const his = (await send('ibrahim', 'GET', '/api/bookings')).body.data;
  assert.deepEqual([his.bookings.length, his.jobs.length, his.isArtisan], [0, 1, true]);
  assert.equal((await send(null, 'GET', '/api/bookings')).status, 401);
});

test('a request that cannot be sent says why, field by field', async () => {
  const wrong = await send('aminata', 'POST', '/api/services/book', { ...request, customerPhone: '12' });
  assert.deepEqual([wrong.status, Object.keys(wrong.body.fields)], [400, ['customerPhone']]);
  assert.equal((await send('aminata', 'POST', '/api/services/book', { ...request, serviceId: 'gone' })).status, 404);
  online = false;
  assert.equal((await send('aminata', 'POST', '/api/services/book', { ...request, paymentMethod: 'anbarr' })).body.code, 'PAYMENT_METHOD_UNAVAILABLE');
  db.tables.store_submissions[0].payload = { ...service, isAvailableNow: false };
  assert.deepEqual([(await send('aminata', 'POST', '/api/services/book', request)).body.code, db.tables.service_bookings.length], ['NOT_TAKING_JOBS', 0]);
});

test('a request that reached nobody is not reported as sent', async () => {
  mailWorks = false;
  db.broken.add('notifications');
  const lost = await send('aminata', 'POST', '/api/services/book', request);
  assert.deepEqual([lost.status, lost.body.code], [503, 'ARTISAN_UNREACHABLE']);
  assert.equal(db.tables.service_bookings[0].status, 'undelivered', 'kept for support');
});

test('a button answers with the job as it now is, and an unknown one does nothing', async () => {
  booked();
  for (const action of ['constructor', '__proto__', 'refund']) {
    assert.equal((await send('aminata', 'POST', `/api/bookings/${ID}/${action}`)).status, 404, action);
  }
  assert.equal((await send(null, 'POST', `/api/bookings/${ID}/cancel`)).status, 401);
  const stranger = await send('someone', 'POST', `/api/bookings/${ID}/cancel`);
  assert.deepEqual([stranger.status, stranger.body.error], [404, 'We could not find that booking.']);
  const cancelled = await send('aminata', 'POST', `/api/bookings/${ID}/cancel`);
  assert.deepEqual([cancelled.status, cancelled.body.outcome, cancelled.body.data.status, cancelled.body.data.can], [200, { refund: 'none' }, 'cancelled', []]);
});

test('a report has to say what went wrong', async () => {
  booked({ status: 'done', order_id: 'job-1' });
  assert.equal((await send('aminata', 'POST', `/api/bookings/${ID}/report`, { reason: 'bad' })).status, 400);
  assert.equal((await send('aminata', 'POST', `/api/bookings/${ID}/report`, { reason: 'The tap still leaks' })).status, 200);
  assert.deepEqual(reports, [['job-1', 'aminata', 'The tap still leaks']]);
});

test('an artisan has no stars until a customer they worked for gives some', async () => {
  assert.deepEqual((await send(null, 'GET', '/api/services/srv-taps/reviews')).body, { success: true, data: [], summary: { rating: 0, reviews: 0, jobs: 0 } });
  // Whatever a listing claims for itself is not shown.
  const shown = honestService({ ...service, rating: 5, reviewCount: 99, completedJobs: 40 } as any, (await serviceScores()).get('srv-taps'));
  assert.deepEqual([shown.rating, shown.reviewCount, shown.completedJobs], [0, 0, 0]);

  booked({ status: 'started', order_id: 'job-1' });
  const review = (user: string, body: Row) => send(user, 'POST', `/api/bookings/${ID}/review`, body);
  assert.equal((await review('aminata', { rating: 5 })).status, 409, 'not before the work is done');
  db.tables.service_bookings[0].status = 'completed';
  assert.equal((await review('someone', { rating: 5 })).status, 404);
  assert.equal((await review('ibrahim', { rating: 5 })).status, 404, 'an artisan cannot review themselves');
  for (const rating of [0, 6, 4.5, 'five', undefined]) assert.equal((await review('aminata', { rating })).status, 400, String(rating));
  assert.equal((await review('aminata', { rating: 4, comment: '  Quick\u0007 and tidy ' })).status, 200);
  assert.equal((await review('aminata', { rating: 1 })).status, 409, 'one review per job');

  const seen = await send(null, 'GET', '/api/services/srv-taps/reviews');
  assert.deepEqual(seen.body.summary, { rating: 4, reviews: 1, jobs: 1 });
  assert.deepEqual([seen.body.data[0].rating, seen.body.data[0].comment], [4, 'Quick and tidy']);
  assert.doesNotMatch(JSON.stringify(seen.body), /aminata/i, 'nobody is named');
  assert.match(db.tables.notifications.at(-1)!.body, /4 stars for Fix taps\. “Quick and tidy”/);
});

test('an outage answers in words, without what went wrong inside', async () => {
  booked();
  db.broken.add('service_bookings');
  const down = await send('aminata', 'POST', `/api/bookings/${ID}/cancel`);
  assert.deepEqual([down.status, down.body], [500, { success: false, error: 'That did not go through. Please try again.' }]);
  assert.ok(quiet.mock.callCount() > 0);
});
