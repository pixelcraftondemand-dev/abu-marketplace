import assert from 'node:assert/strict';
import test from 'node:test';
import {
  appliesToKind,
  createAnbarrRequirement,
  hidingStarted,
  readRequirement,
  withoutHidden,
  type AnbarrRequirementSettings,
} from '../server/anbarrRequirement.ts';

const DAY = 24 * 60 * 60 * 1000;
const GRACE = Date.parse('2027-02-01T00:00:00Z');

function setup(settings: AnbarrRequirementSettings, options: { now?: number; links?: Record<string, string> } = {}) {
  const links = options.links ?? {};
  let clock = options.now ?? GRACE - DAY;
  let reads = 0;
  const requirement = createAnbarrRequirement({
    settings,
    linkStatus: async (ownerId) => links[ownerId] ?? null,
    approvedOwnerIds: async () => {
      reads += 1;
      return Object.keys(links).filter((owner) => links[owner] === 'approved');
    },
    goodsSellers: async () => [
      { sellerId: 'store-aaaa1111', ownerId: 'linked-owner' },
      { sellerId: 'store-bbbb2222', ownerId: 'unlinked-owner' },
      { sellerId: 'listing-1', ownerId: 'unlinked-owner' },
    ],
    now: () => clock,
  });
  return { requirement, setClock: (at: number) => (clock = at), reads: () => reads };
}

test('the rule is on unless switched off, and a bare date starts at midnight UTC', () => {
  assert.deepEqual(readRequirement({}), { enabled: true, graceUntil: GRACE, invalidGrace: false });
  assert.deepEqual(readRequirement({ graceUntil: 'none' }), { enabled: true, graceUntil: null, invalidGrace: false });
  assert.equal(readRequirement({ required: 'OFF' }).enabled, false);
  assert.equal(readRequirement({ graceUntil: '2027-02-01' }).graceUntil, GRACE);
  assert.deepEqual(readRequirement({ graceUntil: 'next month' }), { enabled: true, graceUntil: null, invalidGrace: true });
});

test('only stores and single products need an account, not artisans', () => {
  assert.equal(appliesToKind('store'), true);
  assert.equal(appliesToKind('product'), true);
  assert.equal(appliesToKind('service'), false);
});

test('nothing hides without a grace date, before it, or with the rule off', () => {
  assert.equal(hidingStarted({ enabled: true, graceUntil: null, invalidGrace: false }, GRACE + DAY), false);
  assert.equal(hidingStarted({ enabled: true, graceUntil: GRACE, invalidGrace: false }, GRACE - 1), false);
  assert.equal(hidingStarted({ enabled: false, graceUntil: GRACE, invalidGrace: false }, GRACE + DAY), false);
  assert.equal(hidingStarted({ enabled: true, graceUntil: GRACE, invalidGrace: false }, GRACE), true);
});

test('a store or product is not approved until its owner has an approved link', async () => {
  const { requirement } = setup(readRequirement({}), { links: { 'linked-owner': 'approved', 'waiting-owner': 'pending' } });
  assert.equal(await requirement.approvalBlocker({ kind: 'store', owner_id: 'linked-owner' }), null);
  assert.match(String(await requirement.approvalBlocker({ kind: 'store', owner_id: 'waiting-owner' })), /Anbarr Pay/);
  assert.match(String(await requirement.approvalBlocker({ kind: 'product', owner_id: 'new-owner' })), /Anbarr Pay/);
  assert.match(String(await requirement.approvalBlocker({ kind: 'product', owner_id: null })), /no owner/);
  assert.equal(await requirement.approvalBlocker({ kind: 'service', owner_id: 'new-owner' }), null);
});

test('with the rule off, every application can be approved', async () => {
  const { requirement } = setup(readRequirement({ required: 'off' }));
  assert.equal(await requirement.approvalBlocker({ kind: 'store', owner_id: 'new-owner' }), null);
});

test('after the grace date, sellers without a link are hidden; before it, nobody is', async () => {
  const { requirement, setClock } = setup(readRequirement({ graceUntil: '2027-02-01' }), {
    links: { 'linked-owner': 'approved' },
  });
  assert.equal((await requirement.hiddenSellerIds()).size, 0);
  setClock(GRACE + 1);
  assert.deepEqual([...(await requirement.hiddenSellerIds())].sort(), ['listing-1', 'store-bbbb2222']);
});

test('the hidden list is reused for a minute, and read again after invalidate', async () => {
  const { requirement, reads, setClock } = setup(readRequirement({ graceUntil: '2027-02-01' }), { now: GRACE + 1 });
  await requirement.hiddenSellerIds();
  await requirement.hiddenSellerIds();
  assert.equal(reads(), 1);
  requirement.invalidate();
  await requirement.hiddenSellerIds();
  assert.equal(reads(), 2);
  setClock(GRACE + 1 + 61_000);
  await requirement.hiddenSellerIds();
  assert.equal(reads(), 3);
});

test('a failed read shows every listing instead of hiding the shop', async () => {
  const requirement = createAnbarrRequirement({
    settings: readRequirement({ graceUntil: '2027-02-01' }),
    linkStatus: async () => null,
    approvedOwnerIds: async () => {
      throw new Error('database down');
    },
    goodsSellers: async () => [{ sellerId: 'store-x', ownerId: 'someone' }],
    now: () => GRACE + 1,
    log: () => {},
  });
  assert.equal((await requirement.hiddenSellerIds()).size, 0);
});

test('withoutHidden drops what hidden sellers sell, by store id or listing id', () => {
  const items = [
    { id: 'p1', storeId: 'store-bbbb2222' },
    { id: 'p2', storeId: 'store-aaaa1111' },
    { id: 'listing-1' },
    { id: 'seeded-product' },
  ];
  const kept = withoutHidden(items, new Set(['store-bbbb2222', 'listing-1'])).map((item) => item.id);
  assert.deepEqual(kept, ['p2', 'seeded-product']);
});

test('what the seller sees: the date, and whether they are hidden now', () => {
  const before = setup(readRequirement({ graceUntil: '2027-02-01' })).requirement;
  assert.deepEqual(before.forOwner(false), {
    required: true,
    linked: false,
    hideFrom: '2027-02-01T00:00:00.000Z',
    hidden: false,
  });
  const after = setup(readRequirement({ graceUntil: '2027-02-01' }), { now: GRACE + 1 }).requirement;
  assert.equal(after.forOwner(false).hidden, true);
  assert.equal(after.forOwner(true).hidden, false);
  assert.equal(setup(readRequirement({ required: 'off' })).requirement.forOwner(false).required, false);
});
