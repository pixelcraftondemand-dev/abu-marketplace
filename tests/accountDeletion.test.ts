import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mock, test } from 'node:test';
import { fakeDatabase, supabaseExports } from './helpers/fakeDatabase.ts';

/**
 * Deleting an account removes the person and keeps the other side's records without them, and
 * refuses while something is unfinished: an order or a job under way, a live store, or money that
 * is still theirs.
 * Runs the real deletion code against an in-memory stand-in for the Supabase tables.
 */

const { tables, client } = fakeDatabase(
  {},
  {
    // As in the live database, whose orders table began with these rules.
    required: { orders: ['recipient_name', 'phone', 'street_address'], order_payments: ['phone'] },
    steps: {
      close_booking_request: ({ p_booking_id, p_closed_by }) => {
        Object.assign(tables.service_bookings.find((row) => row.id === p_booking_id)!, {
          status: p_closed_by === 'customer' ? 'cancelled' : 'declined',
          closed_by: p_closed_by,
        });
      },
    },
  },
);
mock.module(new URL('../server/supabase.ts', import.meta.url).href, { namedExports: supabaseExports(client) });

const { deleteAccount, findDeletionBlockers } = await import('../server/accountDeletion.ts');

const ME = 'user_me';
const someoneElse = 'user_other';

const booking = {
  service_id: 'srv-taps', service_title: 'Fix taps', customer_name: 'Aminata', customer_phone: '+23276000000', customer_email: 'a@example.com',
  location: '4 Wilkinson Road', preferred_time: 'Weekend', issue_description: 'It drips', callout_fee: 100, price: null, currency: 'SLE',
  payment_method: 'cash', artisan_email: null, artisan_note: null, order_id: null,
};

function seed() {
  Object.assign(tables, {
    clerk_profiles: [{ clerk_id: ME, name: 'Aminata', email: 'a@example.com' }, { clerk_id: someoneElse, name: 'Bob' }],
    orders: [
      {
        id: 'ord-done', buyer_id: ME, buyer_email: 'a@example.com', recipient_name: 'Aminata', phone: '+23276000000',
        street_address: '4 Wilkinson Road', landmark: 'By the mosque', order_status: 'completed', total_sle: 500,
      },
      { id: 'ord-cancelled', buyer_id: ME, recipient_name: 'Aminata', phone: '+23276000000', order_status: 'cancelled', total_sle: 90 },
      { id: 'ord-other', buyer_id: someoneElse, recipient_name: 'Bob', phone: '+23277000000', order_status: 'placed', total_sle: 70 },
    ],
    order_items: [
      { order_id: 'ord-done', product_id: 'lamp', title: 'Solar lamp', store_id: 'store-bo', price_sle: 500, fulfillment_status: 'delivered' },
    ],
    order_payments: [{ order_id: 'ord-done', phone: '+23276000000', amount_sle: 500 }, { order_id: 'ord-other', phone: '+23277000000' }],
    product_reviews: [{ order_id: 'ord-done', product_id: 'lamp', buyer_id: ME, rating: 5 }, { order_id: 'x', product_id: 'lamp', buyer_id: someoneElse, rating: 3 }],
    order_reviews: [{ order_id: 'ord-done', store_id: 'store-bo', buyer_id: ME, rating: 5 }],
    notifications: [
      { id: 'n1', user_id: ME, type: 'system', body: 'Welcome' },
      { id: 'n2', user_id: someoneElse, type: 'system', body: 'Welcome' },
      { id: 'n-sale', user_id: someoneElse, type: 'order_new', entity_id: 'ord-done', body: '1 × Solar lamp, going to Aminata in Bo.' },
      { id: 'n-paid', user_id: someoneElse, type: 'order_paid_in_escrow', entity_id: 'ord-done', body: '1 × Solar lamp is paid for.' },
      { id: 'n-job', user_id: someoneElse, type: 'booking_new', entity_id: 'bk-done', body: 'Aminata (+23276000000) wants you at 4 Wilkinson Road.' },
    ],
    service_bookings: [
      // A finished job and an open request she made, one waiting for her own answer, and one between others.
      { ...booking, id: 'bk-done', customer_id: ME, artisan_id: someoneElse, status: 'completed', price: 300 },
      { ...booking, id: 'bk-asked', customer_id: ME, artisan_id: someoneElse, status: 'requested' },
      { ...booking, id: 'bk-received', service_id: 'srv-mine', customer_id: someoneElse, customer_name: 'Bob', customer_phone: '+23277000000', customer_email: null, location: 'Bo', artisan_id: ME, artisan_email: 'a@example.com', status: 'requested' },
      { ...booking, id: 'bk-other', customer_id: someoneElse, customer_name: 'Bob', customer_phone: '+23277000000', customer_email: null, location: 'Bo', artisan_id: 'user_third', status: 'requested' },
    ],
    service_reviews: [
      { id: 'sr-hers', booking_id: 'bk-done', service_id: 'srv-taps', customer_id: ME, rating: 5 },
      { id: 'sr-about-her', booking_id: 'bk-x', service_id: 'srv-mine', customer_id: someoneElse, rating: 4 },
      { id: 'sr-other', booking_id: 'bk-y', service_id: 'srv-taps', customer_id: someoneElse, rating: 3 },
    ],
    store_submissions: [
      { id: 'sub-pending', owner_id: ME, kind: 'store', status: 'pending', created_store_id: null },
      { id: 'sub-listing', owner_id: ME, kind: 'product', status: 'approved', created_store_id: 'listing-chair' },
      { id: 'sub-service', owner_id: ME, kind: 'service', status: 'approved', created_store_id: 'srv-mine', payload: { providerName: 'Aminata Repairs', phone: '076 000 000' } },
      { id: 'sub-other', owner_id: someoneElse, kind: 'store', status: 'approved', created_store_id: 'store-bo' },
    ],
    products: [{ id: 'p-other', seller_id: someoneElse }],
    vendor_stores: [{ id: 'store-bo', owner_id: someoneElse }],
    merchant_entitlements: [],
    disputes: [{ id: 'd1', order_id: 'ord-done', opened_by: ME, reason: 'Late' }],
    seller_wallet_credits: [],
    seller_withdrawals: [],
  });
}

