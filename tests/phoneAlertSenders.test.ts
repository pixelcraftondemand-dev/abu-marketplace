import assert from 'node:assert/strict';
import { createVerify, generateKeyPairSync } from 'node:crypto';
import { mock, test } from 'node:test';
import { fakeDatabase, supabaseExports } from './helpers/fakeDatabase.ts';
import { forgetThisPhone, linkFromNotification, PUSH_TOKEN_KEY, pushPlugin, startPhoneAlerts } from '../src/lib/phoneAlerts.ts';

const { client, tables } = fakeDatabase({ push_devices: [] }, { unique: { push_devices: ['token'] } });
mock.module(new URL('../server/supabase.ts', import.meta.url).href, { namedExports: supabaseExports(client) });

const { createPushSender, isPushToken, safeLink, serviceAccountFromEnv, signedAssertion } = await import('../server/push.ts');
const { shortItems, smsBody, textSenderFromEnv } = await import('../server/sellerTexts.ts');
const { installPushRoutes } = await import('../server/pushRoutes.ts');

/**
 * The parts of seller phone alerts that talk to Firebase, WhatsApp and Twilio, the shop routes
 * the app calls, and the app side that asks for permission. Nothing here goes on the network.
 *
 * Needs Node's module mocks, which `npm test` turns on.
 */

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const account = { projectId: 'abu-test', clientEmail: 'push@abu-test.iam.gserviceaccount.com', privateKey: pem };
const keyJson = JSON.stringify({ type: 'service_account', project_id: 'abu-test', client_email: account.clientEmail, private_key: pem });

test('the Firebase key is read as JSON or base64, and anything else leaves push off', () => {
  assert.deepEqual(serviceAccountFromEnv(keyJson), account);
  assert.deepEqual(serviceAccountFromEnv(Buffer.from(keyJson).toString('base64')), account);
  assert.equal(serviceAccountFromEnv(undefined), null);
  assert.equal(serviceAccountFromEnv('not a key'), null);
  assert.equal(serviceAccountFromEnv(JSON.stringify({ project_id: 'x' })), null);
});

test('the sign-in sent to Google is signed with the service account key', () => {
  const [header, claims, signature] = signedAssertion(account, 1_800_000_000).split('.');
  const verifier = createVerify('RSA-SHA256');
  verifier.update(`${header}.${claims}`);
  assert.ok(verifier.verify(publicKey, Buffer.from(signature, 'base64url')));
  const body = JSON.parse(Buffer.from(claims, 'base64url').toString());
  assert.equal(body.iss, account.clientEmail);
  assert.equal(body.scope, 'https://www.googleapis.com/auth/firebase.messaging');
  assert.equal(body.exp - body.iat, 3600);
});

function fakeGoogle(answer: (url: string) => Response) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetcher = async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    if (url === 'https://oauth2.googleapis.com/token') {
      return new Response(JSON.stringify({ access_token: 'ya29.test', expires_in: 3600 }), { status: 200 });
    }
    return answer(url);
  };
  return { calls, fetcher };
}

test('a notification goes to FCM with the order channel, and Google is asked to sign in only once', async () => {
  const google = fakeGoogle(() => new Response('{"name":"projects/abu-test/messages/1"}', { status: 200 }));
  const sender = createPushSender(account, { fetch: google.fetcher, now: () => 1_800_000_000_000 });

  assert.equal(await sender.send('token-a', { title: 'You made a sale', body: '1 × Lamp', link: '/?inbox=1' }), 'sent');
  assert.equal(await sender.send('token-b', { title: 'You made a sale', body: '1 × Lamp', link: 'https://evil.example' }), 'sent');

  const sends = google.calls.filter((call) => call.url.includes('fcm.googleapis.com'));
  assert.equal(google.calls.length - sends.length, 1, 'one sign-in for both');
  assert.equal(sends[0].url, 'https://fcm.googleapis.com/v1/projects/abu-test/messages:send');
  assert.equal((sends[0].init.headers as Record<string, string>).Authorization, 'Bearer ya29.test');
  const message = JSON.parse(String(sends[0].init.body)).message;
  assert.equal(message.token, 'token-a');
  assert.deepEqual(message.notification, { title: 'You made a sale', body: '1 × Lamp' });
  assert.equal(message.android.priority, 'HIGH');
  assert.equal(message.android.notification.channel_id, 'orders');
  assert.equal(JSON.parse(String(sends[1].init.body)).message.data.link, '/?inbox=1', 'only shop pages open');
});

test('FCM forgetting a token is told apart from a passing failure', async () => {
  const gone = createPushSender(account, {
    fetch: fakeGoogle(() => new Response(JSON.stringify({ error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }), { status: 404 })).fetcher,
  });
  assert.equal(await gone.send('token-a', { title: 't', body: 'b' }), 'gone');
  const down = createPushSender(account, { fetch: fakeGoogle(() => new Response('{}', { status: 503 })).fetcher });
  assert.equal(await down.send('token-a', { title: 't', body: 'b' }), 'failed');
  const offline = createPushSender(account, {
    fetch: async () => {
      throw new Error('getaddrinfo ENOTFOUND');
    },
  });
  assert.equal(await offline.send('token-a', { title: 't', body: 'b' }), 'failed');
});

