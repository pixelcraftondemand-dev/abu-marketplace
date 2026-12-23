import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, beforeEach, mock, test } from 'node:test';
import { signAnbarrBody } from '../server/anbarrPay.ts';
import type { CartItem, Order } from '../src/types.ts';
import { checkoutOutcome, withoutOrdered } from '../src/lib/unpaidCheckout.ts';
import { isWaitingForPayment } from '../src/lib/paymentMethods.ts';
import { fakeDatabase, type Row } from './helpers/fakeDatabase.ts';

/**
 * The shop's real server, a pretend Anbarr Pay and an in-memory database: an order paid online is
 * announced to nobody until its money has arrived.
 */

const SECRET = 'test-webhook-secret-0123456789abcdef';
const sessions: Record<string, Row> = {};
let gatewayUp = true;
const gateway = createServer(async (req, res) => {
  let text = '';
  for await (const chunk of req) text += chunk;
  const body = text ? JSON.parse(text) : {};
  const [, id, action] = /\/sessions\/([^/]+)(?:\/([\w-]+))?/.exec(req.url || '') || [];
  if (!gatewayUp) {
    res.statusCode = 500;
    return res.end('{}');
  }
  let session = sessions[id];
  if (!id) {
    session = { id: `CHK-${Object.keys(sessions).length + 1}`, status: 'open', amount: body.amount, metadata: body.metadata, escrow: true };
    sessions[session.id] = session;
  } else if (action === 'expire') session.status = 'expired';
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ session }));
});
gateway.listen(0, '127.0.0.1');
await once(gateway, 'listening');

Object.assign(process.env, {
  VERCEL: '1',
  ANBARR_PAY_BASE_URL: `http://127.0.0.1:${(gateway.address() as AddressInfo).port}`,
  ANBARR_PAY_API_KEY: 'test-key-0123456789',
  ANBARR_PAY_WEBHOOK_SECRET: SECRET,
});

const db = fakeDatabase({}, {
  steps: {
    place_order: ({ p_order, p_items }) => {
      db.tables.orders.push({ kind: 'goods', refunded_amount: 0, refund_due: false, escrow_status: null, escrow_hold_id: null, created_at: new Date().toISOString(), ...p_order });
      for (const item of p_items) db.tables.order_items.push({ order_id: p_order.id, fulfillment_status: 'placed', ...item });
    },
  },
});
const supabase = await import('../server/supabase.ts');
mock.module(new URL('../server/supabase.ts', import.meta.url).href, {
  namedExports: {
    ...supabase,
    isSupabaseConfigured: () => true,
    supabaseAdmin: db.client,
    getSessionUser: async () => ({ id: 'buyer', email: 'buyer@example.test', name: 'Aminata', role: 'buyer' }),
  },
});
const mail: string[] = [];
const mailer = await import('../server/mailer.ts');
const sent = (what: string) => async () => (mail.push(what), { status: 'sent' });
mock.module(new URL('../server/mailer.ts', import.meta.url).href, {
  namedExports: { ...mailer, sendOrderConfirmation: sent('receipt'), sendMerchantNewOrder: sent('seller') },
});
for (const level of ['error', 'warn', 'info', 'log'] as const) mock.method(console, level, () => {});

const { default: app } = await import('../server.ts');
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
after(() => (server.close(), gateway.close()));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

async function post(path: string, body: Row, headers: Record<string, string> = {}) {
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any };
}
const placeOrder = (paymentMethod: string, key: string) =>
  post('/api/orders', {
    items: [{ product: { id: 'prod-pot' }, quantity: 1 }],
    recipientName: 'Aminata Kamara', phone: '076123456', destinationId: 'freetown-central',
    streetAddress: '24 Campbell Street', landmark: 'Near Youyi Building', paymentMethod, idempotencyKey: `${key}-0123456789`,
  });
