import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AnbarrPayError,
  anbarrConfigFromEnv,
  createAnbarrClient,
  embedOriginFromEnv,
  railFor,
  signAnbarrBody,
  toMinorUnits,
  toSierraLeoneE164,
  toWalletPhone,
  verifyAnbarrSignature,
  normalizeAnbarrEvent,
  type AnbarrCheckout,
  type AnbarrClient,
} from '../server/anbarrPay.ts';
import {
  PaymentRequestError,
  closeOpenPayment,
  handlePaymentWebhook,
  memoryPaymentStore,
  payInApp,
  paymentView,
  refreshPayment,
  startPayment,
  switchToCash,
} from '../server/payments.ts';
import { paymentGate } from '../server/merchant.ts';

const SECRET = 'w'.repeat(40);

/** A stand-in Anbarr Pay that records what ABU asked for. */
function fakeGateway(overrides: Partial<Record<keyof AnbarrClient, (...args: any[]) => Promise<any>>> = {}) {
  const calls: Array<{ op: string; args: unknown[] }> = [];
  let n = 0;
  const statuses = new Map<string, AnbarrCheckout>();
  const gateway = {
    checkoutPage: (id: string) => `https://pay.example/?mode=gateway&session=${id}`,
    appLink: () => 'https://pay.example/',
    async requestApproval(id: string, phone: string) {
      calls.push({ op: 'ask', args: [id, phone] });
      await overrides.requestApproval?.(id, phone);
    },
    async createCheckout(input: { amountMinor: number }) {
      calls.push({ op: 'create', args: [input] });
      if (overrides.createCheckout) return overrides.createCheckout(input);
      n += 1;
      const checkout = { id: `chk_${n}`, status: 'created', amount_minor: input.amountMinor };
      statuses.set(checkout.id, checkout);
      return checkout;
    },
    async payMobileMoney(id: string, rail: string, phone: string) {
      calls.push({ op: 'pay', args: [id, rail, phone] });
      if (overrides.payMobileMoney) return overrides.payMobileMoney(id, rail, phone);
      const checkout = { ...statuses.get(id)!, status: 'processing', payer_instruction: `Dial *715*1*${id}# on ${phone}` };
      statuses.set(id, checkout);
      return checkout;
    },
    async getCheckout(id: string) {
      calls.push({ op: 'get', args: [id] });
      if (overrides.getCheckout) return overrides.getCheckout(id);
      return statuses.get(id)!;
    },
    async cancelCheckout(id: string) {
      calls.push({ op: 'cancel', args: [id] });
      if (overrides.cancelCheckout) return overrides.cancelCheckout(id);
      return { id, status: 'cancelled' };
    },
  } as unknown as AnbarrClient;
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
  // An Anbarr Pay account may be under a foreign number, typed with its +.
  assert.equal(toWalletPhone('076 123 456'), '+23276123456');
  assert.equal(toWalletPhone('+44 7700 900-123'), '+447700900123');
  assert.equal(toWalletPhone('+232 12'), null);
  assert.equal(toWalletPhone('7700900123'), null);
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
  assert.equal(ok.config?.returnUrl, 'https://www.abumarketplace.shop/order');
  // A localhost APP_URL on the live site would send buyers back to an address that cannot open.
  const stray = anbarrConfigFromEnv({ ...base, ANBARR_PAY_BASE_URL: 'https://pay.example', APP_URL: 'http://localhost:3000', NODE_ENV: 'production' });
  assert.equal(stray.config?.returnUrl, 'https://www.abumarketplace.shop/order');
  assert.deepEqual(ok.config?.methods, ['anbarr'], 'checkout offers Anbarr Pay only');
  const only = (value: string) => anbarrConfigFromEnv({ ...base, ANBARR_PAY_BASE_URL: 'https://pay.example', ANBARR_PAY_METHODS: value }).config?.methods;
  assert.deepEqual(only('anbarr'), ['anbarr']);
  // Orange Money and Afrimoney are never offered at checkout, even when named.
  assert.deepEqual(only(' Afrimoney, anbarr, orange '), ['anbarr']);
  assert.deepEqual(only('orange'), []);
  assert.ok(anbarrConfigFromEnv({ ...base, ANBARR_PAY_BASE_URL: 'http://localhost:8080' }).config);
});

