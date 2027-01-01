import assert from 'node:assert/strict';
import test from 'node:test';
import type { LocationNode, Order, Product } from '../src/types.ts';
import {
  OrderRequestError,
  placeOrder,
  sellableCatalog,
  toApiOrder,
  type PersistedOrder,
  type PricedOrderLine,
  type StoredOrderRow,
} from '../server/orders.ts';

const freetown: LocationNode = {
  id: 'freetown-central',
  name: 'Freetown (Central / CBD)',
  province: 'Western Area',
  transitTime: 'Same-Day (2–4 hrs)',
  deliveryFeeSLE: 15,
  hubName: 'Siaka Stevens Hub',
};

const bo: LocationNode = {
  id: 'bo-city',
  name: 'Bo City',
  province: 'Southern Province',
  transitTime: '24–48 hrs',
  deliveryFeeSLE: 40,
  hubName: 'Bo Provincial Logistics Hub',
};

const LOCATIONS = [freetown, bo];

function product(overrides: Partial<Product> & Pick<Product, 'id' | 'priceSLE'>): Product {
  return {
    title: `Product ${overrides.id}`,
    category: 'Others',
    originalPriceSLE: overrides.priceSLE,
    rating: 5,
    reviewCount: 0,
    soldCount: 0,
    stockCount: 10,
    image: '/products/test.jpg',
    sellerName: 'Test Merchant',
    sellerLocation: 'Freetown',
    isVerifiedSeller: true,
    sellerRating: 5,
    description: '',
    specifications: {},
    features: [],
    ...overrides,
  };
}

const rice = product({ id: 'prod-rice', priceSLE: 120, title: 'Rice 5kg', storeId: 'store_1' });
const lamp = product({ id: 'prod-lamp-uploaded', priceSLE: 80, title: 'Solar Lamp' });

const delivery = {
  recipientName: 'Fatmata Bangura',
  phone: '076 123 456',
  streetAddress: '24 Campbell Street',
  landmark: 'Opposite Cotton Tree',
  destinationId: 'freetown-central',
  paymentMethod: 'cash',
};

/** In-memory stand-in for the order tables. Saving an order takes its stock in the same step. */
function harness(overrides: {
  saveOrder?: (order: PersistedOrder, items: PricedOrderLine[]) => Promise<void>;
  findOrder?: (orderId: string) => Promise<Order | null>;
} = {}) {
  const saved: Array<{ order: PersistedOrder; items: PricedOrderLine[] }> = [];
  const deps = {
    locations: LOCATIONS,
    loadCatalog: async () => [rice, lamp],
    saveOrder:
      overrides.saveOrder ??
      (async (order: PersistedOrder, items: PricedOrderLine[]) => {
        saved.push({ order, items });
      }),
    findOrder: overrides.findOrder ?? (async () => null),
  };
  return { deps, saved };
}

test('the sellable catalog includes approved listings, not just merchant rows', () => {
  const merchant = [rice];
  const approved = [lamp];
  const catalog = sellableCatalog(merchant, approved, []);
  assert.deepEqual(
    catalog.map((item) => item.id).sort(),
    ['prod-lamp-uploaded', 'prod-rice'],
  );
  // A duplicate id from a stale source never shadows the live row.
  const stale = product({ id: 'prod-rice', priceSLE: 999 });
  assert.equal(sellableCatalog(merchant, [stale])[0].priceSLE, 120);
});

test('a Pay on Delivery order is priced, persisted and returned as placed', async () => {
  const { deps, saved } = harness();

  const result = await placeOrder(
    { ...delivery, items: [{ product: rice, quantity: 2 }], buyerId: 'user_1' },
    deps,
  );

  assert.equal(result.duplicate, false);
  assert.equal(result.order.totalSLE, 255); // 2 × 120 + 15 delivery
  assert.equal(result.order.paymentMethod, 'cash');
  assert.equal(result.order.paymentStatus, 'pending_delivery_inspection');
  assert.equal(result.order.orderStatus, 'placed');
  assert.equal(result.order.deliveryFeeSLE, 15);
  assert.equal(result.order.items[0].quantity, 2);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].order.totalSLE, 255);
  assert.equal(saved[0].order.paymentStatus, 'pending_delivery_inspection');
  assert.deepEqual(saved[0].items.map((line) => [line.product.id, line.quantity]), [['prod-rice', 2]]);
});

