import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import express from 'express';
import { createOps, memoryOpsStore, OPS_UNITS, signalsFor, type Seen } from '../server/ops.ts';

const seen = (overrides: Partial<Seen> = {}): Seen => ({
  method: 'GET',
  path: '/api/products',
  query: '',
  status: 200,
  matchedRoute: true,
  ip: '203.0.113.7',
  authCode: null,
  bodyText: '',
  ...overrides,
});

test('ordinary shopping is not treated as suspicious', () => {
  assert.deepEqual(signalsFor(seen()), []);
  assert.deepEqual(signalsFor(seen({ path: '/api/products/abc', status: 404 })), [], 'a missing product is normal');
  assert.deepEqual(
    signalsFor(seen({ method: 'POST', path: '/api/products', bodyText: JSON.stringify({ title: "Mama's 2-in-1 rice cooker, 5L" }) })),
    [],
  );
  assert.deepEqual(signalsFor(seen({ path: '/assets/index.js', status: 404, matchedRoute: false })), [], 'only the API is watched');
});

test('each kind of attack is recognised', () => {
  assert.deepEqual(signalsFor(seen({ path: '/api/.env', status: 404, matchedRoute: false })), ['probe']);
  assert.deepEqual(signalsFor(seen({ path: '/api/does-not-exist', status: 404, matchedRoute: false })), ['probe']);
  assert.ok(signalsFor(seen({ query: 'q=1%27%20UNION%20SELECT%20password%20FROM%20users' })).includes('hostile'));
  assert.ok(signalsFor(seen({ method: 'POST', bodyText: '{"title":"<script>alert(1)</script>"}' })).includes('hostile'));
  assert.deepEqual(signalsFor(seen({ method: 'POST', status: 403, matchedRoute: false })), ['cross_site']);
  assert.deepEqual(signalsFor(seen({ status: 401, authCode: 'signature-mismatch' })), ['forged_token']);
  assert.deepEqual(signalsFor(seen({ status: 401, authCode: 'token-expired' })), [], 'an expired session is not an attack');
  assert.deepEqual(signalsFor(seen({ path: '/api/admin/orders', status: 403 })), ['admin_probe']);
  assert.deepEqual(signalsFor(seen({ status: 429 })), ['rate_limited']);
  assert.deepEqual(signalsFor(seen({ path: '/api/orders/o1/verify-delivery-key', method: 'POST', status: 429 })), ['key_guess']);
  assert.deepEqual(
    signalsFor(seen({ path: '/api/orders/o1/delivery-key', status: 429 })),
    ['rate_limited'],
    'a buyer opening their own key too often is not guessing',
  );
  assert.deepEqual(signalsFor(seen({ method: 'POST', path: '/api/payments/anbarr/webhook', status: 401 })), ['bad_webhook']);
  assert.deepEqual(signalsFor(seen({ method: 'POST', path: '/api/orders', status: 201 })), ['order']);
  assert.deepEqual(signalsFor(seen({ method: 'POST', path: '/api/orders/o1/cancel', status: 200 })), ['cancel']);
});

test('a scanner raises one urgent alert, is shut out, and the owner is told once', async () => {
  const store = memoryOpsStore();
  const told: string[] = [];
  const ops = createOps({ store, notify: async (alert) => void told.push(alert.title) });
  for (let i = 0; i < 8; i += 1) await ops.observe(seen({ path: `/api/wp-admin/${i}`, status: 404, matchedRoute: false }));

  const alerts = await store.listAlerts();
  assert.equal(alerts.length, 1, 'repeats add hits to the same alert');
  assert.equal(alerts[0].severity, 'high');
  assert.equal(alerts[0].hits, 3, 'opened at the 6th scan, then two more hits');
  assert.deepEqual(told, [alerts[0].title], 'one email, not one per hit');
  const blocks = await store.activeBlocks(new Date().toISOString());
  assert.deepEqual(blocks.map((b) => b.ip), ['203.0.113.7']);
  assert.equal(blocks[0].created_by, 'automatic');
  const minutes = (Date.parse(blocks[0].until) - Date.now()) / 60000;
  assert.ok(minutes > 55 && minutes <= 60, `first block lasts an hour, got ${minutes}`);
});

test('a medium alert is not emailed, and an allow-listed address is never shut out', async () => {
  const store = memoryOpsStore();
  const told: string[] = [];
  const ops = createOps({ store, notify: async (alert) => void told.push(alert.title), allowIps: ['198.51.100.1'] });
  await ops.observe(seen({ query: 'q=<script>' }));
  assert.equal((await store.listAlerts())[0].severity, 'medium');
  assert.deepEqual(told, []);

  for (let i = 0; i < 10; i += 1) await ops.observe(seen({ ip: '198.51.100.1', path: '/api/.git/config', status: 404, matchedRoute: false }));
  assert.equal((await store.activeBlocks(new Date().toISOString())).length, 0);
});