test('webhook signatures are checked over the raw bytes, and must be fresh', () => {
  const body = JSON.stringify({ id: 'EVT-1', type: 'payment.succeeded', data: { sessionId: 'CHK-1' } });
  const now = 1_800_000_000;
  const header = signAnbarrBody(body, SECRET, now);
  assert.match(header, /^t=1800000000,v1=[0-9a-f]{64}$/);
  assert.ok(verifyAnbarrSignature(Buffer.from(body), header, SECRET, now));
  assert.ok(!verifyAnbarrSignature(Buffer.from(body + ' '), header, SECRET, now), 'changed body');
  assert.ok(!verifyAnbarrSignature(Buffer.from(body), header, 'x'.repeat(40), now), 'wrong secret');
  assert.ok(!verifyAnbarrSignature(Buffer.from(body), header, SECRET, now + 600), 'stale');
  assert.ok(!verifyAnbarrSignature(Buffer.from(body), undefined, SECRET, now));
  assert.ok(!verifyAnbarrSignature(Buffer.from(body), 'sha256=nothex', SECRET, now));
});

test("Anbarr Pay's events become the events ABU's payment logic reads", () => {
  const paid = normalizeAnbarrEvent({
    id: 'EVT-1', type: 'payment.succeeded',
    data: { sessionId: 'CHK-1', amount: 1250.5, metadata: { order_id: 'ord-1' } },
  });
  assert.deepEqual(paid, {
    id: 'EVT-1', type: 'checkout.succeeded',
    data: { checkout_id: 'CHK-1', status: 'succeeded', amount_minor: 125050, metadata: { order_id: 'ord-1' }, failure_reason: null },
  });
  const failed = normalizeAnbarrEvent({ id: 'EVT-2', type: 'payment.failed', data: { sessionId: 'CHK-1', reason: 'declined' } });
  assert.equal(failed !== null && failed !== 'malformed' && failed.data.status, 'failed');
  assert.equal(normalizeAnbarrEvent({ id: 'EVT-3', type: 'payment.released', data: { sessionId: 'CHK-1' } }), null);
  assert.equal(normalizeAnbarrEvent({ id: 'x' }), 'malformed');
});