test('a multi-product order to a different destination keeps the right fee', async () => {
  const { deps, saved } = harness();
  const result = await placeOrder(
    {
      ...delivery,
      destinationId: 'bo-city',
      items: [
        { product: rice, quantity: 1 },
        { product: lamp, quantity: 3 },
      ],
    },
    deps,
  );
  assert.equal(result.order.deliveryFeeSLE, 40);
  assert.equal(result.order.totalSLE, 120 + 240 + 40);
  assert.equal(result.order.items.length, 2);
  assert.equal(saved[0].items.length, 2);
});

test('client-supplied prices are ignored; the catalog price is charged', async () => {
  const { deps } = harness();
  const tampered = { ...rice, priceSLE: 1 };
  const result = await placeOrder(
    { ...delivery, items: [{ product: tampered, quantity: 1 }] },
    deps,
  );
  // The resolver looks the id up in the catalog, so the tampered price never counts.
  assert.equal(result.order.subtotalSLE, 120);
});

test('an unavailable or expired cart item is a fixable 400, not a success', async () => {
  const { deps, saved } = harness();
  await assert.rejects(
    () =>
      placeOrder(
        { ...delivery, items: [{ product: product({ id: 'gone', priceSLE: 10 }), quantity: 1 }] },
        deps,
      ),
    (error: unknown) => {
      assert.ok(error instanceof OrderRequestError);
      assert.equal(error.status, 400);
      assert.equal(error.code, 'ITEM_UNAVAILABLE');
      return true;
    },
  );
  assert.equal(saved.length, 0);
});

test('an empty cart and missing delivery details never reach persistence', async () => {
  const { deps, saved } = harness();
  await assert.rejects(
    () => placeOrder({ ...delivery, items: [] }, deps),
    (error: unknown) => error instanceof OrderRequestError && error.code === 'EMPTY_CART',
  );
  await assert.rejects(
    () => placeOrder({ ...delivery, landmark: '', items: [{ product: rice, quantity: 1 }] }, deps),
    (error: unknown) =>
      error instanceof OrderRequestError &&
      error.code === 'INVALID_DELIVERY_DETAILS' &&
      Boolean(error.fields?.landmark),
  );
  assert.equal(saved.length, 0);
});

test('the last one going to somebody else is a 409 that names it, and nothing is saved', async () => {
  // The number on the page can be minutes old, so only the database decides what is left.
  const scarce = product({ id: 'prod-scarce', priceSLE: 50, title: 'Clay pot', storeId: 'store_1', stockCount: 1 });
  let writes = 0;
  const { deps } = harness({
    saveOrder: async () => {
      writes += 1;
      throw Object.assign(new Error('OUT_OF_STOCK'), { soldOut: 'Clay pot' });
    },
  });
  (deps as any).loadCatalog = async () => [scarce];
  await assert.rejects(
    () => placeOrder({ ...delivery, items: [{ product: scarce, quantity: 3 }] }, deps),
    (error: unknown) => {
      assert.ok(error instanceof OrderRequestError);
      assert.equal(error.status, 409);
      assert.equal(error.code, 'SOLD_OUT');
      assert.match(error.message, /“Clay pot” has just sold out/);
      return true;
    },
  );
  assert.equal(writes, 1, 'a sold-out item is not tried again under a new tracking number');
});

test('two lines for the same product are merged without a units cap', async () => {
  const scarce = product({ id: 'prod-scarce-2', priceSLE: 50, storeId: 'store_1', stockCount: 10 });
  const { deps } = harness();
  (deps as any).loadCatalog = async () => [scarce];
  const result = await placeOrder(
    {
      ...delivery,
      items: [
        { product: scarce, quantity: 6 },
        { product: scarce, quantity: 5 },
      ],
    },
    deps,
  );
  assert.equal(result.order.items.length, 1);
  assert.equal(result.order.items[0].quantity, 11);
});

test('a large quantity is kept whole rather than truncated', async () => {
  const { deps } = harness();
  (deps as any).loadCatalog = async () => [rice];
  const result = await placeOrder(
    { ...delivery, items: [{ product: rice, quantity: 250 }] },
    deps,
  );
  assert.equal(result.order.items[0].quantity, 250);
  assert.equal(result.order.totalSLE, 30015); // 250 × 120 + 15 delivery
});

test('a repeated submission with the same key replays the stored order', async () => {
  const { deps, saved } = harness();
  const first = await placeOrder(
    { ...delivery, items: [{ product: rice, quantity: 1 }], idempotencyKey: 'checkout-key-0001' },
    deps,
  );
  assert.equal(first.duplicate, false);

  // The same key after the order exists: the save is never called again.
  const replayDeps = {
    ...deps,
    findOrder: async (orderId: string) => (orderId === first.order.id ? first.order : null),
  };
  const second = await placeOrder(
    { ...delivery, items: [{ product: rice, quantity: 1 }], idempotencyKey: 'checkout-key-0001' },
    replayDeps,
  );
  assert.equal(second.duplicate, true);
  assert.equal(second.order.id, first.order.id);
  assert.equal(saved.length, 1);
});

