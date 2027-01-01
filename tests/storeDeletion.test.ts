import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { fakeDatabase, supabaseExports, type Row } from './helpers/fakeDatabase.ts';

/**
 * A seller deleting their own store: nothing unfinished may be left behind, the shop loses the
 * store and its products, and the seller's money still adds up afterwards.
 * Runs the real deletion code against an in-memory stand-in for the Supabase tables.
 */
const db = fakeDatabase({}, {});
mock.module(new URL('../server/supabase.ts', import.meta.url).href, { namedExports: supabaseExports(db.client) });
mock.method(console, 'error', () => {});

const { StoreDeletionError, deleteStore, findStoreDeletionBlockers } = await import('../server/storeDeletion.ts');
const { earningIdsForOwner } = await import('../server/sellers.ts');
const { defaultWalletStore, walletSummary } = await import('../server/sellerWallet.ts');
const { buildStoreDeletedEmail } = await import('../server/mailer.ts');
const { buildApplicationInbox } = await import('../src/lib/applicationInbox.ts');

const ME = 'seller-me';
const STORE = 'store-11111111';
const { tables } = db;
let mails: Row[];
const tellOwner: any = async (mail: Row) => (mails.push(mail), { status: 'sent' });
const remove = (name = 'Kissy Electronics') => deleteStore(ME, name, tellOwner);
const myStore = () => tables.store_submissions.find((row) => row.id === '11111111-aaaa')!;

const sale = (order: string, status: string, store = STORE): Row => ({ order_id: order, store_id: store, title: 'Lamp', quantity: 1, unit_price_sle: 100, fulfillment_status: status });
const withdrawal = (amount: number, status: string): Row => ({
  id: `wd-${amount}-${status}`, owner_id: ME, amount_sle: amount, status, destination: 'orange', account: '076000000', created_at: '2026-12-20T10:00:00Z',
});

beforeEach(() => {
  mails = [];
  db.broken.clear();
  Object.assign(tables, {
    store_submissions: [
      {
        id: '11111111-aaaa', kind: 'store', status: 'approved', owner_id: ME, owner_email: 'me@example.com', owner_name: 'Aminata', name: 'Kissy Electronics',
        slug: 'kissy-electronics', phone: '076000000', tagline: 'Lights', description: 'Lamps and more', logo: '/logo.png', payout_provider: 'orange',
        payout_phone: '076000000', created_store_id: STORE, reviewed_at: '2026-12-01T10:00:00Z', created_at: '2026-11-30T10:00:00Z', review_note: null,
      },
      { id: '22222222-bbbb', kind: 'store', status: 'approved', owner_id: 'seller-other', owner_email: 'o@example.com', name: 'Other', slug: 'other', created_store_id: 'store-other' },
    ],
    products: [
      { id: 'lamp', store_id: STORE, is_active: true },
      { id: 'old-lamp', store_id: STORE, is_active: false },
      { id: 'rice', store_id: 'store-other', is_active: true },
    ],
    vendor_stores: [{ id: STORE }, { id: 'store-other' }],
    orders: [{ id: 'done', escrow_status: 'released' }, { id: 'open', escrow_status: null }, { id: 'held', escrow_status: 'held' }],
    order_items: [sale('done', 'delivered'), sale('gone', 'cancelled'), sale('open', 'placed', 'store-other')],
    disputes: [],
    seller_wallet_credits: [{ id: 1, seller_id: STORE, order_id: 'done', amount_sle: 100, created_at: '2026-12-10T10:00:00Z' }],
    seller_withdrawals: [withdrawal(100, 'paid')],
  });
});

test('a finished store goes: its page and products leave the shop, and the owner is told', async () => {
  assert.deepEqual(await findStoreDeletionBlockers(ME), []);
  const result = await remove('  kissy electronics ');
  assert.deepEqual(result, { ok: true, storeName: 'Kissy Electronics', productsRemoved: 2, emailed: true });
  assert.deepEqual(tables.products.map((row) => row.id), ['rice'], 'only this store loses its products');
  assert.deepEqual(tables.vendor_stores.map((row) => row.id), ['store-other']);
  const { status, review_note, logo, description, tagline, payout_provider, payout_phone, name, phone } = myStore();
  assert.deepEqual([status, review_note], ['rejected', 'Taken down by you.']);
  assert.deepEqual([logo, description, tagline, payout_provider, payout_phone], [null, null, null, null, null]);
  assert.deepEqual([name, phone], ['Kissy Electronics', '076000000'], 'a buyer with an old order can still be helped');
  assert.deepEqual(mails, [{ to: 'me@example.com', ownerName: 'Aminata', storeName: 'Kissy Electronics', productsRemoved: 2 }]);
  assert.equal(tables.store_submissions[1].status, 'approved');
  // There is nothing left to delete.
  await assert.rejects(remove(), (error: unknown) => error instanceof StoreDeletionError && error.status === 404);
});

test('what the old store paid out is not taken from the next store', async () => {
  await remove();
  tables.store_submissions.push({ id: '33333333-cccc', kind: 'store', status: 'approved', owner_id: ME, name: 'Second try', created_store_id: 'store-33333333' });
  tables.seller_wallet_credits.push({ id: 2, seller_id: 'store-33333333', order_id: 'new', amount_sle: 80, created_at: '2027-01-05T10:00:00Z' });
  const wallet = await walletSummary(defaultWalletStore(), ME, await earningIdsForOwner(ME));
  assert.deepEqual([wallet.earnedSLE, wallet.withdrawnSLE, wallet.availableSLE], [180, 100, 80]);
});