test('only FCM-shaped tokens and shop pages are accepted', () => {
  assert.equal(isPushToken('dGhpcyBpcyBh:APA91bHk-test_token.value'), true);
  assert.equal(isPushToken('short'), false);
  assert.equal(isPushToken('has spaces in it, not a token at all'), false);
  assert.equal(isPushToken(42), false);
  assert.equal(safeLink('/order/1'), '/order/1');
  assert.equal(safeLink('//evil.example'), '/?inbox=1');
  assert.equal(safeLink(undefined), '/?inbox=1');
});

const sampleText = { phone: '076 123 456', trackingNumber: 'ABU-SL-1', items: '2 × Solar panel', total: 'SLE 3,000' };

test('texts are off unless a channel and its keys are set', () => {
  assert.equal(textSenderFromEnv({}), null);
  assert.equal(textSenderFromEnv({ SELLER_ORDER_TEXTS: 'off' }), null);
  assert.equal(textSenderFromEnv({ SELLER_ORDER_TEXTS: 'whatsapp', WHATSAPP_TOKEN: 'x' }), null);
  assert.equal(textSenderFromEnv({ SELLER_ORDER_TEXTS: 'sms', TWILIO_ACCOUNT_SID: 'AC1' }), null);
  assert.equal(textSenderFromEnv({ SELLER_ORDER_TEXTS: 'WhatsApp', WHATSAPP_TOKEN: 'x', WHATSAPP_PHONE_NUMBER_ID: '1' })?.channel, 'whatsapp');
});

test('the WhatsApp message fills the approved template with the order, items and total', async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const sender = textSenderFromEnv(
    { SELLER_ORDER_TEXTS: 'whatsapp', WHATSAPP_TOKEN: 'EAAG', WHATSAPP_PHONE_NUMBER_ID: '1234' },
    async (url, init) => (calls.push({ url, init }), new Response('{}', { status: 200 })),
  )!;

  assert.equal(await sender.send(sampleText), true);
  assert.equal(calls[0].url, 'https://graph.facebook.com/v26.0/1234/messages');
  const body = JSON.parse(String(calls[0].init.body));
  assert.equal(body.to, '23276123456');
  assert.equal(body.template.name, 'abu_new_order');
  assert.deepEqual(
    body.template.components[0].parameters.map((p: { text: string }) => p.text),
    ['ABU-SL-1', '2 × Solar panel', 'SLE 3,000'],
  );
});

test('an SMS is short, plain and from the shop name; a number that is not a Sierra Leone mobile is skipped', async () => {
  const calls: string[] = [];
  const sender = textSenderFromEnv(
    { SELLER_ORDER_TEXTS: 'sms', TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: 't', TWILIO_SMS_FROM: 'ABUShop' },
    async (_url, init) => (calls.push(String(init.body)), new Response('{}', { status: 400 })),
  )!;
  assert.equal(await sender.send(sampleText), false, 'a refused message is reported');
  assert.equal(new URLSearchParams(calls[0]).get('From'), 'ABUShop');
  assert.equal(await sender.send({ ...sampleText, phone: '12' }), false);
  assert.equal(calls.length, 1);
  assert.match(smsBody(sampleText), /^ABU Marketplace: new order ABU-SL-1: 2 x Solar panel \(SLE 3,000\)\./);
  assert.ok(shortItems('x'.repeat(200)).endsWith('and more'));
  assert.ok(shortItems('x'.repeat(200)).length <= 80);
});

/** Just enough of Express to call the route handlers. */
function fakeApp() {
  const routes = new Map<string, (req: any, res: any) => Promise<unknown>>();
  const add = (method: string) => (path: string, handler: any) => routes.set(`${method} ${path}`, handler);
  const app = { get: add('GET'), post: add('POST'), delete: add('DELETE') };
  const call = async (method: string, path: string, req: Record<string, unknown> = {}) => {
    const out: { status: number; body: any } = { status: 200, body: null };
    const res = {
      status(code: number) {
        out.status = code;
        return res;
      },
      json(body: unknown) {
        out.body = body;
        return res;
      },
      setHeader() {},
    };
    await routes.get(`${method} ${path}`)!({ headers: {}, ip: `10.0.0.${routes.size}`, originalUrl: path, body: {}, ...req }, res);
    return out;
  };
  return { app, call };
}

