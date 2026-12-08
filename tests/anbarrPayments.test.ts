import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AnbarrPayError,
  anbarrConfigFromEnv,
  createAnbarrClient,
  railFor,
  signAnbarrBody,
  toMinorUnits,
  toSierraLeoneE164,
  verifyAnbarrSignature,
  type AnbarrCheckout,
  type AnbarrClient,
} from '../server/anbarrPay.ts';
import {
  PaymentRequestError,
  handlePaymentWebhook,
  memoryPaymentStore,
  refreshPayment,
  startPayment,
  switchToCash,
} from '../server/payments.ts';
import { paymentGate } from '../server/merchant.ts';

const SECRET = 'w'.repeat(40);

/** A stand-in Anbarr Pay that records what ABU asked for. */
function fakeGateway(overrides: Partial<Record<keyof AnbarrClient, (...args: any[]) => Promise<AnbarrCheckout>>> = {}) {
  const calls: Array<{ op: string; args: unknown[] }> = [];
  let n = 0;
  const statuses = new Map<string, AnbarrCheckout>();
  const gateway: AnbarrClient = {
    async createCheckout(input) {
      calls.push({ op: 'create', args: [input] });
      if (overrides.createCheckout) return overrides.createCheckout(input);
      n += 1;
      const checkout = { id: `chk_${n}`, status: 'created', amount_minor: input.amountMinor };
      statuses.set(checkout.id, checkout);
      return checkout;
    },
    async payMobileMoney(id, rail, phone) {
      calls.push({ op: 'pay', args: [id, rail, phone] });
      if (overrides.payMobileMoney) return overrides.payMobileMoney(id, rail, phone);
      const checkout = { ...statuses.get(id)!, status: 'processing', payer_instruction: `Dial *715*1*${id}# on ${phone}` };
      statuses.set(id, checkout);
      return checkout;
    },
    async getCheckout(id) {
      calls.push({ op: 'get', args: [id] });
      if (overrides.getCheckout) return overrides.getCheckout(id);
      return statuses.get(id)!;
    },
    async cancelCheckout(id) {
      calls.push({ op: 'cancel', args: [id] });
      if (overrides.cancelCheckout) return overrides.cancelCheckout(id);
      return { id, status: 'cancelled' };
    },
  };
  return { gateway, calls, statuses };
}

const ORDER = {
  orderId: 'ord-1',
  trackingNumber: 'ABU-7K2M9Q',
  method: 'orange',
  phone: '076 123 456',
  totalSLE: 1250.5,
  buyerEmail: 'buyer@example.com',
};

function event(id: string, checkoutId: string, status: string, extra: Record<string, unknown> = {}) {
  return { id, type: `checkout.${status}`, data: { checkout_id: checkoutId, status, metadata: { order_id: 'ord-1' }, ...extra } };
}

test('Sierra Leone numbers are normalised to E.164 the way shoppers type them', () => {
  assert.equal(toSierraLeoneE164('076 123 456'), '+23276123456');
  assert.equal(toSierraLeoneE164('76123456'), '+23276123456');
  assert.equal(toSierraLeoneE164('+232 76 123456'), '+23276123456');
  assert.equal(toSierraLeoneE164('0023276123456'), '+23276123456');
  assert.equal(toSierraLeoneE164('12345'), null);
  assert.equal(toSierraLeoneE164(''), null);
  assert.equal(railFor('orange'), 'orange-money');
  assert.equal(railFor('afrimoney'), 'afrimoney');
  assert.equal(railFor('cash'), null);
  assert.equal(toMinorUnits(1250.5), 125050);
  assert.equal(toMinorUnits(0.29), 29);
});

test('configuration refuses to run half-set or over plain http', () => {
  assert.equal(anbarrConfigFromEnv({}).config, null);
  const base = { ANBARR_PAY_API_KEY: 'k'.repeat(20), ANBARR_PAY_WEBHOOK_SECRET: SECRET };
  assert.match(String(anbarrConfigFromEnv({ ...base, ANBARR_PAY_BASE_URL: 'http://pay.example' }).problem), /https/);
  assert.match(String(anbarrConfigFromEnv({ ...base, ANBARR_PAY_BASE_URL: 'https://pay.example', ANBARR_PAY_WEBHOOK_SECRET: 'short' }).problem), /32/);
  const ok = anbarrConfigFromEnv({ ...base, ANBARR_PAY_BASE_URL: 'https://pay.example/' });
  assert.equal(ok.config?.baseUrl, 'https://pay.example');
  assert.ok(anbarrConfigFromEnv({ ...base, ANBARR_PAY_BASE_URL: 'http://localhost:8080' }).config);
});

