import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { fakeDatabase, supabaseExports } from './helpers/fakeDatabase.ts';

/**
 * A seller's phone buzzes once for each new order: an app notification where they have the ABU
 * app, otherwise a WhatsApp message or SMS when that is set up. This runs the real alert, push
 * and seller code against an in-memory stand-in for the Supabase tables.
 *
 * Needs Node's module mocks, which `npm test` turns on.
 */

const { client, tables, broken } = fakeDatabase(
  { store_submissions: [], notifications: [], orders: [], order_items: [], push_devices: [], seller_order_alerts: [] },
  { unique: { seller_order_alerts: ['order_id', 'owner_id'], push_devices: ['token'] } },
);
mock.module(new URL('../server/supabase.ts', import.meta.url).href, { namedExports: supabaseExports(client) });

const { alertSellersOfNewOrder } = await import('../server/sellerAlerts.ts');
const { savePushDevice } = await import('../server/push.ts');
const { notifySellers } = await import('../server/sellers.ts');

type Sent = { token: string; title: string; body: string; link?: string; channel?: string };

function fakePush(answers: Record<string, 'sent' | 'gone' | 'failed'> = {}) {
  const sent: Sent[] = [];
  return {
    sent,
    sender: {
      async send(token: string, message: { title: string; body: string; link?: string; channel?: string }) {
        sent.push({ token, ...message });
        return answers[token] ?? 'sent';
      },
    },
  };
}

function fakeTexts(channel: 'whatsapp' | 'sms' = 'sms', works = true) {
  const sent: Array<{ phone: string; trackingNumber: string; items: string; total: string }> = [];
  return { sent, sender: { channel, async send(text: (typeof sent)[number]) { sent.push(text); return works; } } };
}

const order = { id: 'ord-a1', trackingNumber: 'ABU-SL-10001', currency: 'SLE' as const };
const alert = (ownerId: string, phone = '076 123 456') => ({
  ownerId,
  phone,
  title: 'Payment received. Pack the order',
  body: '2 × Solar panel (SLE 3,000) is paid for.',
  lines: [{ sellerId: 'store-1', title: 'Solar panel', quantity: 2, unitPriceSLE: 1500 }],
});

const reset = () => {
  tables.push_devices.length = 0;
  tables.seller_order_alerts.length = 0;
  broken.clear();
};

test('an app notification goes to every phone of the seller, with the inbox message words', async () => {
  reset();
  await savePushDevice('seller1', 'token-phone-one-aaaaaaaaaaaa', 'android');
  await savePushDevice('seller1', 'token-phone-two-bbbbbbbbbbbb', 'android');
  await savePushDevice('someone-else', 'token-other-cccccccccccccc', 'android');
  const push = fakePush();
  const texts = fakeTexts();

  const reached = await alertSellersOfNewOrder(order, [alert('seller1')], { push: push.sender, texts: texts.sender });

  assert.equal(reached.get('seller1'), 'push');
  assert.deepEqual(push.sent.map((s) => s.token).sort(), ['token-phone-one-aaaaaaaaaaaa', 'token-phone-two-bbbbbbbbbbbb']);
  assert.equal(push.sent[0].title, 'Payment received. Pack the order');
  assert.equal(push.sent[0].link, '/?inbox=1');
  assert.equal(push.sent[0].channel, 'orders');
  assert.equal(texts.sent.length, 0, 'no text when the app notification arrived');
  assert.deepEqual(tables.seller_order_alerts.map((r) => [r.order_id, r.owner_id, r.channel]), [['ord-a1', 'seller1', 'push']]);
});

test('the same order never alerts the same seller twice', async () => {
  reset();
  await savePushDevice('seller1', 'token-phone-one-aaaaaaaaaaaa', 'android');
  const push = fakePush();
  const deps = { push: push.sender, texts: fakeTexts().sender };

  await alertSellersOfNewOrder(order, [alert('seller1')], deps);
  const again = await alertSellersOfNewOrder(order, [alert('seller1')], deps);

  assert.equal(again.get('seller1'), 'already');
  assert.equal(push.sent.length, 1);
  // Another order is news again.
  await alertSellersOfNewOrder({ ...order, id: 'ord-a2' }, [alert('seller1')], deps);
  assert.equal(push.sent.length, 2);
});

