import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BULK_CHUNK_MAX,
  groupOrderLines,
  isBulkAction,
  matchesFilter,
  parseOrderListFilter,
  readBulkOrderIds,
  runBulkAdvance,
  viewCounts,
  type SellerOrderLine,
} from '../server/bulkOrders.ts';
import { addSummaries, bulkQuery, chunk, ordersCsv, packingSlipsHtml, skippedByReason, EMPTY_SUMMARY } from '../src/lib/bulkOrders.ts';

const line = (orderId: string, overrides: Partial<SellerOrderLine> = {}, order: Record<string, unknown> = {}): SellerOrderLine => ({
  order_id: orderId,
  title: '12 kg LPG',
  quantity: 1,
  unit_price_sle: 553,
  created_at: '2026-12-04T09:00:00.000Z',
  fulfillment_status: 'placed',
  orders: {
    id: orderId,
    tracking_number: `ABU-${orderId}`,
    order_status: 'placed',
    recipient_name: 'Aminata Kamara',
    phone: '+232 76 123 456',
    payment_method: 'cash',
    payment_status: 'pending',
    ...order,
  },
  ...overrides,
});

const unpaid = (order: { payment_method?: string | null; payment_status?: string | null }) =>
  (order.payment_method || 'cash') !== 'cash' && order.payment_status !== 'paid';

test('bulk never marks orders delivered: DealGuard needs the buyer’s key for that', () => {
  assert.equal(isBulkAction('packed'), true);
  assert.equal(isBulkAction('dispatched'), true);
  assert.equal(isBulkAction('delivered'), false);
  assert.equal(isBulkAction('cancelled'), false);
});

test('a multi-item order is one row, with its stage, total and items', () => {
  const rows = groupOrderLines(
    [
      line('o1', { title: 'Rice', quantity: 2, unit_price_sle: 100 }),
      line('o1', { title: 'Oil', quantity: 1, unit_price_sle: 50 }),
      line('o2', { created_at: '2026-12-05T09:00:00.000Z', fulfillment_status: 'packed' }),
    ],
    unpaid,
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[0].orderId, 'o2', 'newest first');
  assert.equal(rows[0].state, 'packed');
  const o1 = rows[1];
  assert.equal(o1.totalSLE, 250);
  assert.equal(o1.quantity, 3);
  assert.deepEqual(o1.items, [{ title: 'Rice', quantity: 2 }, { title: 'Oil', quantity: 1 }]);
});

test('the whole order’s fate and an unpaid online order come before the seller’s own stage', () => {
  const [disputed] = groupOrderLines([line('d', {}, { order_status: 'disputed' })], unpaid);
  assert.equal(disputed.state, 'disputed');
  const [waiting] = groupOrderLines([line('w', {}, { payment_method: 'anbarr', payment_status: 'pending' })], unpaid);
  assert.equal(waiting.state, 'awaiting_payment');
  const [paid] = groupOrderLines([line('p', {}, { payment_method: 'anbarr', payment_status: 'paid' })], unpaid);
  assert.equal(paid.state, 'placed');
});

test('filters: tab, date range, search by tracking, buyer, item or phone digits', () => {
  const rows = groupOrderLines(
    [
      line('a', { created_at: '2026-12-01T10:00:00.000Z' }),
      line('b', { created_at: '2026-12-10T10:00:00.000Z', title: 'Solar lamp' }, { recipient_name: 'Mohamed Sesay', phone: '+232 88 555 000' }),
      line('c', { created_at: '2026-12-11T10:00:00.000Z', fulfillment_status: 'packed' }),
    ],
    unpaid,
  );
  const ids = (query: Record<string, unknown>) =>
    rows.filter((row) => matchesFilter(row, parseOrderListFilter(query))).map((row) => row.orderId);

  assert.deepEqual(ids({ view: 'to_pack' }), ['b', 'a']);
  assert.deepEqual(ids({ view: 'to_send' }), ['c']);
  assert.deepEqual(ids({ view: 'all', from: '2026-12-05T00:00:00.000Z' }), ['c', 'b']);
  assert.deepEqual(ids({ view: 'all', to: '2026-12-05T00:00:00.000Z' }), ['a']);
  assert.deepEqual(ids({ view: 'all', q: 'solar' }), ['b']);
  assert.deepEqual(ids({ view: 'all', q: 'sesay' }), ['b']);
  assert.deepEqual(ids({ view: 'all', q: '555000' }), ['b']);
  assert.deepEqual(ids({ view: 'all', q: 'ABU-c' }), ['c']);
  // "All that match" is taken as of when the list was read: a newer order is not swept in.
  assert.deepEqual(ids({ view: 'all', before: '2026-12-10T12:00:00.000Z' }), ['b', 'a']);
  // Unknown values fall back instead of breaking the list.
  assert.deepEqual(ids({ view: 'nonsense', from: 'yesterday' }), ['b', 'a']);

  const counts = viewCounts(rows, parseOrderListFilter({ view: 'to_pack' }));
  assert.deepEqual(counts, { to_pack: 2, to_send: 1, on_the_way: 0, delivered: 0, all: 3 });
});