test('the HTTP client sends the secret key, an idempotency key, the total and DealGuard', async () => {
  const seen: Array<{ url: string; init: RequestInit }> = [];
  const client = createAnbarrClient(
    { baseUrl: 'https://pay.example', apiKey: 'sk_anbarr_0123456789', webhookSecret: SECRET, returnUrl: 'https://abu.example/orders' },
    async (url, init) => {
      seen.push({ url, init });
      return new Response(JSON.stringify({ session: { id: 'CHK-9', status: 'open', amount: 1250.5 } }), { status: 201 });
    },
  );
  const created = await client.createCheckout({ orderId: 'ord-1', attempt: 2, amountMinor: 125050, buyerEmail: 'b@example.com', buyerPhone: '+23276123456', paymentCode: 'ABU-1-2' });
  assert.deepEqual([created.id, created.status, created.amount_minor], ['CHK-9', 'created', 125050]);
  const headers = seen[0].init.headers as Record<string, string>;
  assert.equal(seen[0].url, 'https://pay.example/api/v1/checkout/sessions');
  assert.equal(headers.Authorization, 'Bearer sk_anbarr_0123456789');
  assert.equal(headers['Idempotency-Key'], 'abu-ord-1-2');
  const body = JSON.parse(String(seen[0].init.body));
  assert.equal(body.amount, 1250.5);
  assert.equal(body.escrow, true);
  assert.equal(body.metadata.order_id, 'ord-1');

  // The phone prompt: open session + processing attempt reads as "processing" with the dial code.
  const paying = createAnbarrClient(
    { baseUrl: 'https://pay.example', apiKey: 'sk_anbarr_0123456789', webhookSecret: SECRET, returnUrl: 'x' },
    async (url, init) => {
      seen.push({ url, init });
      return new Response(JSON.stringify({
        session: { id: 'CHK-9', status: 'open', amount: 1250.5 },
        mobileMoney: { status: 'processing', network: 'orange', payerInstruction: 'Dial *715*1# and approve' },
      }), { status: 202 });
    },
  );
  const started = await paying.payMobileMoney('CHK-9', 'orange-money', '+23276123456');
  assert.equal(started.status, 'processing');
  assert.equal(started.payer_instruction, 'Dial *715*1# and approve');
  assert.equal(seen.at(-1)!.url, 'https://pay.example/api/v1/checkout/sessions/CHK-9/pay-mobile-money');
  assert.deepEqual(JSON.parse(String(seen.at(-1)!.init.body)), { network: 'orange', phone: '+23276123456' });

  const limited = createAnbarrClient(
    { baseUrl: 'https://pay.example', apiKey: 'sk_anbarr_0123456789', webhookSecret: SECRET, returnUrl: 'x' },
    async () => new Response(JSON.stringify({ error: 'over limit' }), { status: 403 }),
  );
  await assert.rejects(limited.getCheckout('CHK-1'), (error: unknown) =>
    error instanceof AnbarrPayError && /limit/.test(error.shopperMessage));
  // Only a limit on the payment itself is called one: a busy Anbarr Pay, or trouble with ABU's own
  // account there, says nothing about the shopper's money.
  for (const [status, error, words] of [
    [429, 'API rate limit exceeded. Slow down requests.', /busy right now/],
    [503, 'Service limit reached', /not responding/],
    [403, 'This account is on hold.', /not available on ABU/],
    [401, 'Invalid API key', /not available on ABU/],
  ] as const) {
    const refusing = createAnbarrClient(
      { baseUrl: 'https://pay.example', apiKey: 'sk_anbarr_0123456789', webhookSecret: SECRET, returnUrl: 'x' },
      async () => new Response(JSON.stringify({ error }), { status }),
    );
    await assert.rejects(refusing.getCheckout('CHK-1'), (thrown: unknown) =>
      thrown instanceof AnbarrPayError && words.test(thrown.shopperMessage) && !/over your/.test(thrown.shopperMessage));
  }
  const down = createAnbarrClient(
    { baseUrl: 'https://pay.example', apiKey: 'sk_anbarr_0123456789', webhookSecret: SECRET, returnUrl: 'x' },
    async () => { throw new Error('ECONNREFUSED'); },
  );
  await assert.rejects(down.getCheckout('CHK-1'), (error: unknown) => error instanceof AnbarrPayError && error.status === 503);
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
  assert.equal(paidCalls, 2, 'more news about a paid order lets a hold that was not recorded be recorded');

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

test('a screen left open asks less and less, until the buyer sends the request again', async () => {
  const store = memoryPaymentStore();
  const { gateway, calls } = fakeGateway();
  let time = Date.parse('2026-12-20T10:00:00Z');
  const deps = { store, gateway, now: () => new Date(time) };
  await payInApp(APP_ORDER, deps);
  const askedIn = async (minutes: number) => {
    const before = calls.filter((c) => c.op === 'get').length;
    for (const end = time + minutes * 60_000; time < end; time += 4_000) await refreshPayment('ord-1', deps);
    return calls.filter((c) => c.op === 'get').length - before;
  };
  const first = await askedIn(1);
  assert.ok(first >= 5, `asked ${first} times in the first minute`);
  await askedIn(9);
  const later = await askedIn(10);
  assert.ok(later >= 2 && later <= 5, `asked ${later} times in ten minutes`);
  await payInApp(APP_ORDER, deps);
  assert.ok((await askedIn(1)) >= 5);
});

test('merchants cannot work on a mobile-money order until it is paid', () => {
  assert.equal(paymentGate({ payment_method: 'cash', payment_status: 'pending_delivery_inspection' }), null);
  assert.match(String(paymentGate({ payment_method: 'orange', payment_status: 'processing' })), /waiting/);
  assert.match(String(paymentGate({ payment_method: 'afrimoney', payment_status: 'failed' })), /waiting/);
  assert.equal(paymentGate({ payment_method: 'orange', payment_status: 'paid' }), null);
  assert.equal(paymentGate(null), null);
});

// ---- Anbarr Pay wallets ------------------------------------------------------------------

const WALLET_ORDER = { ...ORDER, method: 'anbarr', phone: '' };

test('a wallet payment opens a checkout, asks no phone for money and links to the Anbarr Pay page', async () => {
  const store = memoryPaymentStore();
  const { gateway, calls } = fakeGateway();
  const record = await startPayment(WALLET_ORDER, { store, gateway });
  assert.equal(record.status, 'awaiting_payment');
  assert.equal(record.phone, '');
  assert.deepEqual(calls.map((c) => c.op), ['create'], 'no mobile-money prompt');
  assert.deepEqual(store.orderPayments.get('ord-1'), { status: 'awaiting_payment', method: 'anbarr' });
  const view = paymentView(record, gateway)!;
  assert.equal(view.checkoutUrl, 'https://pay.example/?mode=gateway&session=chk_1');
  assert.equal(view.canRetry, false);
  assert.match(view.message, /Anbarr Pay/);

  // Asking again (a reload, a double tap) keeps the same checkout.
  assert.equal((await startPayment(WALLET_ORDER, { store, gateway })).checkoutId, 'chk_1');
  assert.equal(calls.length, 1);

  // The signed webhook marks it paid; the link is gone.
  const paid: string[] = [];
  const outcome = await handlePaymentWebhook(event('evt-w1', 'chk_1', 'succeeded', { amount_minor: 125050 }), {
    store, onPaid: (r) => { paid.push(r.checkoutId); },
  });
  assert.equal(outcome.result, 'applied');
  assert.deepEqual(paid, ['chk_1']);
  assert.equal(store.orderPayments.get('ord-1')?.status, 'paid');
  assert.equal(paymentView(await store.latest('ord-1'), gateway)!.checkoutUrl, null);
});

// ---- approving in the Anbarr Pay app -----------------------------------------------------

const APP_ORDER = { orderId: 'ord-1', trackingNumber: 'ABU-7K2M9Q', phone: '076 123 456', totalSLE: 1250.5, buyerEmail: 'buyer@example.com' };
const refused = (code: string) => (error: unknown) => error instanceof PaymentRequestError && error.code === code;

test('a wallet payment is sent to the app of the number typed, and only that number is asked', async () => {
  const store = memoryPaymentStore();
  const { gateway, calls } = fakeGateway();
  const record = await payInApp(APP_ORDER, { store, gateway });
  assert.deepEqual(calls.map((c) => c.op), ['create', 'ask']);
  assert.deepEqual(calls[1].args, ['chk_1', '+23276123456']);
  const view = paymentView(record, gateway)!;
  assert.deepEqual([view.status, view.askedOn, view.appUrl, view.declined], ['awaiting_payment', '456', 'https://pay.example/', false]);
  assert.doesNotMatch(JSON.stringify(view), /76123456/, 'the whole number is never sent back');

  // Another number, or the same one again, uses the checkout that is already open.
  await payInApp({ ...APP_ORDER, phone: '+44 7700 900123' }, { store, gateway });
  assert.deepEqual(calls.map((c) => c.op), ['create', 'ask', 'ask']);
  assert.equal((await store.latest('ord-1'))?.phone, '+447700900123');

  await assert.rejects(payInApp({ ...APP_ORDER, phone: '12' }, { store, gateway }), refused('INVALID_PHONE'));
  assert.equal(calls.length, 3, 'a number that cannot be right asks nobody');
});

test('turning it down in the app keeps the checkout open, and it can be sent again', async () => {
  const store = memoryPaymentStore();
  const { gateway, statuses } = fakeGateway();
  await payInApp(APP_ORDER, { store, gateway });
  statuses.set('chk_1', { ...statuses.get('chk_1')!, approval_declined: true });
  const later = () => new Date(Date.now() + 60_000);
  const { record, changed } = await refreshPayment('ord-1', { store, gateway, now: later });
  assert.equal(changed, false);
  const view = paymentView(record, gateway)!;
  assert.deepEqual([view.status, view.declined, view.askedOn], ['awaiting_payment', true, null]);
  assert.equal(paymentView(await payInApp(APP_ORDER, { store, gateway }), gateway)!.declined, false);
});

test('when the app cannot be asked, the buyer is told what to do instead', async () => {
  const store = memoryPaymentStore();
  let status = 429;
  const { gateway } = fakeGateway({
    requestApproval: async () => {
      throw new AnbarrPayError('no', status, 'x');
    },
  });
  await assert.rejects(payInApp(APP_ORDER, { store, gateway }), refused('ASK_ON_PAGE'));
  status = 409;
  await assert.rejects(payInApp(APP_ORDER, { store, gateway }), refused('CHECKOUT_CLOSED'));
  status = 503;
  await assert.rejects(payInApp(APP_ORDER, { store, gateway }), AnbarrPayError);
  assert.equal((await store.latest('ord-1'))?.phone, '', 'no number is shown as asked');
  assert.equal(paymentView(await store.latest('ord-1'), gateway)!.checkoutUrl, 'https://pay.example/?mode=gateway&session=chk_1');
});

test('a total that changed gets a new checkout, so nobody pays the old amount', async () => {
  const store = memoryPaymentStore();
  const { gateway, calls } = fakeGateway();
  await payInApp(APP_ORDER, { store, gateway });
  const next = await payInApp({ ...APP_ORDER, totalSLE: 900 }, { store, gateway });
  assert.deepEqual(calls.map((c) => c.op), ['create', 'ask', 'cancel', 'create', 'ask']);
  assert.deepEqual([next.checkoutId, next.amountMinor], ['chk_2', 90000]);
});

test('the app is asked through the shop’s own route, and an older Anbarr Pay through its page’s', async () => {
  const seen: Array<{ url: string; body: unknown }> = [];
  let own = 200;
  const client = createAnbarrClient(
    { baseUrl: 'https://pay.example', apiKey: 'sk_anbarr_0123456789', webhookSecret: SECRET, returnUrl: 'x', methods: ['anbarr'] },
    async (url, init) => {
      seen.push({ url: url.replace('https://pay.example', ''), body: JSON.parse(String(init.body)) });
      return new Response('{}', { status: url.includes('/api/v1/') ? own : 200 });
    },
  );
  await client.requestApproval('CHK-9', '+23276123456');
  assert.deepEqual(seen, [{ url: '/api/v1/checkout/sessions/CHK-9/request-approval', body: { phone: '+23276123456' } }]);
  own = 404;
  await client.requestApproval('CHK-9', '+23276123456');
  assert.equal(seen.at(-1)!.url, '/api/gateway/sessions/CHK-9/request-approval');
  own = 429;
  await assert.rejects(client.requestApproval('CHK-9', '+23276123456'), (error: unknown) => error instanceof AnbarrPayError && error.status === 429);
  assert.equal(seen.length, 4, 'a refusal is not tried on the other route');
});

test('a refund is named by what the buyer will have had back, so a retry never pays twice', async () => {
  const seen: Array<{ key: string; body: any }> = [];
  const client = createAnbarrClient(
    { baseUrl: 'https://pay.example', apiKey: 'sk_anbarr_0123456789', webhookSecret: SECRET, returnUrl: 'x', methods: ['anbarr'] },
    async (_url, init) => {
      seen.push({ key: (init.headers as Record<string, string>)['Idempotency-Key'], body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify({ session: { id: 'CHK-9', status: 'paid', amount: 100, refundedAmount: 40, escrow: true, escrowStatus: 'held' } }));
    },
  );
  const after = await client.refundCheckout('CHK-9', 2000, 4000);
  assert.deepEqual([after.status, after.refunded_minor, after.escrow_status], ['partially_refunded', 4000, 'held']);
  await client.refundCheckout('CHK-9', 2000, 4000);
  await client.refundCheckout('CHK-9', 2000, 6000);
  assert.deepEqual(seen.map((s) => s.key), ['abu-refund-CHK-9-to-4000', 'abu-refund-CHK-9-to-4000', 'abu-refund-CHK-9-to-6000']);
  assert.equal(seen[0].body.amount, 20);
});

test('leaving a wallet payment closes it at Anbarr Pay first, so only one way to pay stays open', async () => {
  const store = memoryPaymentStore();
  const { gateway, calls } = fakeGateway();
  await startPayment(WALLET_ORDER, { store, gateway });
  const phone = await startPayment(ORDER, { store, gateway });
  assert.equal(phone.method, 'orange');
  assert.equal(phone.attempt, 2);
  assert.deepEqual(calls.map((c) => c.op), ['create', 'cancel', 'create', 'pay']);
  assert.equal((await store.byCheckout('chk_1'))?.status, 'cancelled');
});

test('a buyer who has just paid at Anbarr Pay cannot pay again, switch to cash or lose the payment by cancelling', async () => {
  const store = memoryPaymentStore();
  const { gateway, calls } = fakeGateway({
    // What Anbarr Pay answers once the checkout is paid: closing is refused.
    cancelCheckout: async () => {
      throw new AnbarrPayError('Cannot expire session with status "paid".', 400, 'x');
    },
    getCheckout: async (id) => ({ id, status: 'succeeded', amount_minor: 125050 }),
  });
  const open = await startPayment(WALLET_ORDER, { store, gateway });
  const alreadyPaid = (error: unknown) => error instanceof PaymentRequestError && error.code === 'ALREADY_PAID';
  await assert.rejects(startPayment(ORDER, { store, gateway }), alreadyPaid);
  await assert.rejects(switchToCash('ord-1', { store, gateway }), alreadyPaid);
  await assert.rejects(closeOpenPayment(open, { store, gateway }), alreadyPaid);
  assert.equal(calls.filter((c) => c.op === 'create').length, 1, 'no second checkout was opened');
  assert.equal((await store.latest('ord-1'))?.status, 'awaiting_payment', 'left for the webhook to secure');

  // The buyer's screen asks, and the order is paid exactly as a webhook would have done it.
  const later = () => new Date(Date.now() + 60_000);
  const { record, changed } = await refreshPayment('ord-1', { store, gateway, now: later });
  assert.equal(changed, true);
  assert.equal(record?.status, 'paid');
});

test('an unreachable Anbarr Pay keeps the open payment instead of guessing', async () => {
  const store = memoryPaymentStore();
  const { gateway } = fakeGateway({
    cancelCheckout: async () => {
      throw new AnbarrPayError('unreachable', 503, 'Mobile money is not responding right now.');
    },
  });
  await startPayment(WALLET_ORDER, { store, gateway });
  await assert.rejects(switchToCash('ord-1', { store, gateway }), AnbarrPayError);
  assert.equal((await store.latest('ord-1'))?.status, 'awaiting_payment');
  assert.equal(store.orderPayments.get('ord-1')?.method, 'anbarr');
});

test('an expired wallet checkout can be paid again with a new one', async () => {
  const store = memoryPaymentStore();
  const { gateway } = fakeGateway();
  await startPayment(WALLET_ORDER, { store, gateway });
  await handlePaymentWebhook(event('evt-x', 'chk_1', 'expired'), { store });
  const view = paymentView(await store.latest('ord-1'), gateway)!;
  assert.equal(view.canRetry, true);
  assert.equal(view.checkoutUrl, null);
  assert.equal((await startPayment(WALLET_ORDER, { store, gateway })).checkoutId, 'chk_2');
});

test('a seller waits for an Anbarr Pay order to be paid', () => {
  assert.match(String(paymentGate({ payment_method: 'anbarr', payment_status: 'awaiting_payment' })), /Anbarr Pay/);
  assert.equal(paymentGate({ payment_method: 'anbarr', payment_status: 'paid' }), null);
});

// ---- paying inside ABU's page --------------------------------------------------------------

const EMBED_CONFIG = {
  baseUrl: 'https://pay.example',
  apiKey: 'sk_anbarr_0123456789',
  webhookSecret: SECRET,
  returnUrl: 'https://abu.example/order',
  methods: ['anbarr' as const],
  embedOrigin: 'https://abu.example',
};

test('the embed origin must be https, or localhost outside production', () => {
  assert.equal(embedOriginFromEnv('https://www.abumarketplace.shop/checkout'), 'https://www.abumarketplace.shop');
  assert.equal(embedOriginFromEnv('http://abu.example'), null);
  assert.equal(embedOriginFromEnv('http://localhost:3000', 'development'), 'http://localhost:3000');
  assert.equal(embedOriginFromEnv('http://localhost:3000', 'production'), null);
  assert.equal(embedOriginFromEnv('not a url'), null);
  assert.equal(embedOriginFromEnv(undefined), null);
});

test('the embed origin defaults to ABU\'s own site, and "off" turns it off', () => {
  assert.equal(embedOriginFromEnv(undefined, 'production', 'https://www.abumarketplace.shop'), 'https://www.abumarketplace.shop');
  assert.equal(embedOriginFromEnv('', 'production', 'https://abu.example/'), 'https://abu.example');
  assert.equal(embedOriginFromEnv('off', 'production', 'https://abu.example'), null);
  assert.equal(embedOriginFromEnv('OFF'), null);
  assert.equal(embedOriginFromEnv('https://shop.example', 'production', 'https://abu.example'), 'https://shop.example');

  const env = {
    ANBARR_PAY_BASE_URL: 'https://pay.example',
    ANBARR_PAY_API_KEY: 'sk_anbarr_0123456789',
    ANBARR_PAY_WEBHOOK_SECRET: SECRET,
  };
  assert.equal(anbarrConfigFromEnv(env).config?.embedOrigin, 'https://www.abumarketplace.shop');
  assert.equal(anbarrConfigFromEnv({ ...env, PUBLIC_SITE_URL: 'https://abu.example' }).config?.embedOrigin, 'https://abu.example');
  assert.equal(anbarrConfigFromEnv({ ...env, ANBARR_PAY_EMBED_ORIGIN: 'off' }).config?.embedOrigin, null);
});

test('with an embed origin, ABU asks for a framable checkout and keeps only Anbarr Pay’s own frame address', async () => {
  const seen: Array<{ url: string; init: RequestInit }> = [];
  const answer = (embedUrl: string) => async (url: string, init: RequestInit) => {
    seen.push({ url, init });
    return new Response(JSON.stringify({ session: { id: 'CHK-7', status: 'open', amount: 10 }, embedUrl }), { status: 201 });
  };
  const input = { orderId: 'ord-1', attempt: 1, amountMinor: 1000, buyerEmail: '', buyerPhone: '', paymentCode: 'ABU-1-1' };

  const client = createAnbarrClient(EMBED_CONFIG, answer('https://pay.example/embed/checkout/CHK-7'));
  const created = await client.createCheckout(input);
  assert.equal(created.embed_url, 'https://pay.example/embed/checkout/CHK-7');
  assert.equal(JSON.parse(String(seen[0].init.body)).embedOrigin, 'https://abu.example');
  assert.equal((seen[0].init.headers as Record<string, string>)['Idempotency-Key'], 'abu-ord-1-1-embed');
  assert.equal(client.embedOrigin(), 'https://abu.example');

  const elsewhere = createAnbarrClient(EMBED_CONFIG, answer('https://evil.example/embed/checkout/CHK-7'));
  assert.equal((await elsewhere.createCheckout(input)).embed_url, null);
});

test('an Anbarr Pay that refuses the embed origin still takes the payment on its own page', async () => {
  const bodies: Array<Record<string, unknown>> = [];
  const client = createAnbarrClient(EMBED_CONFIG, async (_url, init) => {
    const body = JSON.parse(String(init.body));
    bodies.push(body);
    if (body.embedOrigin) {
      return new Response(JSON.stringify({ error: 'embedOrigin must be an https origin listed exactly in this API key\'s allowed origins.' }), { status: 400 });
    }
    return new Response(JSON.stringify({ session: { id: 'CHK-8', status: 'open', amount: 10 } }), { status: 201 });
  });
  const created = await client.createCheckout({ orderId: 'ord-2', attempt: 1, amountMinor: 1000, buyerEmail: '', buyerPhone: '', paymentCode: 'ABU-2-1' });
  assert.equal(created.id, 'CHK-8');
  assert.equal(created.embed_url, undefined);
  assert.equal(bodies.length, 2);
  assert.equal('embedOrigin' in bodies[1], false);
});

test('only a wallet payment with a frame address, on a shop that embeds, is shown in a frame', async () => {
  const store = memoryPaymentStore();
  const { gateway } = fakeGateway({
    createCheckout: async () => ({ id: 'chk_e', status: 'created', amount_minor: 125050, embed_url: 'https://pay.example/embed/checkout/chk_e' }),
  });
  const record = await startPayment(WALLET_ORDER, { store, gateway });
  assert.equal(record.embedUrl, 'https://pay.example/embed/checkout/chk_e');
  const embedding = { ...gateway, embedOrigin: () => 'https://abu.example' } as AnbarrClient;
  const view = paymentView(record, embedding)!;
  assert.equal(view.embedUrl, 'https://pay.example/embed/checkout/chk_e');
  assert.equal(view.embedOrigin, 'https://abu.example');
  // A shop with the embedded checkout switched off sends the buyer to Anbarr Pay's page as before.
  assert.equal(paymentView(record, gateway)!.embedUrl, null);
});
