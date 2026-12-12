import assert from 'node:assert/strict';
import test from 'node:test';
import {
  emptyStoreReminderDue,
  remindEmptyStores,
  type EmptyStoreCandidate,
  type EmptyStoreDeps,
  type EmptyStoreReminderInput,
} from '../server/emptyStores.ts';
import { buildEmptyStoreReminderEmail } from '../server/mailer.ts';

const DAY = 24 * 60 * 60 * 1000;
const approvedAt = '2026-11-27T13:41:51.000Z';
const at = (days: number) => new Date(Date.parse(approvedAt) + days * DAY);

test('reminders go a day after approval, then 4 and 10 days later, and never more than three', () => {
  assert.equal(emptyStoreReminderDue(approvedAt, { count: 0, lastAt: null }, at(0.5)), false);
  assert.equal(emptyStoreReminderDue(approvedAt, { count: 0, lastAt: null }, at(1)), true);
  const first = at(1).toISOString();
  assert.equal(emptyStoreReminderDue(approvedAt, { count: 1, lastAt: first }, at(4)), false);
  assert.equal(emptyStoreReminderDue(approvedAt, { count: 1, lastAt: first }, at(5)), true);
  const second = at(5).toISOString();
  assert.equal(emptyStoreReminderDue(approvedAt, { count: 2, lastAt: second }, at(14)), false);
  assert.equal(emptyStoreReminderDue(approvedAt, { count: 2, lastAt: second }, at(15)), true);
  assert.equal(emptyStoreReminderDue(approvedAt, { count: 3, lastAt: at(15).toISOString() }, at(400)), false);
  assert.equal(emptyStoreReminderDue(null, { count: 0, lastAt: null }, at(30)), false, 'no date, no reminder');
});

const store = (overrides: Partial<EmptyStoreCandidate> = {}): EmptyStoreCandidate => ({
  storeId: 'store-amans01',
  storeName: 'Amans',
  slug: 'amans',
  ownerId: 'user_amans',
  ownerEmail: 'amans@example.test',
  ownerName: 'Aman',
  approvedAt,
  productCount: 0,
  ...overrides,
});

/** An in-memory notifications table and outbox. */
function fakeDeps(stores: EmptyStoreCandidate[], options: { recordFails?: boolean; mail?: 'sent' | 'logged' | 'failed' } = {}) {
  const saved: Array<{ ownerId: string; storeId: string; title: string; at: string }> = [];
  const mails: EmptyStoreReminderInput[] = [];
  let now = at(1);
  const deps: EmptyStoreDeps = {
    stores: async () => stores,
    remindersSent: async (ownerId, storeId) => {
      const mine = saved.filter((row) => row.ownerId === ownerId && row.storeId === storeId);
      return { count: mine.length, lastAt: mine.at(-1)?.at ?? null };
    },
    record: async (ownerId, storeId, title) => {
      if (options.recordFails) return false;
      saved.push({ ownerId, storeId, title, at: now.toISOString() });
      return true;
    },
    sendEmail: async (input) => {
      mails.push(input);
      return { status: options.mail ?? 'sent' };
    },
    now: () => now,
  };
  return { deps, saved, mails, setNow: (date: Date) => (now = date) };
}

test('an empty store gets exactly three reminders over two weeks, one per due day', async () => {
  const { deps, saved, mails, setNow } = fakeDeps([store()]);
  // The daily job runs every day for a month.
  for (let day = 1; day <= 30; day += 1) {
    setNow(at(day));
    await remindEmptyStores(deps);
  }
  assert.equal(saved.length, 3, 'three in-app reminders');
  assert.deepEqual(mails.map((m) => m.reminderNumber), [1, 2, 3]);
  assert.ok(mails.every((m) => m.totalReminders === 3 && m.to === 'amans@example.test'));
  assert.equal(saved[0].title, 'Your store has nothing for sale yet');
});

test('stores with products, or with no account to count against, are left alone', async () => {
  const { deps, saved, mails } = fakeDeps([
    store({ storeId: 'store-stocked', productCount: 2 }),
    store({ storeId: 'store-noaccount', ownerId: null }),
  ]);
  const summary = await remindEmptyStores(deps);
  assert.deepEqual(summary, { checked: 2, empty: 1, reminded: 0, emailed: 0, noAccount: 1, failed: 0 });
  assert.equal(saved.length + mails.length, 0);
});

test('no email goes when the reminder cannot be saved, so it is never sent twice', async () => {
  const { deps, mails } = fakeDeps([store()], { recordFails: true });
  const summary = await remindEmptyStores(deps);
  assert.equal(mails.length, 0);
  assert.equal(summary.failed, 1);
});

test('without an email service the in-app reminder still counts, and is not reported as emailed', async () => {
  const { deps, saved } = fakeDeps([store()], { mail: 'logged' });
  const summary = await remindEmptyStores(deps);
  assert.equal(saved.length, 1);
  assert.equal(summary.reminded, 1);
  assert.equal(summary.emailed, 0);
});

test('a failed read for one store does not stop the others', async () => {
  const { deps, mails } = fakeDeps([store({ storeId: 'store-broken' }), store({ storeId: 'store-ok', slug: 'ok' })]);
  const read = deps.remindersSent;
  deps.remindersSent = async (ownerId, storeId) => {
    if (storeId === 'store-broken') throw new Error('database timeout');
    return read(ownerId, storeId);
  };
  const summary = await remindEmptyStores(deps);
  assert.equal(summary.failed, 1);
  assert.deepEqual(mails.map((m) => m.storeSlug), ['ok']);
});

test('the reminder email opens a new product form and says how many reminders there are', () => {
  const input: EmptyStoreReminderInput = {
    to: 'amans@example.test',
    ownerName: 'Aman <b>',
    storeName: 'Amans',
    storeSlug: 'amans',
    approvedAt,
    reminderNumber: 1,
    totalReminders: 3,
  };
  const first = buildEmptyStoreReminderEmail(input);
  assert.equal(first.subject, 'Amans is live, but has nothing for sale yet');
  assert.ok(first.html.includes('/?add-product=1'), 'button opens the new product form');
  assert.ok(first.text.includes('/?add-product=1'));
  assert.ok(first.html.includes('https://www.abumarketplace.shop/stores/amans'));
  assert.ok(first.html.includes('since 27 November'));
  assert.ok(first.html.includes('Reminder 1 of 3'));
  assert.ok(first.html.includes('Aman &lt;b&gt;'), 'names are escaped');

  const last = buildEmptyStoreReminderEmail({ ...input, reminderNumber: 3 });
  assert.ok(last.html.includes('This is the last reminder'));
  assert.ok(last.text.includes('This is the last reminder'));
});