const me = { id: ME, isStaff: false };
const noSignIn = async () => undefined;

test('with nothing in progress the account can go', async () => {
  seed();
  assert.deepEqual(await findDeletionBlockers(me), []);
});

test('an order on its way, a live store and an undelivered sale each stop the deletion', async () => {
  seed();
  tables.orders.push(
    { id: 'ord-open-1', buyer_id: ME, order_status: 'in_transit' },
    { id: 'ord-open-2', buyer_id: ME, order_status: 'delivered', escrow_status: 'held' },
    { id: 'ord-open-3', buyer_id: ME, order_status: 'cancelled', escrow_status: 'held', refund_due: true },
    { id: 'ord-cash', buyer_id: ME, order_status: 'delivered', escrow_status: null },
  );
  tables.store_submissions.push({ id: 'sub-live', owner_id: ME, kind: 'store', status: 'approved', created_store_id: 'store-mine' });
  tables.order_items.push({ order_id: 'ord-other', store_id: 'listing-chair', fulfillment_status: 'placed' });
  const signIns: string[] = [];
  const result = await deleteAccount(me, async (id) => signIns.push(id));
  assert.equal(result.ok, false);
  assert.deepEqual(!result.ok && result.blockers, [
    { code: 'ORDER_IN_PROGRESS', count: 3 },
    { code: 'LIVE_STORE', count: 1 },
    { code: 'LISTING_SALE_IN_PROGRESS', count: 1 },
  ]);
  assert.deepEqual(signIns, [], 'the sign-in stays');
  assert.equal(tables.clerk_profiles.length, 2, 'nothing was removed');
  assert.equal(tables.orders.find((o) => o.id === 'ord-done')?.recipient_name, 'Aminata');
});

test('money a seller or an artisan has earned stops it until it is taken out', async () => {
  seed();
  const wallet = async () => (await findDeletionBlockers(me)).map((blocker) => blocker.code);
  tables.seller_wallet_credits.push({ order_id: 'ord-x', seller_id: 'listing-chair', amount_sle: 80 });
  assert.deepEqual(await wallet(), ['MONEY_IN_WALLET']);
  tables.seller_withdrawals.push({ id: 'w1', owner_id: ME, amount_sle: 80, status: 'pending' });
  assert.deepEqual(await wallet(), ['MONEY_IN_WALLET'], 'asked for, but not sent yet');
  tables.seller_withdrawals[0].status = 'paid';
  assert.deepEqual(await wallet(), []);

  // A job she finished whose payment DealGuard still holds.
  tables.orders.push({ id: 'job-1', buyer_id: someoneElse, order_status: 'delivered', escrow_status: 'held' });
  tables.order_items.push({ order_id: 'job-1', store_id: 'srv-mine', quantity: 1, unit_price_sle: 90, fulfillment_status: 'delivered' });
  assert.deepEqual(await wallet(), ['MONEY_IN_WALLET']);
});

test('a staff account is closed by ABU, not from the shop', async () => {
  seed();
  assert.deepEqual(await findDeletionBlockers({ id: ME, isStaff: true }), [{ code: 'STAFF_ACCOUNT', count: 1 }]);
});

