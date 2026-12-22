import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { fakeDatabase, supabaseExports } from './helpers/fakeDatabase.ts';

/**
 * Rating a delivered order puts the buyer's stars and comment on each product in it and on
 * each store that sold in it; rating again replaces the vote instead of adding one. Runs the
 * real review code against an in-memory stand-in for the Supabase tables.
 */

const { client, tables } = fakeDatabase(
  { orders: [], order_items: [], order_reviews: [], product_reviews: [], store_submissions: [] },
  { unique: { order_reviews: ['order_id', 'store_id'], product_reviews: ['order_id', 'product_id'] } },
);
mock.module(new URL('../server/supabase.ts', import.meta.url).href, { namedExports: supabaseExports(client) });

const { recordOrderRating, productRatings, productReviewFeed, storeRatings } = await import('../server/reviews.ts');
const { honestListing, shopOrder } = await import('../server/listings.ts');

tables.orders.push(
  { id: 'ord-1', buyer_id: 'buyer-a', order_status: 'delivered' },
  { id: 'ord-2', buyer_id: 'buyer-b', order_status: 'delivered' },
  { id: 'ord-3', buyer_id: 'buyer-c', order_status: 'shipped' },
);
tables.order_items.push(
  { order_id: 'ord-1', product_id: 'prod-lamp', store_id: 'store-bo' },
  { order_id: 'ord-1', product_id: 'prod-rice', store_id: null },
  { order_id: 'ord-1', product_id: 'prod-lamp', store_id: 'store-bo' },
  { order_id: 'ord-2', product_id: 'prod-lamp', store_id: 'store-bo' },
  { order_id: 'ord-3', product_id: 'prod-lamp', store_id: 'store-bo' },
);

test('a delivered order rates every product in it once, and the store', async () => {
  const result = await recordOrderRating({ orderId: 'ord-1', buyerId: 'buyer-a', rating: 4, comment: '  Bright lamp  ' });
  assert.deepEqual(result.productIds.sort(), ['prod-lamp', 'prod-rice']);
  assert.equal(tables.product_reviews.length, 2);
  assert.equal(tables.product_reviews[0].comment, 'Bright lamp');
  assert.equal((await storeRatings(['store-bo'])).get('store-bo')?.count, 1);
});

test('rating again replaces the vote; averages and the feed reflect real buyers only', async () => {
  await recordOrderRating({ orderId: 'ord-1', buyerId: 'buyer-a', rating: 5 });
  await recordOrderRating({ orderId: 'ord-2', buyerId: 'buyer-b', rating: 2, comment: 'Arrived late' });
  const ratings = await productRatings();
  assert.deepEqual(ratings.get('prod-lamp'), { rating: 3.5, count: 2 });
  assert.deepEqual(ratings.get('prod-rice'), { rating: 5, count: 1 });
  const feed = await productReviewFeed('prod-lamp');
  assert.equal(feed.length, 2);
  assert.ok(feed.every((r) => !('buyer_id' in r) && !('buyerId' in r)), 'no buyer identity in the public feed');
});

test('only the buyer, and only after delivery', async () => {
  await assert.rejects(recordOrderRating({ orderId: 'ord-1', buyerId: 'someone-else', rating: 5 }), /different account/);
  await assert.rejects(recordOrderRating({ orderId: 'ord-3', buyerId: 'buyer-c', rating: 5 }), /delivered/);
  await assert.rejects(recordOrderRating({ orderId: 'ord-2', buyerId: 'buyer-b', rating: 9 }), /between 1 and 5/);
});

test('sellers cannot rate what they sell, and nobody rates what never arrived', async () => {
  tables.store_submissions.push({ id: 's', owner_id: 'seller-bo', kind: 'store', status: 'approved', created_store_id: 'store-bo', name: 'Bo Solar' });
  tables.orders.push(
    { id: 'ord-4', buyer_id: 'seller-bo', order_status: 'delivered' },
    { id: 'ord-5', buyer_id: 'seller-bo', order_status: 'delivered' },
    { id: 'ord-6', buyer_id: 'buyer-d', order_status: 'completed' },
  );
  tables.order_items.push(
    { order_id: 'ord-4', product_id: 'prod-lamp', store_id: 'store-bo' },
    { order_id: 'ord-5', product_id: 'prod-lamp', store_id: 'store-bo' },
    { order_id: 'ord-5', product_id: 'prod-soap', store_id: 'store-kenema' },
    { order_id: 'ord-6', product_id: 'prod-soap', store_id: 'store-kenema' },
    { order_id: 'ord-6', product_id: 'prod-lamp', store_id: 'store-bo', fulfillment_status: 'cancelled' },
  );
  await assert.rejects(recordOrderRating({ orderId: 'ord-4', buyerId: 'seller-bo', rating: 5 }), /cannot review what you sell yourself/);
  // On an order from two stores, only the other store is rated.
  assert.deepEqual((await recordOrderRating({ orderId: 'ord-5', buyerId: 'seller-bo', rating: 5 })).storeIds, ['store-kenema']);
  assert.deepEqual((await recordOrderRating({ orderId: 'ord-6', buyerId: 'buyer-d', rating: 1 })).productIds, ['prod-soap']);
});

test('listings show real averages and nothing made up', () => {
  const product = { id: 'prod-lamp', priceSLE: 100, rating: 5, reviewCount: 99, sellerLocation: 'Bo' } as any;
  assert.equal(honestListing(product).reviewCount, 0);
  const real = honestListing(product, { rating: 3.5, count: 2 });
  assert.equal(real.rating, 3.5);
  assert.equal(real.reviewCount, 2);
});

test('the shop shows what can be bought first, and the newest before the oldest', () => {
  const item = (id: string, stockCount: number, listedAt?: string) => ({ id, stockCount, listedAt }) as any;
  const shown = shopOrder([
    item('old', 3, '2026-11-01T10:00:00Z'),
    item('sold-out', 0, '2026-12-20T10:00:00Z'),
    item('new', 1, '2026-12-19T10:00:00Z'),
    item('undated', 2),
  ]);
  assert.deepEqual(shown.map((product) => product.id), ['new', 'old', 'undated', 'sold-out']);
});