test('webhook signatures are checked over the raw bytes', () => {
  const body = JSON.stringify(event('evt-1', 'chk_1', 'succeeded'));
  const header = signAnbarrBody(body, SECRET);
  assert.ok(verifyAnbarrSignature(Buffer.from(body), header, SECRET));
  assert.ok(!verifyAnbarrSignature(Buffer.from(body + ' '), header, SECRET));
  assert.ok(!verifyAnbarrSignature(Buffer.from(body), header, 'x'.repeat(40)));
  assert.ok(!verifyAnbarrSignature(Buffer.from(body), undefined, SECRET));
  assert.ok(!verifyAnbarrSignature(Buffer.from(body), 'sha256=nothex', SECRET));
});

test('the HTTP client sends the merchant key, an idempotency key and the order total', async () => {
  const seen: Array<{ url: string; init: RequestInit }> = [];
  const client = createAnbarrClient(
    { baseUrl: 'https://pay.example', apiKey: 'abu-key-0123456789', webhookSecret: SECRET, returnUrl: 'https://abu.example/orders' },
    async (url, init) => {
      seen.push({ url, init });
      return new Response(JSON.stringify({ id: 'chk_9', status: 'created' }), { status: 200 });
    },
  );
  await client.createCheckout({ orderId: 'ord-1', attempt: 2, amountMinor: 125050, buyerEmail: 'b@example.com', buyerPhone: '+23276123456', paymentCode: 'ABU-1-2' });
  const headers = seen[0].init.headers as Record<string, string>;
  assert.equal(seen[0].url, 'https://pay.example/v1/checkouts');
  assert.equal(headers['X-API-Key'], 'abu-key-0123456789');
  assert.equal(headers['Idempotency-Key'], 'abu-ord-1-2');
  const body = JSON.parse(String(seen[0].init.body));
  assert.equal(body.amount_minor, 125050);
  assert.equal(body.currency, 'SLE');
  assert.equal(body.payment_method, 'mobile_money');
  assert.equal(body.metadata.order_id, 'ord-1');

  const limited = createAnbarrClient(
    { baseUrl: 'https://pay.example', apiKey: 'abu-key-0123456789', webhookSecret: SECRET, returnUrl: 'x' },
    async () => new Response(JSON.stringify({ message: 'over limit' }), { status: 403 }),
  );
  await assert.rejects(limited.getCheckout('chk_1'), (error: unknown) =>
    error instanceof AnbarrPayError && /limit/.test(error.shopperMessage));
  const down = createAnbarrClient(
    { baseUrl: 'https://pay.example', apiKey: 'abu-key-0123456789', webhookSecret: SECRET, returnUrl: 'x' },
    async () => { throw new Error('ECONNREFUSED'); },
  );
  await assert.rejects(down.getCheckout('chk_1'), (error: unknown) => error instanceof AnbarrPayError && error.status === 503);
});

test('a paid webhook marks the order paid exactly once', async () => {
  const store = memoryPaymentStore();
  const { gateway, calls } = fakeGateway();
  const started = await startPayment(ORDER, { store, gateway });
  assert.equal(started.status, 'processing');
  assert.equal(started.amountMinor, 125050);
  assert.match(String(started.payerInstruction), /Dial/);
  assert.deepEqual(calls.find((c) => c.op === 'pay')?.args, ['chk_1', 'orange-money', '+23276123456']);
  assert.equal(store.orderPayments.get('ord-1')?.status, 'processing');

  // Asking again while the prompt is open returns the same attempt, not a second charge.
  const again = await startPayment(ORDER, { store, gateway });
  assert.equal(again.checkoutId, 'chk_1');
  assert.equal(calls.filter((c) => c.op === 'create').length, 1);

  let paidCalls = 0;
  const deps = { store, onPaid: () => { paidCalls += 1; } };
  const first = await handlePaymentWebhook(event('evt-1', 'chk_1', 'succeeded', { amount_minor: 125050 }), deps);
  assert.equal(first.result, 'applied');
  assert.equal(store.orderPayments.get('ord-1')?.status, 'paid');
  const repeat = await handlePaymentWebhook(event('evt-1', 'chk_1', 'succeeded', { amount_minor: 125050 }), deps);
  assert.equal(repeat.result, 'duplicate');
  const late = await handlePaymentWebhook(event('evt-2', 'chk_1', 'failed'), deps);
  assert.equal(late.result, 'ignored');
  assert.equal(store.orderPayments.get('ord-1')?.status, 'paid');
  assert.equal(paidCalls, 1);

  await assert.rejects(startPayment(ORDER, { store, gateway }), (e: unknown) => e instanceof PaymentRequestError && e.code === 'ALREADY_PAID');
  await assert.rejects(switchToCash('ord-1', { store, gateway }), (e: unknown) => e instanceof PaymentRequestError && e.code === 'ALREADY_PAID');
});

