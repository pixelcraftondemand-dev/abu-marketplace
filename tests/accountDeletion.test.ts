import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mock, test } from 'node:test';

/**
 * Deleting an account removes the person and keeps the stores' sales records without them, and
 * refuses while an order is on its way, a store is live or a sale of their listing is undelivered.
 * Runs the real deletion code against an in-memory stand-in for the Supabase tables.
 */

type Row = Record<string, any>;
let tables: Record<string, Row[]> = {};

function query(table: string) {
  const filters: Array<(row: Row) => boolean> = [];
  let action: { kind: 'select' } | { kind: 'update'; values: Row } | { kind: 'delete' } = { kind: 'select' };
  const run = () => {
    const rows = (tables[table] ??= []);
    const hit = rows.filter((row) => filters.every((keep) => keep(row)));
    if (action.kind === 'update') for (const row of hit) Object.assign(row, (action as { values: Row }).values);
    if (action.kind === 'delete') tables[table] = rows.filter((row) => !hit.includes(row));
    return hit.map((row) => ({ ...row }));
  };
  const builder: any = {
    select: () => builder,
    update: (values: Row) => ((action = { kind: 'update', values }), builder),
    delete: () => ((action = { kind: 'delete' }), builder),
    eq: (col: string, value: unknown) => (filters.push((row) => row[col] === value), builder),
    in: (col: string, values: unknown[]) => (filters.push((row) => values.includes(row[col])), builder),
    then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
      Promise.resolve({ data: run(), error: null }).then(resolve, reject),
  };
  return builder;
}

mock.module(new URL('../server/supabase.ts', import.meta.url).href, {
  namedExports: { isSupabaseConfigured: () => true, supabaseAdmin: { from: (table: string) => query(table) } },
});

const { deleteAccount, findDeletionBlockers } = await import('../server/accountDeletion.ts');

const ME = 'user_me';
const someoneElse = 'user_other';

function seed() {
  tables = {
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
    notifications: [{ id: 'n1', user_id: ME }, { id: 'n2', user_id: someoneElse }],
    service_bookings: [
      { id: 'bk-sent', customer_id: ME, artisan_id: someoneElse, customer_phone: '+23276000000' },
      { id: 'bk-received', customer_id: someoneElse, artisan_id: ME, customer_phone: '+23277000000' },
      { id: 'bk-other', customer_id: someoneElse, artisan_id: 'user_third', customer_phone: '+23277000000' },
    ],
    store_submissions: [
      { id: 'sub-pending', owner_id: ME, kind: 'store', status: 'pending', created_store_id: null },
      { id: 'sub-listing', owner_id: ME, kind: 'product', status: 'approved', created_store_id: 'listing-chair' },
      { id: 'sub-other', owner_id: someoneElse, kind: 'store', status: 'approved', created_store_id: 'store-bo' },
    ],
    products: [{ id: 'p-other', seller_id: someoneElse }],
    vendor_stores: [{ id: 'store-bo', owner_id: someoneElse }],
    merchant_entitlements: [],
    disputes: [{ id: 'd1', order_id: 'ord-done', opened_by: ME, reason: 'Late' }],
  };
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
    { id: 'ord-open-2', buyer_id: ME, order_status: 'delivered' },
  );
  tables.store_submissions.push({ id: 'sub-live', owner_id: ME, kind: 'store', status: 'approved', created_store_id: 'store-mine' });
  tables.order_items.push({ order_id: 'ord-other', store_id: 'listing-chair', fulfillment_status: 'placed' });
  const signIns: string[] = [];
  const result = await deleteAccount(me, async (id) => signIns.push(id));
  assert.equal(result.ok, false);
  assert.deepEqual(!result.ok && result.blockers, [
    { code: 'ORDER_IN_PROGRESS', count: 2 },
    { code: 'LIVE_STORE', count: 1 },
    { code: 'LISTING_SALE_IN_PROGRESS', count: 1 },
  ]);
  assert.deepEqual(signIns, [], 'the sign-in stays');
  assert.equal(tables.clerk_profiles.length, 2, 'nothing was removed');
  assert.equal(tables.orders.find((o) => o.id === 'ord-done')?.recipient_name, 'Aminata');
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
  assert.deepEqual(result.summary, { ordersCleared: 2, reviewsRemoved: 2, notificationsRemoved: 1, bookingsRemoved: 2, listingsRemoved: 1, applicationsRemoved: 1 });
  assert.deepEqual(signIns, [ME]);

  const kept = tables.orders.find((o) => o.id === 'ord-done')!;
  assert.deepEqual(
    [kept.buyer_id, kept.buyer_email, kept.recipient_name, kept.phone, kept.street_address, kept.landmark],
    [null, null, null, null, null, null],
  );
  assert.equal(kept.total_sle, 500, 'the store keeps what was sold and for how much');
  assert.equal(tables.order_items[0].title, 'Solar lamp');
  assert.equal(tables.order_payments.find((p) => p.order_id === 'ord-done')?.phone, '', 'phone is a required column');
  assert.equal(tables.order_payments.find((p) => p.order_id === 'ord-done')?.amount_sle, 500);
  assert.equal(tables.disputes.length, 1, 'disputes stay with the order');

  assert.deepEqual(tables.clerk_profiles.map((p) => p.clerk_id), [someoneElse]);
  assert.deepEqual(tables.notifications.map((n) => n.id), ['n2']);
  assert.deepEqual(tables.service_bookings.map((b) => b.id), ['bk-other'], 'bookings sent and received go; others stay');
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
  for (const code of ['STAFF_ACCOUNT', 'ORDER_IN_PROGRESS', 'LIVE_STORE', 'LISTING_SALE_IN_PROGRESS']) {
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
