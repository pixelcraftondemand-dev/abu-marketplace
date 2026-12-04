import assert from 'node:assert/strict';
import test from 'node:test';
import {
  REQUIRED_ORDER_COLUMNS,
  REQUIRED_ORDER_ITEM_COLUMNS,
  REQUIRED_ORDER_REVIEW_COLUMNS,
  assertOrderSchemaComplete,
  findMissingOrderColumns,
  summarizeOrderSchema,
  type ColumnProbe,
} from '../server/orderSchema.ts';

/** Reports a column as missing when the fake schema does not list it. */
function probeAgainst(schema: Record<string, readonly string[]>): ColumnProbe {
  return async (table, columns) => {
    const available = schema[table] ?? [];
    return columns.every((column) => available.includes(column)) ? 'ok' : 'missing';
  };
}

const completeSchema = {
  orders: [...REQUIRED_ORDER_COLUMNS],
  order_items: [...REQUIRED_ORDER_ITEM_COLUMNS],
  order_reviews: [...REQUIRED_ORDER_REVIEW_COLUMNS],
};

test('a complete order schema needs one probe per table and reports nothing', async () => {
  const calls: string[] = [];
  const probe = probeAgainst(completeSchema);
  const report = await findMissingOrderColumns(async (table, columns) => {
    calls.push(table);
    return probe(table, columns);
  });

  assert.deepEqual(report, { missing: [], unverified: false });
  assert.deepEqual(calls, ['orders', 'order_items', 'order_reviews']);
});

test('a missing column is named instead of failing the whole check', async () => {
  const schema = {
    orders: [...REQUIRED_ORDER_COLUMNS].filter(
      (column) => column !== 'buyer_email' && column !== 'rider_phone',
    ),
    order_items: [...REQUIRED_ORDER_ITEM_COLUMNS].filter(
      (column) => column !== 'fulfillment_status',
    ),
    order_reviews: [...REQUIRED_ORDER_REVIEW_COLUMNS],
  };

  const report = await findMissingOrderColumns(probeAgainst(schema));

  assert.deepEqual(report, {
    missing: [
      { table: 'orders', columns: ['buyer_email', 'rider_phone'] },
      { table: 'order_items', columns: ['fulfillment_status'] },
    ],
    unverified: false,
  });
});

test('the health summary names drift, ok and unverified separately', () => {
  const missing = [{ table: 'orders', columns: ['buyer_email'] }];

  assert.deepEqual(summarizeOrderSchema({ missing: [], unverified: false }), {
    status: 'ok',
    missing: [],
  });
  assert.deepEqual(summarizeOrderSchema({ missing, unverified: false }), {
    status: 'drift',
    missing,
  });
  assert.deepEqual(summarizeOrderSchema({ missing: [], unverified: true }), {
    status: 'unverified',
    missing: [],
  });
});

test('production refuses to start when required columns are missing', () => {
  assert.throws(
    () =>
      assertOrderSchemaComplete(
        [{ table: 'orders', columns: ['buyer_email', 'rider_phone'] }],
        true,
      ),
    /orders \(buyer_email, rider_phone\)/,
  );
});

test('non-production runs and complete schemas stay non-fatal', () => {
  const missing = [{ table: 'orders', columns: ['buyer_email'] }];
  assert.doesNotThrow(() => assertOrderSchemaComplete(missing, false));
  assert.doesNotThrow(() => assertOrderSchemaComplete([], true));
});

test('an unreadable database is reported as unverified, not as missing columns', async () => {
  const report = await findMissingOrderColumns(async () => 'unavailable');

  assert.deepEqual(report, { missing: [], unverified: true });
});

test('a probe that throws mid-check gives up without claiming columns are missing', async () => {
  let calls = 0;
  const probe: ColumnProbe = async () => {
    calls += 1;
    if (calls === 1) return 'missing';
    throw new Error('network down');
  };

  await assert.rejects(() => findMissingOrderColumns(probe), /network down/);
});
