import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { fakeDatabase, supabaseExports, type Row } from './helpers/fakeDatabase.ts';

/** Putting one item up for sale, changing something that is live, and taking it down. */

const submission = (id: unknown) => db.tables.store_submissions.find((row) => row.id === id)!;
const db = fakeDatabase(
  {},
  {
    steps: {
      edit_listing: ({ p_submission_id, p_patch }) => {
        const row = submission(p_submission_id);
        row.payload = { ...row.payload, ...p_patch };
        return row.payload;
      },
    },
  },
);
mock.module(new URL('../server/supabase.ts', import.meta.url).href, { namedExports: supabaseExports(db.client) });

const { ListingError, editListing, takeDownListing } = await import('../server/listingManager.ts');
const { approvedListings, invalidateApprovedCache } = await import('../server/storeSubmissions.ts');
const { validateItem } = await import('../src/lib/itemForm.ts');

const owner = { id: 'seller', isAdmin: false };
const staff = { id: 'staff', isAdmin: true };
const refused = (status: number, words: RegExp) => (error: unknown) => error instanceof ListingError && error.status === status && words.test(error.message);

beforeEach(() => {
  invalidateApprovedCache();
  const row = (id: string, kind: string, payload: Row) => ({
    id: `sub-${id}`, kind, status: 'approved', owner_id: 'seller', name: payload.title, created_store_id: id, payload: { id, ...payload },
    reviewed_at: '2026-12-01T10:00:00Z', created_at: '2026-12-01T09:00:00Z',
  });
  Object.assign(db.tables, {
    notifications: [],
    store_submissions: [
      row('mp-lamp', 'product', { title: 'Lamp', priceSLE: 100, originalPriceSLE: 100, stockCount: 3, category: 'Home & Living', image: 'https://img/lamp.webp' }),
      row('srv-taps', 'service', { title: 'Fix taps', calloutFeeSLE: 100, phone: '+23288123456', isAvailableNow: true, country: 'SL' }),
    ],
    products: [{ id: 'prod-store', title: 'Rice 25kg', description: '', price_sle: 500, stock_count: 9, is_active: true, seller_id: 'shopkeeper' }],
  });
});

test('an owner changes the price, the stock and the words, never what ABU approved', async () => {
  const changed = await editListing('mp-lamp', { priceSLE: '89.999', stockCount: 0, description: 'Bright', title: 'Gold bar', image: 'https://img/gold.webp', category: 'Others' }, owner);
  assert.deepEqual(changed, { id: 'mp-lamp', priceSLE: 90, originalPriceSLE: 90, stockCount: 0, description: 'Bright' });
  // The shop shows it at once.
  const [live] = await approvedListings<any>('product');
  assert.deepEqual([live.title, live.image, live.priceSLE, live.stockCount], ['Lamp', 'https://img/lamp.webp', 90, 0]);

  await editListing('srv-taps', { isAvailableNow: false, phone: '076 123 456', calloutFeeSLE: 150 }, owner);
  const { payload } = submission('sub-srv-taps');
  assert.deepEqual([payload.isAvailableNow, payload.phone, payload.whatsapp, payload.calloutFeeSLE], [false, '+23276123456', '+23276123456', 150]);
});

test('a change that makes no sense is refused in words, and nothing is saved', async () => {
  const wrong: Array<[string, Row, RegExp]> = [
    ['mp-lamp', { priceSLE: 0 }, /price greater than zero/],
    ['mp-lamp', { priceSLE: 'free' }, /price greater than zero/],
    ['mp-lamp', { stockCount: 1.5 }, /whole number/],
    ['mp-lamp', { stockCount: -1 }, /whole number/],
    ['mp-lamp', { title: 'Gold bar' }, /nothing to change/],
    ['srv-taps', { calloutFeeSLE: 5 }, /fee of at least 10/],
    ['srv-taps', { phone: '12' }, /mobile number like/],
    ['srv-taps', { description: 'Taps' }, /Describe the work/],
  ];
  for (const [id, body, words] of wrong) await assert.rejects(editListing(id, body, owner), refused(400, words), JSON.stringify(body));
  assert.deepEqual(db.calls, db.calls.filter((call) => call.step !== 'edit_listing' || call.args.p_submission_id !== 'sub-mp-lamp' || call.args.p_patch.priceSLE === 90));
});

test('someone else’s listing cannot be changed or taken down, nor a store’s product by its address', async () => {
  const stranger = { id: 'stranger', isAdmin: false };
  for (const [id, who] of [['mp-lamp', stranger], ['prod-store', owner], ['gone', owner]] as const) {
    await assert.rejects(editListing(id, { priceSLE: 1 }, who), refused(404, /not on ABU any more/));
    await assert.rejects(takeDownListing(id, who), refused(404, /not on ABU any more/));
  }
  assert.equal(db.tables.products[0].price_sle, 500);
});

test('staff can correct a title or a photo, on a single item and in a store', async () => {
  await editListing('mp-lamp', { title: 'Solar lamp', image: 'https://img/new.webp' }, staff);
  assert.deepEqual([submission('sub-mp-lamp').payload.title, submission('sub-mp-lamp').payload.image], ['Solar lamp', 'https://img/new.webp']);
  await assert.rejects(editListing('mp-lamp', { image: 'javascript:alert(1)' }, staff), refused(400, /https/));
  await editListing('prod-store', { title: 'Rice 50kg', priceSLE: 900 }, staff);
  const [product] = db.tables.products;
  assert.deepEqual([product.title, product.price_sle, product.original_price_sle, product.stock_count], ['Rice 50kg', 900, 900, 9]);
});

test('taking a listing down removes it from the shop once, and the seller hears why when ABU does it', async () => {
  assert.deepEqual(await takeDownListing('mp-lamp', owner), { title: 'Lamp' });
  assert.deepEqual(await approvedListings('product'), []);
  assert.equal(submission('sub-mp-lamp').review_note, 'Taken down by you.');
  await assert.rejects(takeDownListing('mp-lamp', owner), refused(404, /not on ABU any more/));
  assert.equal(db.tables.notifications.length, 0);

  await takeDownListing('srv-taps', staff, 'The number does not answer.');
  await takeDownListing('prod-store', staff);
  assert.equal(db.tables.products[0].is_active, false);
  assert.deepEqual(db.tables.notifications.map((row) => [row.user_id, row.body]), [
    ['seller', '"Fix taps" is no longer on ABU. The number does not answer. Contact support if you have a question.'],
    ['shopkeeper', '"Rice 25kg" is no longer on ABU. Contact support if you have a question.'],
  ]);
});

test('an item for sale has a photo, a price, some stock and someone to call', () => {
  const item = { title: 'Lamp', image: 'https://img/lamp.webp', price: '100', stock: '3', sellerName: 'Aminata', phone: '076 123 456', place: 'Lumley' };
  assert.deepEqual(validateItem(item), {});
  assert.deepEqual(validateItem({ ...item, phone: '+233 24 123 4567' }, 'GH'), {});
  const empty = validateItem({ title: ' ', image: '', price: '0', stock: '0', sellerName: '', phone: '', place: '' });
  assert.deepEqual(Object.keys(empty).sort(), ['image', 'phone', 'place', 'price', 'sellerName', 'stock', 'title']);
  assert.ok(validateItem({ ...item, stock: '2.5' }).stock);
  assert.ok(validateItem({ ...item, price: 'ten' }).price);
});