test('order ids: strings only, each once, at most one chunk per request', () => {
  assert.deepEqual(readBulkOrderIds(['a', 'a', ' b ', 3, '', 'bad id!']).ids, ['a', 'b']);
  assert.ok(readBulkOrderIds([]).error);
  assert.ok(readBulkOrderIds('a').error);
  assert.ok(readBulkOrderIds(Array.from({ length: BULK_CHUNK_MAX + 1 }, (_, i) => `o${i}`)).error);
  assert.equal(readBulkOrderIds(Array.from({ length: BULK_CHUNK_MAX }, (_, i) => `o${i}`)).ids.length, BULK_CHUNK_MAX);
});

test('one refused order is skipped with its reason; the rest carry on and only real moves tell the buyer', async () => {
  const announced: string[] = [];
  const summary = await runBulkAdvance({
    orderIds: ['moves', 'already', 'theirs', 'reported'],
    advance: async (orderId) => {
      if (orderId === 'theirs') throw new Error('That order does not contain anything you sold');
      if (orderId === 'reported') throw new Error('This order is under review');
      return { changed: orderId === 'moves' };
    },
    announce: async (orderId) => {
      announced.push(orderId);
    },
  });
  assert.equal(summary.updated, 1);
  assert.equal(summary.unchanged, 1);
  assert.equal(summary.skipped, 2);
  assert.deepEqual(announced, ['moves']);
  assert.deepEqual(
    summary.results.map((result) => result.outcome),
    ['updated', 'unchanged', 'skipped', 'skipped'],
    'answers keep the order they were asked in',
  );
  assert.equal(summary.results[2].reason, 'That order does not contain anything you sold');
});

test('a failed buyer notice does not turn a real move into a skip', async () => {
  const summary = await runBulkAdvance({
    orderIds: ['a'],
    advance: async () => ({ changed: true }),
    announce: async () => {
      throw new Error('mail down');
    },
  });
  assert.equal(summary.updated, 1);
});

test('no more than the set number of orders are worked on at the same time', async () => {
  let running = 0;
  let peak = 0;
  await runBulkAdvance({
    orderIds: Array.from({ length: 20 }, (_, i) => `o${i}`),
    concurrency: 5,
    advance: async () => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      return { changed: true };
    },
  });
  assert.equal(peak, 5);
});

test('browser side: chunks, summaries, query string and skipped reasons grouped', () => {
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  const total = addSummaries(
    { updated: 1, unchanged: 0, skipped: 1, results: [{ orderId: 'a', outcome: 'updated' }, { orderId: 'b', outcome: 'skipped', reason: 'Not paid' }] },
    { updated: 0, unchanged: 0, skipped: 2, results: [{ orderId: 'c', outcome: 'skipped', reason: 'Not paid' }, { orderId: 'd', outcome: 'skipped', reason: 'Reported' }] },
  );
  assert.equal(total.skipped, 3);
  assert.deepEqual(skippedByReason(total), [
    { reason: 'Not paid', orderIds: ['b', 'c'] },
    { reason: 'Reported', orderIds: ['d'] },
  ]);
  assert.deepEqual(skippedByReason(EMPTY_SUMMARY), []);

  const query = new URLSearchParams(bulkQuery({ view: 'to_send', fromDay: '2026-12-01', q: ' lamp ' }, { all: true, before: '2026-12-25T10:00:00.000Z' }));
  assert.equal(query.get('view'), 'to_send');
  assert.equal(query.get('q'), 'lamp');
  assert.equal(query.get('all'), '1');
  assert.equal(query.get('page'), null);
  assert.ok(query.get('from'));
  assert.equal(query.get('to'), null);
});

const row = groupOrderLines([line('x', { title: '=HYPERLINK("http://evil")' }, { recipient_name: '<script>alert(1)</script>' })], unpaid)[0];

test('the CSV opens in a spreadsheet without running a cell as a formula', () => {
  const csv = ordersCsv([row]);
  assert.ok(csv.startsWith('\uFEFF"Tracking number"'));
  assert.match(csv, /"'=HYPERLINK\(""http:\/\/evil""\) x 1"/);
  assert.equal(csv.trim().split('\r\n').length, 2);
});

test('packing slips escape what buyers typed and put one order on each page', () => {
  const html = packingSlipsHtml([row, { ...row, orderId: 'y', trackingNumber: 'ABU-y' }], {
    title: 'Packing slip',
    deliverTo: 'Deliver to',
    phone: 'Phone number',
    payOnDelivery: 'Pay on Delivery',
    paidOnline: 'Paid online',
    total: 'Total',
  });
  assert.ok(!html.includes('<script>alert'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.equal(html.match(/class="slip"/g)?.length, 2);
  assert.match(html, /Pay on Delivery/);
});