test('unfinished orders, open reports and money each keep the store open, all named at once', async () => {
  tables.order_items.push(sale('a', 'placed'), sale('a', 'placed'), sale('b', 'dispatched'));
  tables.disputes.push({ id: 'd1', order_id: 'done', status: 'open' }, { id: 'd2', order_id: 'open', status: 'open' });
  tables.seller_wallet_credits.push({ id: 3, seller_id: STORE, order_id: 'x', amount_sle: 50, created_at: '2026-12-11T10:00:00Z' });
  const blockers = [
    { code: 'SALE_IN_PROGRESS', count: 2 },
    { code: 'REPORT_OPEN', count: 1 },
    { code: 'MONEY_IN_WALLET', count: 1 },
  ];
  assert.deepEqual(await findStoreDeletionBlockers(ME), blockers);
  assert.deepEqual(await remove(), { ok: false, blockers });
  assert.deepEqual([myStore().status, tables.products.length, tables.products[0].is_active, mails.length], ['approved', 3, true, 0], 'and nothing changed');
  // A report that was settled no longer counts.
  tables.disputes[0].status = 'resolved';
  assert.deepEqual((await findStoreDeletionBlockers(ME)).map((blocker) => blocker.code), ['SALE_IN_PROGRESS', 'MONEY_IN_WALLET']);
});

test('money on its way, or held by DealGuard, counts; a few leones that cannot be taken out do not', async () => {
  const blocked = async () => (await findStoreDeletionBlockers(ME)).map((blocker) => blocker.code);
  tables.seller_wallet_credits[0].amount_sle = 109.99;
  assert.deepEqual(await blocked(), [], 'less than the smallest withdrawal');
  tables.seller_wallet_credits[0].amount_sle = 110;
  assert.deepEqual(await blocked(), ['MONEY_IN_WALLET']);
  tables.seller_wallet_credits[0].amount_sle = 100;
  for (const status of ['pending', 'sending']) {
    tables.seller_withdrawals = [withdrawal(100, status)];
    assert.deepEqual(await blocked(), ['MONEY_IN_WALLET'], status);
  }
  tables.seller_withdrawals = [withdrawal(100, 'paid')];
  tables.order_items.push(sale('held', 'delivered'));
  assert.deepEqual(await blocked(), ['MONEY_IN_WALLET'], 'delivered, but the buyer has not confirmed');
});

test('the store name has to be typed', async () => {
  for (const wrong of ['', '   ', 'kissy', 'Other']) {
    await assert.rejects(remove(wrong), (error: unknown) => error instanceof StoreDeletionError && error.status === 400 && /Type "Kissy Electronics"/.test(error.message));
  }
  assert.deepEqual([myStore().status, tables.products.length], ['approved', 3]);
});

test('an order that comes in at the last moment stops it, and the products go back on sale', async () => {
  const from = db.client.from;
  // The order lands just as the products come off sale.
  const late = mock.method(db.client, 'from', (table: string) => {
    if (table === 'products' && !tables.order_items.some((row) => row.order_id === 'late')) tables.order_items.push(sale('late', 'placed'));
    return from(table);
  });
  try {
    assert.deepEqual(await remove(), { ok: false, blockers: [{ code: 'SALE_IN_PROGRESS', count: 1 }] });
  } finally {
    late.mock.restore();
  }
  assert.deepEqual(tables.products.map((row) => [row.id, row.is_active]), [['lamp', true], ['old-lamp', false], ['rice', true]]);
  assert.equal(myStore().status, 'approved');
});

test('a check that cannot be made deletes nothing, and a failed email undoes nothing', async () => {
  for (const table of ['order_items', 'disputes', 'seller_withdrawals', 'products']) {
    db.broken.add(table);
    await assert.rejects(remove(), /Could not/, table);
    db.broken.clear();
    assert.deepEqual([myStore().status, tables.products.length], ['approved', 3], table);
  }
  const result = await deleteStore(ME, 'Kissy Electronics', async () => { throw new Error('mail is down'); });
  assert.deepEqual([result.ok, result.ok && result.emailed, myStore().status], [true, false, 'rejected']);
});

test('a store approved before its id was written down keeps its sales too', async () => {
  myStore().created_store_id = null;
  assert.equal((await remove()).ok, true);
  assert.equal(myStore().created_store_id, STORE);
  assert.deepEqual(await earningIdsForOwner(ME), [STORE]);
});

test('the email and the inbox say the owner did it, not that ABU turned them down', async () => {
  const mail = buildStoreDeletedEmail({ to: 'me@example.com', ownerName: 'Aminata', storeName: 'Lamps <b>& Co</b>', productsRemoved: 1 });
  assert.match(mail.subject, /^Your store has been deleted: Lamps/);
  assert.match(mail.html, /Lamps &lt;b&gt;&amp; Co&lt;\/b&gt;<\/strong> and its 1 product are/);
  assert.match(mail.text, /If you did not do this, call or WhatsApp us/);
  await remove();
  const [news] = buildApplicationInbox([myStore() as any], {});
  assert.deepEqual([news.title, /You deleted your store “Kissy Electronics”/.test(news.body)], ['Store deleted', true]);
  const [listing] = buildApplicationInbox([{ ...myStore(), kind: 'product', name: 'Lamp' } as any], {});
  assert.deepEqual([listing.title, listing.body], ['Listing taken down', 'You took down your product listing “Lamp”.']);
});