const told = (user: string) => db.tables.notifications.filter((row) => row.user_id === user).map((row) => row.title);
/** Emails leave after the reply. */
const mailed = async () => {
  await new Promise((resolve) => setTimeout(resolve, 50));
  return [...mail].sort();
};
const moneyArrives = (id: string) => {
  sessions[id].status = 'paid';
  const event = JSON.stringify({ id: `evt-${id}`, type: 'payment.succeeded', data: { sessionId: id, amount: sessions[id].amount, metadata: sessions[id].metadata } });
  return fetch(`${base}/api/payments/anbarr/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Anbarr-Signature': signAnbarrBody(event, SECRET) },
    body: event,
  });
};

beforeEach(() => {
  gatewayUp = true;
  mail.length = 0;
  Object.assign(db.tables, {
    orders: [], order_items: [], notifications: [], order_payments: [], payment_webhook_events: [], escrow_audit_log: [],
    store_submissions: [{
      id: 'sub-1', kind: 'product', status: 'approved', owner_id: 'seller', owner_email: 'seller@example.test', owner_name: 'Ibrahim', name: 'Clay pot',
      created_store_id: 'prod-pot', reviewed_at: '2026-12-01T00:00:00Z',
      payload: { id: 'prod-pot', title: 'Clay pot', priceSLE: 100, category: 'Home', inStock: true, images: [] },
    }],
  });
});

test('an order paid online is announced to nobody until its money has arrived', async () => {
  const { status, body } = await placeOrder('anbarr', 'online');
  assert.equal(status, 201, JSON.stringify(body));
  assert.deepEqual([body.data.paymentStatus, body.payment.status], ['awaiting_payment', 'awaiting_payment']);
  assert.deepEqual([told('buyer'), told('seller'), await mailed()], [[], [], []], 'it is not an order for anyone yet');

  assert.equal((await moneyArrives(body.data.id && db.tables.order_payments[0].checkout_id)).status, 200);
  assert.equal(db.tables.orders[0].payment_status, 'paid');
  assert.equal(told('buyer').length, 1, 'the buyer hears the payment came in');
  assert.deepEqual(told('seller'), ['Payment received. Pack the order']);
  assert.deepEqual(await mailed(), ['receipt', 'seller']);
});

test('a payment that cannot start is never shown as a finished order', async () => {
  gatewayUp = false;
  const { status, body } = await placeOrder('anbarr', 'down');
  assert.equal(status, 201);
  assert.deepEqual([body.payment.status, body.payment.canRetry, body.data.paymentStatus], ['failed', true, 'failed']);
  assert.deepEqual([told('buyer'), told('seller'), await mailed()], [[], [], []]);
});

test('switching to Pay on Delivery is when everyone hears, once', async () => {
  const { body } = await placeOrder('anbarr', 'switch');
  for (let time = 0; time < 2; time += 1) {
    assert.equal((await post(`/api/orders/${body.data.id}/payment`, { method: 'cash' })).status, 200);
  }
  assert.deepEqual(told('buyer'), ['Order received']);
  assert.deepEqual(told('seller'), ['You made a sale']);
  assert.deepEqual(await mailed(), ['receipt', 'seller']);
});

test('Pay on Delivery is an order at once', async () => {
  const { status } = await placeOrder('cash', 'cash');
  assert.equal(status, 201);
  assert.deepEqual([told('buyer'), told('seller')], [['Order received'], ['You made a sale']]);
  assert.deepEqual(await mailed(), ['receipt', 'seller']);
});

test('the basket is emptied by the money, not by placing the order', () => {
  const order = (paymentMethod: string, paymentStatus: string, orderStatus = 'placed') =>
    ({ paymentMethod, paymentStatus, orderStatus }) as Order;
  for (const status of ['awaiting_payment', 'processing', 'failed', 'expired', 'cancelled']) {
    assert.equal(checkoutOutcome(order('anbarr', status)), 'waiting', status);
    assert.equal(isWaitingForPayment(order('anbarr', status)), true, status);
  }
  assert.equal(checkoutOutcome(order('anbarr', 'paid')), 'settled');
  assert.equal(checkoutOutcome(order('cash', 'pending_delivery_inspection')), 'settled');
  assert.equal(checkoutOutcome(order('anbarr', 'expired', 'cancelled')), 'closed');

  const line = (id: string, quantity: number, variant?: string) => ({ product: { id }, quantity, variant }) as CartItem;
  const left = withoutOrdered([line('pot', 3), line('shoe', 1, '42'), line('lamp', 1)], [{ key: 'pot', quantity: 2 }, { key: 'shoe::42', quantity: 1 }]);
  assert.deepEqual(left.map((item) => [item.product.id, item.quantity]), [['pot', 1], ['lamp', 1]], 'what was added since stays');
});
