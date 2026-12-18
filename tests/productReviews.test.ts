import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

/**
 * Rating a delivered order puts the buyer's stars and comment on each product in it and on
 * each store that sold in it; rating again replaces the vote instead of adding one. Runs the
 * real review code against an in-memory stand-in for the Supabase tables.
 */

type Row = Record<string, any>;
const tables: Record<string, Row[]> = { orders: [], order_items: [], order_reviews: [], product_reviews: [] };
const keys: Record<string, string[]> = { order_reviews: ['order_id', 'store_id'], product_reviews: ['order_id', 'product_id'] };

function query(table: string) {
  const filters: Array<(row: Row) => boolean> = [];
  let upserting: Row[] | null = null;
  const run = () => {
    if (upserting) {
      for (const row of upserting) {
        const same = (r: Row) => keys[table].every((k) => r[k] === row[k]);
        const at = tables[table].findIndex(same);
        if (at >= 0) tables[table][at] = row;
        else tables[table].push(row);
      }
      return [];
    }
    return tables[table].filter((row) => filters.every((keep) => keep(row)));
  };
  const builder: any = {
    select: () => builder,
    order: () => builder,
    limit: () => builder,
    eq: (col: string, value: unknown) => (filters.push((row) => row[col] === value), builder),
    in: (col: string, values: unknown[]) => (filters.push((row) => values.includes(row[col])), builder),
    upsert: (rows: Row[]) => ((upserting = rows), builder),
    maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
    then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
      Promise.resolve({ data: run(), error: null }).then(resolve, reject),
  };
  return builder;
}

mock.module(new URL('../server/supabase.ts', import.meta.url).href, {
  namedExports: { isSupabaseConfigured: () => true, supabaseAdmin: { from: (table: string) => query(table) } },
});

const { recordOrderRating, productRatings, productReviewFeed, storeRatings } = await import('../server/reviews.ts');
const { honestListing } = await import('../server/listings.ts');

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

test('listings show real averages and nothing made up', () => {
  const product = { id: 'prod-lamp', priceSLE: 100, rating: 5, reviewCount: 99, sellerLocation: 'Bo' } as any;
  assert.equal(honestListing(product).reviewCount, 0);
  const real = honestListing(product, { rating: 3.5, count: 2 });
  assert.equal(real.rating, 3.5);
  assert.equal(real.reviewCount, 2);
});
