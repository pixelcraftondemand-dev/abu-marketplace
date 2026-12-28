import assert from 'node:assert/strict';
import test from 'node:test';
import {
  anbarrLinkNotice,
  dueStage,
  remindUnlinkedSellers,
  type AnbarrLinkReminderDeps,
  type AnbarrLinkReminderInput,
  type UnlinkedSeller,
} from '../server/anbarrLinkReminders.ts';
import { checkStuckDeliveries, stuckParcelAlert, type StuckParcel } from '../server/stuckDeliveries.ts';
import { LOW_STOCK_BASELINE, remindLowStock, stockState, type LowStockMailInput, type StockItem } from '../server/lowStock.ts';
import { createScheduler } from '../server/scheduler.ts';
import {
  anbarrReminderDays,
  dailyJobsHour,
  jobOn,
  lowStockBelow,
  packReminderMinutes,
  stuckDeliveryHours,
  unpaidOrderMinutes,
} from '../server/jobSettings.ts';
import type { SendLedger } from '../server/jobRuns.ts';
import type { SellerNudge } from '../server/sellerNudges.ts';
import type { MailResult } from '../server/mailer.ts';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const sent: MailResult = { status: 'sent', id: 'x' } as MailResult;

/** The send ledger as the database keeps it: a claim succeeds once per key. */
function memoryLedger(): SendLedger & { keys: Set<string> } {
  const keys = new Set<string>();
  const id = (job: string, key: string) => `${job}|${key}`;
  return {
    keys,
    async claim(job, key) {
      if (keys.has(id(job, key))) return false;
      keys.add(id(job, key));
      return true;
    },
    async release(job, key) {
      keys.delete(id(job, key));
    },
    async forget(job, list) {
      for (const key of list) keys.delete(id(job, key));
    },
    async claimed(job, list) {
      return new Set(list.filter((key) => keys.has(id(job, key))));
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Settings

test('each timing has a default and one setting, and nonsense falls back to the default', () => {
  assert.equal(unpaidOrderMinutes({}), 45);
  assert.equal(unpaidOrderMinutes({ ABU_UNPAID_ORDER_MINUTES: '60' }), 60);
  assert.equal(unpaidOrderMinutes({ ABU_UNPAID_ORDER_MINUTES: 'soon' }), 45);
  assert.equal(unpaidOrderMinutes({ ABU_UNPAID_ORDER_MINUTES: '1' }), 15, 'never less than 15 minutes');
  assert.deepEqual(packReminderMinutes({}), [30, 90, 1440]);
  assert.deepEqual(packReminderMinutes({ ABU_PACK_REMINDER_MINUTES: '90, 30' }), [30, 90]);
  assert.deepEqual(packReminderMinutes({ ABU_PACK_REMINDER_MINUTES: '30,soon' }), [30, 90, 1440]);
  assert.deepEqual(anbarrReminderDays({}), [17, 7, 1, 0]);
  assert.equal(stuckDeliveryHours({}), 24);
  assert.equal(lowStockBelow({}), 3);
  assert.equal(dailyJobsHour({}), 6);
  assert.equal(jobOn('LOW_STOCK_REMINDERS', {}), true);
  assert.equal(jobOn('LOW_STOCK_REMINDERS', { LOW_STOCK_REMINDERS: 'off' }), false);
});

// ---------------------------------------------------------------------------------------------
// The scheduler

function fakeClaims() {
  const lastRun = new Map<string, number>();
  let clock = Date.parse('2027-01-10T05:00:00Z');
  return {
    lastRun,
    advance: (ms: number) => (clock += ms),
    now: () => clock,
    claim: async (job: string, everySeconds: number) => {
      const last = lastRun.get(job);
      if (last !== undefined && clock - last < everySeconds * 1000) return false;
      lastRun.set(job, clock);
      return true;
    },
  };
}

test('every 5 minutes the order sweep runs, hourly jobs once an hour, daily jobs once a day after 6 AM', async () => {
  const claims = fakeClaims();
  const runs = { frequent: 0, hourly: 0, daily: 0 };
  const finished: string[] = [];
  const scheduler = createScheduler({
    frequent: async () => ++runs.frequent,
    hourly: async () => ++runs.hourly,
    daily: async () => ++runs.daily,
    claim: claims.claim,
    finish: async (job) => void finished.push(job),
    dailyHour: () => 6,
    now: claims.now,
  });
  // From 5:00 to 7:55 UTC, one call every 5 minutes.
  for (let i = 0; i < 36; i += 1) {
    await scheduler.tick();
    claims.advance(5 * 60 * 1000);
  }
  assert.equal(runs.frequent, 36);
  assert.equal(runs.hourly, 3);
  assert.equal(runs.daily, 1, 'once, at 6:00');
  assert.ok(finished.includes('daily'));

  // Vercel's 6 AM backup the next day runs the daily block only if Supabase has not.
  claims.advance(22 * HOUR); // 6:00 the next day
  assert.equal(await scheduler.daily(), 2);
  assert.deepEqual(await scheduler.daily(), { skipped: 'ran recently' });
});

test('two callers at the same moment run each block once', async () => {
  const claims = fakeClaims();
  claims.advance(2 * HOUR); // 7:00
  let frequent = 0;
  const scheduler = createScheduler({
    frequent: async () => ++frequent,
    hourly: async () => 'ok',
    daily: async () => 'ok',
    claim: claims.claim,
    finish: async () => {},
    now: claims.now,
  });
  const [a, b] = await Promise.all([scheduler.tick(), scheduler.tick()]);
  assert.equal(frequent, 1);
  assert.deepEqual([a.daily, b.daily].sort(), ['ok', { skipped: 'ran recently' }].sort());
});

test('a block that fails is recorded and does not stop the others', async () => {
  const claims = fakeClaims();
  const finished: Array<[string, unknown]> = [];
  const scheduler = createScheduler({
    frequent: async () => {
      throw new Error('database asleep');
    },
    hourly: async () => 'ok',
    daily: async () => 'ok',
    claim: claims.claim,
    finish: async (job, summary) => void finished.push([job, summary]),
    now: claims.now,
  });
  const result = await scheduler.tick();
  assert.deepEqual(result.frequent, { error: 'database asleep' });
  assert.equal(result.hourly, 'ok');
  assert.deepEqual(result.daily, { skipped: 'waits until 6:00' });
  assert.deepEqual(finished[0], ['orders_frequent', { error: 'database asleep' }]);
});

// ---------------------------------------------------------------------------------------------
// Anbarr Pay link reminders before February 1

const GRACE = Date.parse('2027-02-01T00:00:00Z');
const at6 = (date: string) => Date.parse(`${date}T06:00:00Z`);

test('the link reminders fall on January 15, 25 and 31, and on February 1 when listings hide', () => {
  const days = [17, 7, 1, 0];
  assert.equal(dueStage(GRACE, days, at6('2027-01-14')), null);
  assert.equal(dueStage(GRACE, days, at6('2027-01-15')), 17);
  assert.equal(dueStage(GRACE, days, at6('2027-01-20')), 17);
  assert.equal(dueStage(GRACE, days, at6('2027-01-25')), 7);
  assert.equal(dueStage(GRACE, days, at6('2027-01-31')), 1);
  assert.equal(dueStage(GRACE, days, at6('2027-02-01')), 0);
  assert.equal(dueStage(GRACE, days, at6('2027-02-02')), null, 'nothing after the day listings hide');
});

test('the notice says how long is left and what to do', () => {
  const hideFrom = new Date(GRACE).toISOString();
  assert.match(anbarrLinkNotice(17, hideFrom).title, /before 1 February/);
  assert.match(anbarrLinkNotice(1, hideFrom).body, /hidden tomorrow/);
  assert.match(anbarrLinkNotice(0, hideFrom).title, /hidden until you link/);
});

function anbarrDeps(overrides: Partial<AnbarrLinkReminderDeps> = {}) {
  const ledger = memoryLedger();
  const notices: Array<{ ownerId: string; title: string }> = [];
  const emails: AnbarrLinkReminderInput[] = [];
  const nudges: SellerNudge[] = [];
  const sellers: UnlinkedSeller[] = [
    { ownerId: 'user-a', email: 'a@example.com', ownerName: 'Aminata', sellerNames: ['Aminata Fabrics'] },
    { ownerId: 'user-b', email: '', ownerName: 'Bockarie', sellerNames: ['Bockarie Phones'] },
  ];
  let clock = at6('2027-01-15');
  const deps: AnbarrLinkReminderDeps = {
    enabled: true,
    graceUntil: GRACE,
    days: [17, 7, 1, 0],
    unlinkedSellers: async () => sellers,
    ledger,
    notify: async (ownerId, title) => (notices.push({ ownerId, title }), true),
    sendEmail: async (input) => (emails.push(input), sent),
    nudge: async (nudge) => void nudges.push(nudge),
    now: () => clock,
    ...overrides,
  };
  return { deps, ledger, notices, emails, nudges, sellers, setNow: (date: string) => (clock = at6(date)) };
}

test('each seller without a link gets each reminder once, by inbox and email', async () => {
  const run = anbarrDeps();
  const first = await remindUnlinkedSellers(run.deps);
  assert.equal(first.stage, 17);
  assert.equal(first.reminded, 2);
  assert.equal(first.emailed, 1, 'the seller with no email address still gets the inbox message');
  assert.equal(run.emails[0].to, 'a@example.com');
  assert.equal(run.emails[0].daysLeft, 17);

  // Later the same day, and the next day: nothing new.
  assert.equal((await remindUnlinkedSellers(run.deps)).reminded, 0);
  run.setNow('2027-01-16');
  assert.equal((await remindUnlinkedSellers(run.deps)).reminded, 0);

  for (const day of ['2027-01-25', '2027-01-31', '2027-02-01']) {
    run.setNow(day);
    assert.equal((await remindUnlinkedSellers(run.deps)).reminded, 2, day);
  }
  run.setNow('2027-02-02');
  assert.equal((await remindUnlinkedSellers(run.deps)).reminded, 0);
  assert.equal(run.notices.length, 8, 'four reminders for each of the two sellers');
  assert.deepEqual(run.emails.map((email) => email.daysLeft), [17, 7, 1, 0]);
  assert.equal(run.nudges.length, 8);
});

test('a seller who joins between reminders is told the real number of days left', async () => {
  const run = anbarrDeps();
  run.setNow('2027-01-20');
  await remindUnlinkedSellers(run.deps);
  assert.equal(run.emails[0].daysLeft, 12);
});

test('a reminder that reached nobody is tried again on the next run', async () => {
  let failing = true;
  const run = anbarrDeps({
    notify: async () => !failing,
    sendEmail: async () => (failing ? ({ status: 'failed', error: 'down' } as MailResult) : sent),
  });
  const first = await remindUnlinkedSellers(run.deps);
  assert.equal(first.reminded, 0);
  assert.equal(first.failed, 2);
  failing = false;
  assert.equal((await remindUnlinkedSellers(run.deps)).reminded, 2);
});

test('with the rule off, or no date to hide listings, nobody is reminded', async () => {
  assert.equal((await remindUnlinkedSellers(anbarrDeps({ enabled: false }).deps)).reminded, 0);
  assert.equal((await remindUnlinkedSellers(anbarrDeps({ graceUntil: null }).deps)).reminded, 0);
});

// ---------------------------------------------------------------------------------------------
// Stuck deliveries

const parcel = (orderId: string, hoursAgo: number, now: number): StuckParcel => ({
  orderId,
  trackingNumber: `ABU-${orderId}`,
  dispatchedAt: new Date(now - hoursAgo * HOUR).toISOString(),
  riderName: 'Mohamed',
  riderPhone: '+23276000000',
  orderStatus: 'in_transit',
});

test('a parcel with the rider for more than a day is flagged to the admins once', async () => {
  const now = Date.parse('2027-01-10T12:00:00Z');
  const ledger = memoryLedger();
  const raised: Array<{ orderId: string; hours: number }> = [];
  const emails: Array<Array<{ trackingNumber: string; hoursWithRider: number }>> = [];
  let asked = '';
  const deps = {
    hours: 24,
    parcels: async (beforeIso: string) => {
      asked = beforeIso;
      return [parcel('o1', 30, now), parcel('o2', 25, now)];
    },
    ledger,
    raise: async (stuck: StuckParcel, hours: number) => void raised.push({ orderId: stuck.orderId, hours }),
    emailAdmins: async (fresh: Array<StuckParcel & { hoursWithRider: number }>) => void emails.push(fresh),
    now: () => now,
  };
  const first = await checkStuckDeliveries(deps);
  assert.equal(asked, '2027-01-09T12:00:00.000Z', 'asks for parcels handed over before 24 hours ago');
  assert.deepEqual(first, { stuck: 2, flagged: 2, failed: 0 });
  assert.deepEqual(raised, [
    { orderId: 'o1', hours: 30 },
    { orderId: 'o2', hours: 25 },
  ]);
  assert.equal(emails.length, 1, 'one email for the run');
  assert.equal(emails[0].length, 2);

  const again = await checkStuckDeliveries(deps);
  assert.equal(again.flagged, 0);
  assert.equal(emails.length, 1, 'no second email for the same parcels');
});

test('the operations alert names the order and the rider', () => {
  const alert = stuckParcelAlert(parcel('o1', 30, Date.now()), 30);
  assert.equal(alert.unit, 'deliveries');
  assert.equal(alert.subject, 'ABU-o1');
  assert.match(alert.detail, /Mohamed, \+23276000000/);
  assert.match(alert.detail, /30 hours ago/);
});

// ---------------------------------------------------------------------------------------------
// Low stock

const item = (productId: string, stock: number, ownerId = 'user-a'): StockItem => ({
  productId,
  title: `Item ${productId}`,
  stock,
  ownerId,
  ownerEmail: `${ownerId}@example.com`,
  ownerName: ownerId,
});

test('stock is low under the threshold and out at zero', () => {
  assert.equal(stockState(5, 3), null);
  assert.equal(stockState(3, 3), null);
  assert.equal(stockState(2, 3), 'low');
  assert.equal(stockState(0, 3), 'out');
});

function lowStockRun(start: StockItem[]) {
  const ledger = memoryLedger();
  let items = start;
  const notices: Array<{ ownerId: string; body: string }> = [];
  const emails: LowStockMailInput[] = [];
  const deps = {
    below: 3,
    items: async () => items,
    ledger,
    notify: async (ownerId: string, _title: string, body: string) => (notices.push({ ownerId, body }), true),
    sendEmail: async (input: LowStockMailInput) => (emails.push(input), sent),
  };
  return { deps, ledger, notices, emails, setItems: (next: StockItem[]) => (items = next) };
}

test('the first run only notes what was already low, without a message', async () => {
  const run = lowStockRun([item('p1', 1), item('p2', 0), item('p3', 9)]);
  const first = await remindLowStock(run.deps);
  assert.equal(first.noted, 2);
  assert.equal(run.notices.length, 0);
  assert.ok(run.ledger.keys.has(`low_stock|${LOW_STOCK_BASELINE}`));
  // Nothing changed: still nothing to say.
  await remindLowStock(run.deps);
  assert.equal(run.notices.length, 0);
});

test('a seller hears once when an item drops below 3, once more when it sells out, and again after restocking', async () => {
  const run = lowStockRun([item('p1', 9), item('p2', 9)]);
  await remindLowStock(run.deps); // first run: nothing low

  run.setItems([item('p1', 2), item('p2', 1)]);
  const low = await remindLowStock(run.deps);
  assert.equal(low.sellersTold, 1);
  assert.equal(run.emails.length, 1, 'one email lists both items');
  assert.deepEqual(run.emails[0].items.map((line) => line.productId), ['p1', 'p2']);

  assert.equal((await remindLowStock(run.deps)).sellersTold, 0, 'not again while still low');

  run.setItems([item('p1', 0), item('p2', 1)]);
  await remindLowStock(run.deps);
  assert.equal(run.emails.length, 2);
  assert.deepEqual(run.emails[1].items.map((line) => line.productId), ['p1'], 'only the item that sold out');
  assert.match(run.notices[1].body, /Sold out: Item p1/);

  // Restocked, then low again: told again.
  run.setItems([item('p1', 10), item('p2', 1)]);
  await remindLowStock(run.deps);
  assert.equal(run.emails.length, 2);
  run.setItems([item('p1', 2), item('p2', 1)]);
  await remindLowStock(run.deps);
  assert.equal(run.emails.length, 3);
  assert.deepEqual(run.emails[2].items.map((line) => line.productId), ['p1']);
});

test('an item restocked after selling out, but still low, is news when it sells out again', async () => {
  const run = lowStockRun([item('p1', 9)]);
  await remindLowStock(run.deps);
  run.setItems([item('p1', 0)]);
  await remindLowStock(run.deps);
  run.setItems([item('p1', 2)]);
  await remindLowStock(run.deps);
  run.setItems([item('p1', 0)]);
  await remindLowStock(run.deps);
  assert.equal(run.emails.length, 3);
  assert.match(run.notices[2].body, /Sold out/);
});

test('each seller gets their own message', async () => {
  const run = lowStockRun([item('p1', 9, 'user-a'), item('p2', 9, 'user-b')]);
  await remindLowStock(run.deps);
  run.setItems([item('p1', 1, 'user-a'), item('p2', 0, 'user-b')]);
  const summary = await remindLowStock(run.deps);
  assert.equal(summary.sellersTold, 2);
  assert.deepEqual(run.emails.map((email) => email.to).sort(), ['user-a@example.com', 'user-b@example.com']);
});
