import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { fakeDatabase, supabaseExports } from './helpers/fakeDatabase.ts';

/**
 * A sale must reach every seller's inbox, whether they run a store or listed one product,
 * and each seller sees only their own lines. This runs the real seller and notification
 * code against a small in-memory stand-in for the Supabase tables it touches.
 *
 * Needs Node's module mocks, which `npm test` turns on.
 */

const { client, tables } = fakeDatabase({ store_submissions: [], notifications: [], orders: [], order_items: [] });
mock.module(new URL('../server/supabase.ts', import.meta.url).href, { namedExports: supabaseExports(client) });

const { earningIdsForOwner, notifySellers, notifySellersOfStoredOrder, saleMessage, sellerIdsForOwner, sellerIdForProduct } = await import(
  '../server/sellers.ts'
);

const seller = (ownerId: string, kind: 'store' | 'product', sellerId: string, name: string) => ({
  id: `00000000-0000-0000-0000-${ownerId.padStart(12, '0')}`,
  kind,
  owner_id: ownerId,
  owner_email: `${ownerId}@example.com`,
  owner_name: `Owner ${ownerId}`,
  name,
  status: 'approved',
  created_store_id: sellerId,
});

tables.store_submissions.push(
  seller('store1', 'store', 'store-bo-solar', 'Bo Solar Works'),
  seller('single1', 'product', 'prod-used-iphone', 'Used iPhone 12'),
  { ...seller('pending1', 'product', 'prod-pending', 'Pending lamp'), status: 'pending', created_store_id: null },
);

const lines = [
  { sellerId: sellerIdForProduct({ id: 'prod-panel', storeId: 'store-bo-solar' }), title: 'Solar panel', quantity: 2, unitPriceSLE: 1500 },
  { sellerId: sellerIdForProduct({ id: 'prod-used-iphone', storeId: null }), title: 'Used iPhone 12', quantity: 1, unitPriceSLE: 4000 },
  { sellerId: 'prod-pending', title: 'Pending lamp', quantity: 1, unitPriceSLE: 50 },
];
const order = { id: 'ord-test-1', trackingNumber: 'ABU-SL-12345', recipientName: 'Aminata', destinationName: 'Bo' };

test('a single-product seller is filed under the listing id, a store seller under the store id', async () => {
  assert.equal(lines[0].sellerId, 'store-bo-solar');
  assert.equal(lines[1].sellerId, 'prod-used-iphone');
  assert.deepEqual(await sellerIdsForOwner('single1'), ['prod-used-iphone']);
});

test('a new sale puts one message in each live seller’s inbox, with only their own lines', async () => {
  const sales = await notifySellers('sold', order, lines);

  assert.deepEqual(sales.map((s) => s.seller.email).sort(), ['single1@example.com', 'store1@example.com']);
  const inbox = (owner: string) => tables.notifications.filter((n) => n.user_id === owner);
  const [store] = inbox('store1');
  const [single] = inbox('single1');

  assert.equal(store.type, 'order_new');
  assert.equal(store.title, 'You made a sale');
  assert.match(store.body, /2 × Solar panel for SLE 3,000, going to Aminata in Bo/);
  assert.doesNotMatch(store.body, /iPhone/);
  assert.equal(store.link, '/?inbox=1');
  assert.equal(store.entity_id, 'ord-test-1');

  assert.match(single.body, /1 × Used iPhone 12 for SLE 4,000/);
  assert.doesNotMatch(single.body, /Solar/);
  assert.equal(inbox('pending1').length, 0, 'a listing not yet approved is not told');
});

test('a mobile-money sale tells the seller to wait for payment before packing', async () => {
  tables.notifications.length = 0;
  await notifySellers('sold', { ...order, awaitingPayment: true }, [lines[1]]);
  assert.match(tables.notifications[0].body, /Wait for the payment message before you pack it/);
});

test('payment, delivery and cancellation on a stored order reach the same sellers', async () => {
  tables.orders.push({ id: 'ord-test-1', tracking_number: 'ABU-SL-12345', recipient_name: 'Aminata' });
  tables.order_items.push(
    ...lines.map((line) => ({ order_id: 'ord-test-1', store_id: line.sellerId, title: line.title, quantity: line.quantity, unit_price_sle: String(line.unitPriceSLE) })),
  );
  for (const [event, title] of [['paid', 'Payment received. Pack the order'], ['delivered', 'Your buyer has the parcel'], ['cancelled', 'Order cancelled']] as const) {
    tables.notifications.length = 0;
    await notifySellersOfStoredOrder(event, 'ord-test-1');
    assert.deepEqual(tables.notifications.map((n) => n.user_id).sort(), ['single1', 'store1'], event);
    assert.ok(tables.notifications.every((n) => n.title === title), event);
  }
});

test('a line its seller turned down is left out of what comes next', async () => {
  tables.notifications.length = 0;
  tables.order_items.find((item) => item.title === 'Used iPhone 12')!.fulfillment_status = 'cancelled';
  await notifySellersOfStoredOrder('released', 'ord-test-1', { amountSLE: 3000 });
  assert.deepEqual(tables.notifications.map((n) => n.user_id), ['store1']);
  assert.equal(tables.notifications[0].body, 'SLE 3,000 for 2 × Solar panel is in your ABU wallet. Order ABU-SL-12345.');
});

test('a listing taken down keeps its seller: what was sold is still theirs to send and to earn', async () => {
  tables.notifications.length = 0;
  const single = tables.store_submissions.find((row) => row.owner_id === 'single1')!;
  single.status = 'rejected';
  tables.store_submissions.push(seller('single1', 'service' as 'product', 'srv-repairs', 'Phone repairs'));
  assert.deepEqual(await sellerIdsForOwner('single1'), ['prod-used-iphone']);
  assert.deepEqual(await earningIdsForOwner('single1'), ['prod-used-iphone', 'srv-repairs']);
  await notifySellers('paid', order, [lines[1]]);
  assert.equal(tables.notifications.length, 1);
});

test('reminders, reports and orders nobody paid for each say what to do', () => {
  const parcel = { trackingNumber: 'ABU-SL-12345' };
  const say = (event: Parameters<typeof saleMessage>[0], details = {}) => saleMessage(event, [lines[0]], parcel, details);
  assert.match(say('reminder', { held: true }).title, /A paid order is waiting/);
  assert.match(say('reminder', { held: true }).body, /2 × Solar panel \(SLE 3,000\) is paid for and not packed yet/);
  assert.match(say('reminder').body, /is not packed yet/);
  assert.match(say('disputed', { reason: 'One is cracked', held: true }).body, /“One is cracked” DealGuard keeps the payment held/);
  assert.match(say('disputed', { reason: 'One is cracked' }).body, /ABU support will contact you both/);
  assert.match(say('unpaid').body, /never paid for.*Do not send it/);
  assert.match(say('cancelled').body, /The buyer cancelled.*Do not send it/);
  assert.equal(say('dispute_closed', { reason: 'SLE 50 went back to the buyer.' }).body, 'SLE 50 went back to the buyer.');
});