test('a webhook for the wrong amount or another order never marks it paid', async () => {
  const store = memoryPaymentStore();
  const { gateway } = fakeGateway();
  await startPayment(ORDER, { store, gateway });
  const wrongAmount = await handlePaymentWebhook(event('evt-a', 'chk_1', 'succeeded', { amount_minor: 100 }), { store });
  assert.equal(wrongAmount.result, 'needs_review');
  const wrongOrder = await handlePaymentWebhook(
    { id: 'evt-b', type: 'checkout.succeeded', data: { checkout_id: 'chk_1', status: 'succeeded', amount_minor: 125050, metadata: { order_id: 'ord-other' } } },
    { store },
  );
  assert.equal(wrongOrder.result, 'needs_review');
  assert.equal(store.orderPayments.get('ord-1')?.status, 'processing');
  assert.equal((await handlePaymentWebhook({ id: 'x' }, { store })).http, 400);
  assert.equal((await handlePaymentWebhook(event('evt-c', 'chk_404', 'succeeded'), { store })).result, 'unknown_checkout');
});

test('a failed payment can be retried with a new checkout or switched to cash', async () => {
  const store = memoryPaymentStore();
  const { gateway, calls } = fakeGateway();
  await startPayment(ORDER, { store, gateway });

  // While the prompt is open, neither another number nor cash is allowed: both could pay twice.
  await assert.rejects(startPayment({ ...ORDER, phone: '088 123 456' }, { store, gateway }), (e: unknown) => e instanceof PaymentRequestError && e.code === 'PAYMENT_IN_FLIGHT');
  await assert.rejects(switchToCash('ord-1', { store, gateway }), (e: unknown) => e instanceof PaymentRequestError && e.code === 'PAYMENT_IN_FLIGHT');

  await handlePaymentWebhook(event('evt-f', 'chk_1', 'failed', { failure_reason: 'rail_reported_declined' }), { store });
  assert.equal(store.orderPayments.get('ord-1')?.status, 'failed');

  const retry = await startPayment({ ...ORDER, method: 'afrimoney', phone: '088 123 456' }, { store, gateway });
  assert.equal(retry.attempt, 2);
  assert.equal(retry.checkoutId, 'chk_2');
  assert.deepEqual(calls.filter((c) => c.op === 'pay').at(-1)?.args, ['chk_2', 'afrimoney', '+23288123456']);
  assert.equal((calls.filter((c) => c.op === 'create').at(-1)?.args[0] as { attempt: number }).attempt, 2);

  await handlePaymentWebhook(event('evt-e', 'chk_2', 'expired'), { store });
  await switchToCash('ord-1', { store, gateway });
  assert.deepEqual(store.orderPayments.get('ord-1'), { status: 'pending_delivery_inspection', method: 'cash' });
});

test('a gateway that refuses to start leaves the order failed and retryable', async () => {
  const store = memoryPaymentStore();
  const { gateway } = fakeGateway({
    payMobileMoney: async () => { throw new AnbarrPayError('down', 503, 'Mobile money is not responding right now.'); },
  });
  await assert.rejects(startPayment(ORDER, { store, gateway }), AnbarrPayError);
  assert.equal(store.orderPayments.get('ord-1')?.status, 'failed');
  assert.equal((await store.latest('ord-1'))?.status, 'failed');
  await assert.rejects(startPayment({ ...ORDER, phone: '12' }, { store, gateway }), (e: unknown) => e instanceof PaymentRequestError && e.code === 'INVALID_PHONE');
});

test('a lost webhook is recovered when the buyer screen polls', async () => {
  const store = memoryPaymentStore();
  const { gateway, statuses } = fakeGateway();
  let clock = new Date('2026-12-08T10:00:00Z');
  const now = () => clock;
  await startPayment(ORDER, { store, gateway, now });
  statuses.set('chk_1', { id: 'chk_1', status: 'succeeded', amount_minor: 125050 });

  const fresh = await refreshPayment('ord-1', { store, gateway, now });
  assert.equal(fresh.changed, false, 'a young attempt is not polled upstream');
  clock = new Date('2026-12-08T10:01:00Z');
  const stale = await refreshPayment('ord-1', { store, gateway, now });
  assert.equal(stale.changed, true);
  assert.equal(stale.record?.status, 'paid');
});

test('merchants cannot work on a mobile-money order until it is paid', () => {
  assert.equal(paymentGate({ payment_method: 'cash', payment_status: 'pending_delivery_inspection' }), null);
  assert.match(String(paymentGate({ payment_method: 'orange', payment_status: 'processing' })), /waiting/);
  assert.match(String(paymentGate({ payment_method: 'afrimoney', payment_status: 'failed' })), /waiting/);
  assert.equal(paymentGate({ payment_method: 'orange', payment_status: 'paid' }), null);
  assert.equal(paymentGate(null), null);
});