test('only signed-in sellers are asked to allow notifications, and only once push is set up', async () => {
  let ready = true;
  const { app, call } = fakeApp();
  installPushRoutes(app as any, {
    currentUser: async (req: any) => (req.user ? { id: req.user } : null),
    sells: async (id) => id === 'seller',
    pushReady: () => ready,
  });
  assert.equal((await call('GET', '/api/push/setup')).status, 401);
  assert.equal((await call('GET', '/api/push/setup', { user: 'buyer' })).body.ask, false);
  ready = false;
  assert.equal((await call('GET', '/api/push/setup', { user: 'seller' })).body.ask, false);
  assert.equal((await call('POST', '/api/push/devices', { user: 'seller', body: { token: 'bad token' } })).status, 400);
  assert.equal((await call('POST', '/api/push/devices', { body: { token: 'dGhpcyBpcyBh:APA91bHk-test' } })).status, 401);

  // A phone moves to whoever signs in on it last, and sign-out forgets it.
  const token = 'dGhpcyBpcyBh:APA91bHk-test';
  assert.equal((await call('POST', '/api/push/devices', { user: 'seller', body: { token, platform: 'android' } })).status, 200);
  assert.equal((await call('POST', '/api/push/devices', { user: 'other', body: { token, platform: 'ios' } })).status, 200);
  assert.deepEqual(tables.push_devices.map((row) => [row.token, row.user_id, row.platform]), [[token, 'other', 'ios']]);
  assert.equal((await call('DELETE', '/api/push/devices', { body: { token } })).status, 200);
  assert.equal(tables.push_devices.length, 0);
});

function fakeCapacitor(permission: 'granted' | 'denied' | 'prompt' = 'prompt', answer: 'granted' | 'denied' = 'granted') {
  const listeners = new Map<string, (payload: any) => void>();
  const log: string[] = [];
  const plugin = {
    async checkPermissions() {
      return { receive: permission };
    },
    async requestPermissions() {
      log.push('asked');
      return { receive: answer };
    },
    async createChannel(channel: { id: string }) {
      log.push(`channel ${channel.id}`);
    },
    async register() {
      log.push('register');
      listeners.get('registration')?.({ value: 'fcm-token-from-the-phone' });
    },
    addListener(event: string, listener: (payload: any) => void) {
      listeners.set(event, listener);
      return { remove: () => void listeners.delete(event) };
    },
  };
  const win = {
    Capacitor: {
      isNativePlatform: () => true,
      isPluginAvailable: (name: string) => name === 'PushNotifications',
      getPlatform: () => 'android',
      Plugins: { PushNotifications: plugin },
    },
  };
  return { win, listeners, log };
}

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

test('in a browser or an older app, nothing is asked', () => {
  assert.equal(pushPlugin(undefined), null);
  assert.equal(pushPlugin({}), null);
  assert.equal(pushPlugin({ Capacitor: { isNativePlatform: () => true, isPluginAvailable: () => false, Plugins: {} } }), null);
  assert.equal(pushPlugin({ Capacitor: { isNativePlatform: () => false } }), null);
});

test('a seller in the app is asked once, and the phone is handed to the shop', async () => {
  const { win, log } = fakeCapacitor('prompt', 'granted');
  const storage = memoryStorage();
  const saved: Array<[string, string]> = [];
  const stop = startPhoneAlerts({
    ask: async () => true,
    save: async (token, platform) => void saved.push([token, platform]),
    open: () => undefined,
    storage,
    win,
  });
  await settle();
  assert.deepEqual(log, ['asked', 'channel orders', 'register']);
  assert.deepEqual(saved, [['fcm-token-from-the-phone', 'android']]);
  assert.equal(storage.items.get(PUSH_TOKEN_KEY), 'fcm-token-from-the-phone');
  stop();
});

test('a buyer, or a seller who said no, is not registered', async () => {
  for (const [ask, permission, answer] of [
    [false, 'prompt', 'granted'],
    [true, 'prompt', 'denied'],
    [true, 'denied', 'granted'],
  ] as const) {
    const { win, log } = fakeCapacitor(permission, answer);
    const saved: string[] = [];
    startPhoneAlerts({ ask: async () => ask, save: async (token) => void saved.push(token), open: () => undefined, storage: null, win });
    await settle();
    assert.equal(log.includes('register'), false);
    assert.deepEqual(saved, []);
  }
});

test('a tapped notification opens its shop page, never another site', async () => {
  const { win, listeners } = fakeCapacitor('granted');
  const opened: string[] = [];
  startPhoneAlerts({ ask: async () => false, save: async () => undefined, open: (link) => opened.push(link), storage: null, win });
  listeners.get('pushNotificationActionPerformed')!({ notification: { data: { link: '/?inbox=1' } } });
  listeners.get('pushNotificationActionPerformed')!({ notification: { data: { link: 'https://evil.example' } } });
  assert.deepEqual(opened, ['/?inbox=1']);
  assert.equal(linkFromNotification({ notification: { data: { link: '//evil.example' } } }), null);
});

test('signing out forgets this phone', async () => {
  const storage = memoryStorage();
  storage.setItem(PUSH_TOKEN_KEY, 'fcm-token-from-the-phone');
  const forgotten: string[] = [];
  await forgetThisPhone(async (token) => void forgotten.push(token), storage);
  assert.deepEqual(forgotten, ['fcm-token-from-the-phone']);
  assert.equal(storage.items.size, 0);
  await forgetThisPhone(async (token) => void forgotten.push(token), storage);
  assert.equal(forgotten.length, 1);
});