test('deleting removes the person and keeps the sale without them', async () => {
  seed();
  const signIns: string[] = [];
  const result = await deleteAccount(me, async (id) => signIns.push(id));
  assert.ok(result.ok);
  assert.deepEqual(result.summary, { ordersCleared: 2, reviewsRemoved: 3, notificationsRemoved: 1, bookingsCleared: 3, listingsRemoved: 2, applicationsRemoved: 1 });
  assert.deepEqual(signIns, [ME]);

  const kept = tables.orders.find((o) => o.id === 'ord-done')!;
  assert.deepEqual(
    [kept.buyer_id, kept.buyer_email, kept.recipient_name, kept.phone, kept.street_address, kept.landmark],
    [null, null, '', '', '', null],
  );
  assert.equal(kept.total_sle, 500, 'the store keeps what was sold and for how much');
  assert.equal(tables.order_items[0].title, 'Solar lamp');
  assert.equal(tables.order_payments.find((p) => p.order_id === 'ord-done')?.phone, '', 'phone is a required column');
  assert.equal(tables.order_payments.find((p) => p.order_id === 'ord-done')?.amount_sle, 500);
  assert.equal(tables.disputes.length, 1, 'disputes stay with the order');

  assert.deepEqual(tables.clerk_profiles.map((p) => p.clerk_id), [someoneElse]);
  assert.equal(tables.notifications.some((n) => n.user_id === ME), false);

  // The other side keeps what the job was, its price and its date; open requests are closed.
  const [done, asked, received, theirs] = tables.service_bookings;
  assert.deepEqual([done.service_title, done.price, done.status, done.artisan_id], ['Fix taps', 300, 'completed', someoneElse]);
  assert.deepEqual([asked.status, asked.closed_by], ['cancelled', 'customer']);
  assert.deepEqual([received.status, received.artisan_id, received.artisan_email, received.customer_name], ['declined', null, null, 'Bob']);
  assert.deepEqual([theirs.status, theirs.customer_name], ['requested', 'Bob'], "other people's bookings are untouched");
  assert.deepEqual(
    tables.notifications.map((n) => n.body),
    ['Welcome', '1 × Solar lamp is paid for.', 'The customer no longer needs Fix taps.', 'Fix taps. You can book another artisan any time.'],
    'who was waiting is told, and messages that named her are gone',
  );
  assert.doesNotMatch(JSON.stringify(tables), /Aminata|a@example\.com|76 ?000 ?000|Wilkinson/, 'nothing says who she was');
  assert.deepEqual(tables.service_reviews.map((r) => r.id), ['sr-other']);
  assert.deepEqual(tables.product_reviews.map((r) => r.buyer_id), [someoneElse]);
  assert.equal(tables.order_reviews.length, 0);
  assert.deepEqual(tables.store_submissions.map((s) => s.id), ['sub-other']);

  const other = tables.orders.find((o) => o.id === 'ord-other')!;
  assert.equal(other.recipient_name, 'Bob', "other people's orders are untouched");
  assert.equal(tables.order_payments.find((p) => p.order_id === 'ord-other')?.phone, '+23277000000');
});

test('if the sign-in cannot be deleted, it says so, and trying again finishes the job', async () => {
  seed();
  await assert.rejects(
    deleteAccount(me, async () => {
      throw new Error('Clerk is down');
    }),
    /Could not delete your sign-in: Clerk is down/,
  );
  const again = await deleteAccount(me, noSignIn);
  assert.ok(again.ok);
});

test('the public page and the account screen describe the same rules as the code', () => {
  const words = fs.readFileSync(new URL('../src/lib/accountDeletion.ts', import.meta.url), 'utf8');
  const server = fs.readFileSync(new URL('../server/accountDeletion.ts', import.meta.url), 'utf8');
  for (const code of ['STAFF_ACCOUNT', 'ORDER_IN_PROGRESS', 'LIVE_STORE', 'LISTING_SALE_IN_PROGRESS', 'MONEY_IN_WALLET']) {
    assert.match(words, new RegExp(`${code}: \\{`), `${code} has words for the shopper`);
    assert.match(server, new RegExp(`'${code}'`), `${code} is checked by the server`);
  }
  assert.doesNotMatch(words, /\byears?\b|\bdays?\b/, 'no keeping period is promised: nothing personal is kept');
});

test('the app store listings point at the two pages, and the shop serves them', async () => {
  const { PAGE_META } = await import('../src/lib/pageMeta.ts');
  assert.equal(PAGE_META.privacy.path, '/privacy');
  assert.equal(PAGE_META['delete-account'].path, '/delete-account');
  const listing = fs.readFileSync(new URL('../mobile/store/LISTING.md', import.meta.url), 'utf8');
  assert.match(listing, /https:\/\/www\.abumarketplace\.shop\/privacy\b/);
  assert.match(listing, /https:\/\/www\.abumarketplace\.shop\/delete-account\b/);
  const policy = fs.readFileSync(new URL('../src/data/legal/legalDocs.ts', import.meta.url), 'utf8');
  assert.match(policy, /abumarketplace\.shop\/delete-account/, 'the privacy policy says how to delete an account');
  assert.doesNotMatch(policy, /privacy@abu-marketplace\.sl/, 'no made-up mailbox');
});