test('a repeat offender is shut out four times longer', async () => {
  const store = memoryOpsStore();
  const ops = createOps({ store });
  const attack = () => ops.observe(seen({ method: 'POST', bodyText: '{"q":"1 UNION SELECT card FROM wallets"}' }));
  for (let i = 0; i < 3; i += 1) await attack();
  const first = (await store.activeBlocks(new Date().toISOString()))[0];
  assert.ok((Date.parse(first.until) - Date.now()) / 3600000 > 23, 'attack text: a day');

  await ops.unblockByAdmin('203.0.113.7', 'owner@example.test');
  for (let i = 0; i < 3; i += 1) await attack();
  const second = (await store.activeBlocks(new Date().toISOString()))[0];
  assert.ok((Date.parse(second.until) - Date.now()) / 3600000 > 95, 'second time: four days');
});

test('admins can shut out and let back in, and every action is logged', async () => {
  const store = memoryOpsStore();
  const ops = createOps({ store });
  await ops.blockByAdmin('192.0.2.44', 1, 'Testing', 'owner@example.test');
  assert.ok((await ops.blockedUntil('192.0.2.44')) > Date.now());
  assert.equal(await ops.unblockByAdmin('192.0.2.44', 'owner@example.test'), true);
  assert.equal(await ops.blockedUntil('192.0.2.44'), 0);
  const log = await store.listActions(10);
  assert.deepEqual(log.map((a) => a.action), ['Let an address back in', 'Shut out an address']);

  await ops.observe(seen({ query: 'x=../../etc/passwd' }));
  const [alert] = await store.listAlerts();
  await ops.closeAlert(alert.id, 'owner@example.test', 'Checked, nothing taken');
  const [closed] = await store.listAlerts();
  assert.equal(closed.status, 'closed');
  assert.equal(closed.note, 'Checked, nothing taken');
});

test('the money check runs at most every 15 minutes unless forced', async () => {
  let clock = Date.parse('2026-12-12T10:00:00Z');
  const store = memoryOpsStore();
  let checks = 0;
  store.stuckPayments = async () => {
    checks += 1;
    return 2;
  };
  const ops = createOps({ store, now: () => clock });
  assert.equal((await ops.sweep()).ran, true);
  clock += 5 * 60 * 1000;
  assert.equal((await ops.sweep()).ran, false);
  assert.equal((await ops.sweep(true)).ran, true, 'the daily cron and "Check now" always run');
  clock += 16 * 60 * 1000;
  assert.equal((await ops.sweep()).ran, true);
  assert.equal(checks, 3);
  const [alert] = await store.listAlerts();
  assert.equal(alert.title, 'Payments stuck in processing');
  assert.equal(alert.hits, 3, 'the same stuck payments stay one alert');
});

test('the overview gives the admin the units and counts, and no rule numbers', async () => {
  const store = memoryOpsStore();
  const ops = createOps({ store });
  await ops.observe(seen({ status: 429 }));
  await ops.observe(seen({ method: 'POST', path: '/api/orders', status: 201 }));
  const view = await ops.overview();
  assert.deepEqual(view.units.map((u) => u.name), Object.values(OPS_UNITS).map((u) => u.name));
  assert.equal(view.totals.refused24h, 1, 'orders are activity, not refusals');
  assert.deepEqual(view.activity.map((a) => a.label).sort(), ['Floods slowed down', 'Orders placed']);
  assert.ok(!/threshold|window|blockMin/.test(JSON.stringify(view)));
});

test('over HTTP, a shut-out address is refused, while payment callbacks still get through', async () => {
  const store = memoryOpsStore();
  const ops = createOps({ store });
  const pending: Promise<unknown>[] = [];
  const app = express();
  app.set('trust proxy', true);
  app.use(ops.middleware((work) => void pending.push(work), () => null));
  app.use(express.json());
  app.get('/api/products', (_req, res) => res.json({ success: true, data: [] }));
  app.post('/api/payments/anbarr/webhook', (_req, res) => res.json({ success: true }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const from = (ip: string) => ({ headers: { 'x-forwarded-for': ip } });
  try {
    for (let i = 0; i < 6; i += 1) {
      const res = await fetch(`${base}/api/phpmyadmin/index.php`, from('203.0.113.9'));
      assert.equal(res.status, 404);
      await Promise.all(pending.splice(0));
    }
    const refused = await fetch(`${base}/api/products`, from('203.0.113.9'));
    assert.equal(refused.status, 403);
    const body = (await refused.json()) as { error: string };
    assert.equal(body.error, 'Please try again later.', 'the reply says nothing about why');

    const neighbour = await fetch(`${base}/api/products`, from('203.0.113.10'));
    assert.equal(neighbour.status, 200, 'other addresses are not affected');

    const callback = await fetch(`${base}/api/payments/anbarr/webhook`, { method: 'POST', ...from('203.0.113.9') });
    assert.equal(callback.status, 200, 'payment callbacks are never shut out');
  } finally {
    server.close();
  }
});

test('the public app never names the watch, its units or what it looks for', () => {
  const forbidden = [
    ...Object.values(OPS_UNITS).flatMap((u) => [u.name, u.watches]),
    'Someone is scanning the app',
    'Forged sign-ins',
    'attack text',
  ];
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(tsx?|css|html)$/.test(entry.name)) files.push(full);
    }
  };
  walk(path.resolve('src'));
  files.push(path.resolve('index.html'));
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8').toLowerCase();
    for (const phrase of forbidden) {
      assert.ok(!text.includes(phrase.toLowerCase()), `${path.relative(process.cwd(), file)} mentions "${phrase}"`);
    }
  }
});