test('a duplicate-key race returns the order that won, without writing twice', async () => {
  const existing: Order = {
    id: 'race-order',
    trackingNumber: 'ABU-SL-11111',
    items: [{ product: rice, quantity: 1 }],
    subtotalSLE: 120,
    deliveryFeeSLE: 15,
    totalSLE: 135,
    recipientName: 'Fatmata Bangura',
    phone: '076 123 456',
    destination: freetown,
    streetAddress: '24 Campbell Street',
    landmark: 'Opposite Cotton Tree',
    paymentMethod: 'cash',
    paymentStatus: 'pending_delivery_inspection' as Order['paymentStatus'],
    orderStatus: 'placed',
    placedAt: '10:00 AM',
    estimatedDelivery: freetown.transitTime,
  };
  let writes = 0;
  let lookups = 0;
  const deps = {
    locations: LOCATIONS,
    loadCatalog: async () => [rice],
    saveOrder: async () => {
      writes += 1;
      // The competing request inserted between our check and our insert.
      throw Object.assign(new Error('duplicate key'), { isDuplicate: true });
    },
    findOrder: async () => {
      lookups += 1;
      return lookups === 1 ? null : existing;
    },
  };
  const raced = await placeOrder(
    {
      ...delivery,
      items: [{ product: rice, quantity: 1 }],
      buyerId: 'user_1',
      idempotencyKey: 'race-key-000001',
    },
    deps,
  );
  assert.equal(raced.duplicate, true);
  assert.equal(raced.order.id, existing.id);
  assert.equal(writes, 1);
});

test('a database failure is reported as a failure, never as a placed order', async () => {
  const { deps } = harness({
    saveOrder: async () => {
      throw new Error('connection reset');
    },
  });
  await assert.rejects(
    () => placeOrder({ ...delivery, items: [{ product: rice, quantity: 1 }] }, deps),
    (error: unknown) => {
      assert.ok(error instanceof OrderRequestError);
      assert.equal(error.status, 503);
      assert.equal(error.code, 'ORDER_NOT_SAVED');
      return true;
    },
  );
});

test('a tracking-number collision retries instead of failing the checkout', async () => {
  let writes = 0;
  const { deps } = harness({
    saveOrder: async () => {
      writes += 1;
      if (writes === 1) {
        throw Object.assign(new Error('duplicate key'), { isDuplicate: true });
      }
    },
  });
  const result = await placeOrder(
    { ...delivery, items: [{ product: rice, quantity: 1 }] },
    deps,
  );
  assert.equal(result.duplicate, false);
  assert.equal(writes, 2);
});

test('stored orders map back into the shape the confirmation and history screens use', () => {
  const row: StoredOrderRow = {
    id: 'ord-1',
    tracking_number: 'ABU-SL-12345',
    buyer_id: 'user_1',
    recipient_name: 'Fatmata Bangura',
    phone: '076 123 456',
    destination_id: 'bo-city',
    street_address: '24 Campbell Street',
    landmark: null,
    payment_method: 'cash',
    payment_status: 'pending_delivery_inspection',
    order_status: 'placed',
    subtotal_sle: '240',
    delivery_fee_sle: '40',
    total_sle: '280',
    created_at: '2026-12-01T10:00:00.000Z',
  };
  const order = toApiOrder(
    row,
    [
      {
        order_id: 'ord-1',
        product_id: 'prod-rice',
        store_id: null,
        title: 'Rice 5kg',
        quantity: '2',
        unit_price_sle: '120',
      },
    ],
    LOCATIONS,
  );
  assert.equal(order.totalSLE, 280);
  assert.equal(order.destination.id, 'bo-city');
  assert.equal(order.items[0].product.title, 'Rice 5kg');
  assert.equal(order.items[0].quantity, 2);
  assert.equal(order.paymentMethod, 'cash');
  assert.deepEqual([order.kind, order.paymentHeld, order.refundedSLE, order.refundPending], ['goods', false, 0, false]);
});