test('a seller without the app gets a text with their order, items and total', async () => {
  reset();
  const texts = fakeTexts('whatsapp');

  const reached = await alertSellersOfNewOrder(order, [alert('seller2')], { push: fakePush().sender, texts: texts.sender });

  assert.equal(reached.get('seller2'), 'whatsapp');
  assert.deepEqual(texts.sent, [{ phone: '076 123 456', trackingNumber: 'ABU-SL-10001', items: '2 × Solar panel', total: 'SLE 3,000' }]);
  assert.equal(tables.seller_order_alerts[0].channel, 'whatsapp');
});

test('a phone whose app was removed is forgotten, and the seller gets the text instead', async () => {
  reset();
  await savePushDevice('seller3', 'token-uninstalled-dddddddddd', 'android');
  const texts = fakeTexts();

  const reached = await alertSellersOfNewOrder(order, [alert('seller3')], {
    push: fakePush({ 'token-uninstalled-dddddddddd': 'gone' }).sender,
    texts: texts.sender,
  });

  assert.equal(reached.get('seller3'), 'sms');
  assert.equal(tables.push_devices.length, 0);
  assert.equal(texts.sent.length, 1);
});

test('with texts off, a seller without the app is still only marked once', async () => {
  reset();
  const reached = await alertSellersOfNewOrder(order, [alert('seller4')], { push: fakePush().sender, texts: null });
  assert.equal(reached.get('seller4'), 'none');
  assert.equal(tables.seller_order_alerts[0].channel, 'none');
});

test('when the database cannot record the alert, nothing is sent rather than risk a second buzz', async () => {
  reset();
  await savePushDevice('seller1', 'token-phone-one-aaaaaaaaaaaa', 'android');
  broken.add('seller_order_alerts');
  const push = fakePush();
  const texts = fakeTexts();

  const reached = await alertSellersOfNewOrder(order, [alert('seller1')], { push: push.sender, texts: texts.sender });

  assert.equal(reached.get('seller1'), 'already');
  assert.equal(push.sent.length + texts.sent.length, 0);
});

test('while neither push nor texts are set up, nothing is touched', async () => {
  reset();
  const reached = await alertSellersOfNewOrder(order, [alert('seller1')], { push: null, texts: null });
  assert.equal(reached.size, 0);
  assert.equal(tables.seller_order_alerts.length, 0);
});

test('a new or paid order texts the seller from the shop’s settings; later steps do not', async () => {
  reset();
  tables.store_submissions.push({
    id: '00000000-0000-0000-0000-000000000001',
    kind: 'store',
    owner_id: 'owner-bo',
    owner_email: 'bo@example.com',
    owner_name: 'Isata',
    name: 'Bo Solar Works',
    phone: '076 123 456',
    status: 'approved',
    created_store_id: 'store-bo-solar',
  });
  const calls: Array<{ url: string; body: string }> = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), body: String(init.body) });
    return new Response('{}', { status: 201 });
  }) as typeof fetch;
  Object.assign(process.env, { SELLER_ORDER_TEXTS: 'sms', TWILIO_ACCOUNT_SID: 'AC123', TWILIO_AUTH_TOKEN: 'secret' });
  try {
    const lines = [{ sellerId: 'store-bo-solar', title: 'Solar panel', quantity: 2, unitPriceSLE: 1500 }];
    const paidOrder = { id: 'ord-live-1', trackingNumber: 'ABU-SL-20002', recipientName: 'Aminata', destinationName: 'Bo' };

    await notifySellers('paid', paidOrder, lines);
    for (let i = 0; i < 50 && !calls.length; i += 1) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /api\.twilio\.com\/2010-04-01\/Accounts\/AC123\/Messages\.json$/);
    const sms = new URLSearchParams(calls[0].body);
    assert.equal(sms.get('To'), '+23276123456');
    assert.equal(sms.get('From'), 'ABU');
    assert.match(sms.get('Body') ?? '', /new order ABU-SL-20002: 2 x Solar panel \(SLE 3,000\)/);

    // The payment notice arriving a second time, and the order moving on, send nothing more.
    await notifySellers('paid', paidOrder, lines);
    await notifySellers('delivered', paidOrder, lines);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(calls.length, 1);
  } finally {
    globalThis.fetch = realFetch;
    for (const key of ['SELLER_ORDER_TEXTS', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN']) delete process.env[key];
  }
});