test('a stored order says what was turned down, held and given back', () => {
  const line = { order_id: 'ord-2', store_id: 'store_1', quantity: 1, unit_price_sle: '120' };
  const order = toApiOrder(
    {
      id: 'ord-2',
      tracking_number: 'ABU-SL-ABCD-2345',
      buyer_id: 'user_1',
      recipient_name: 'Fatmata Bangura',
      phone: '076 123 456',
      destination_id: 'bo-city',
      street_address: '24 Campbell Street',
      landmark: null,
      payment_method: 'anbarr',
      payment_status: 'paid',
      order_status: 'handed_to_rider',
      escrow_status: 'held',
      refunded_amount: '120.00',
      refund_due: true,
      cancelled_by: null,
      cancel_reason: null,
      subtotal_sle: '240',
      delivery_fee_sle: '40',
      total_sle: '280',
      created_at: '2026-12-01T10:00:00.000Z',
    },
    [
      { ...line, product_id: 'prod-rice', title: 'Rice 5kg', fulfillment_status: 'cancelled' },
      { ...line, product_id: 'prod-lamp', title: 'Solar Lamp', fulfillment_status: 'dispatched' },
    ],
    LOCATIONS,
  );
  assert.deepEqual(order.items.map((item) => Boolean(item.cancelled)), [true, false]);
  assert.deepEqual([order.paymentHeld, order.refundedSLE, order.refundPending], [true, 120, true]);
  assert.equal(order.orderStatus, 'in_transit', 'an older word for the same stage');
});

test('a held order says when its buyer may take the money back: when its promised time is over', () => {
  const row: StoredOrderRow = {
    id: 'ord-3', tracking_number: 'ABU-SL-ABCD-2346', buyer_id: 'user_1', recipient_name: 'Fatmata Bangura', phone: '076 123 456',
    destination_id: 'bo-city', street_address: '24 Campbell Street', landmark: null, payment_method: 'anbarr', payment_status: 'paid',
    order_status: 'packed', escrow_status: 'held', escrow_hold_id: 'anbarr:chk', escrow_held_at: '2026-12-01T10:20:00.000Z',
    subtotal_sle: '240', delivery_fee_sle: '40', total_sle: '280', created_at: '2026-12-01T10:00:00.000Z',
  };
  const opensAt = (change: Partial<StoredOrderRow> = {}) => toApiOrder({ ...row, ...change }, [], LOCATIONS).refundOpensAt;
  assert.equal(opensAt(), '2026-12-03T10:20:00.000Z', 'Bo is promised within 48 hours');
  assert.equal(opensAt({ destination_id: 'freetown-central' }), '2026-12-01T14:20:00.000Z', 'central Freetown within 4');
  assert.equal(
    opensAt({ order_status: 'in_transit', dispatched_at: '2026-12-02T09:00:00.000Z' }),
    '2026-12-04T09:00:00.000Z',
    'and again from when it left the seller',
  );
  assert.equal(opensAt({ destination_id: 'a-place-we-no-longer-serve' }), '2026-12-04T10:20:00.000Z', 'three days when unknown');
  assert.equal(opensAt({ payment_method: 'cash' }), undefined);
});

test('rider details appear in public tracking view', () => {
  const row: StoredOrderRow = {
    id: 'ord-rider-1',
    tracking_number: 'ABU-SL-12345',
    buyer_id: 'user_1',
    recipient_name: 'Fatmata Bangura',
    phone: '076 123 456',
    destination_id: 'freetown-central',
    street_address: '24 Campbell Street',
    landmark: null,
    payment_method: 'cash',
    payment_status: 'pending_delivery_inspection',
    order_status: 'in_transit',
    subtotal_sle: '120',
    delivery_fee_sle: '15',
    total_sle: '135',
    created_at: '2026-12-01T10:00:00.000Z',
    rider_name: 'Musa Browser Courier',
    rider_phone: '076123456',
    dispatched_at: '2026-12-01T14:30:00.000Z',
    delivered_at: null,
    delivery_confirmed_by: null,
  };

  const itemRows: StoredOrderItemRow[] = [
    {
      order_id: 'ord-rider-1',
      product_id: 'prod-rice',
      store_id: null,
      title: 'Rice 5kg',
      quantity: '1',
      unit_price_sle: '120',
    },
  ];

  const order = toApiOrder(row, itemRows, LOCATIONS);

  // Rider details should appear in the public tracking view
  assert.equal(order.riderName, 'Musa Browser Courier');
  assert.equal(order.riderPhone, '076123456');
  assert.equal(order.dispatchedAt, '2026-12-01T14:30:00.000Z');
  assert.equal(order.deliveredAt, undefined);
  assert.equal(order.deliveryConfirmedBy, undefined);

  // Order status should reflect in-transit
  assert.equal(order.orderStatus, 'in_transit');

  // Tracking number should be present
  assert.equal(order.trackingNumber, 'ABU-SL-12345');
});
