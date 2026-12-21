import assert from 'node:assert/strict';
import test from 'node:test';
import {
  WalletError,
  decideWithdrawal,
  decisionMessage,
  memoryWalletStore,
  parseWithdrawalRequest,
  requestWithdrawal,
  walletSummary,
  type WalletCredit,
} from '../server/sellerWallet.ts';

const credit = (sellerId: string, amountSLE: number, orderId = `ord-${sellerId}-${amountSLE}`): WalletCredit => ({
  orderId,
  trackingNumber: `ABU-${orderId}`,
  sellerId,
  amountSLE,
  createdAt: '2026-12-20T10:00:00.000Z',
});

function setup() {
  return memoryWalletStore({
    credits: [credit('store-a', 300), credit('listing-b', 200), credit('someone-else', 999)],
    held: { 'store-a': 150 },
  });
}

test('the balance adds up every seller id the account owns, and nobody else', async () => {
  const summary = await walletSummary(setup(), 'owner-1', ['store-a', 'listing-b']);
  assert.equal(summary.earnedSLE, 500);
  assert.equal(summary.availableSLE, 500);
  assert.equal(summary.onHoldSLE, 150);
  assert.equal(summary.credits.length, 2);
});

test('a request takes money out of the balance at once, and a refusal puts it back', async () => {
  const store = setup();
  const ids = ['store-a', 'listing-b'];
  const withdrawal = await requestWithdrawal(store, 'owner-1', ids, {
    amountSLE: 120,
    destination: 'anbarr',
    account: 'Seller@Example.com ',
  });
  assert.equal(withdrawal.status, 'pending');
  assert.equal(withdrawal.account, 'seller@example.com');
  let summary = await walletSummary(store, 'owner-1', ids);
  assert.equal(summary.availableSLE, 380);
  assert.equal(summary.pendingSLE, 120);

  await decideWithdrawal(store, withdrawal.id, 'admin-1', { status: 'rejected', note: 'Number did not match.' });
  summary = await walletSummary(store, 'owner-1', ids);
  assert.equal(summary.availableSLE, 500);
  assert.equal(summary.pendingSLE, 0);
});

test('a paid request stays out of the balance and needs a reference', async () => {
  const store = setup();
  const ids = ['store-a'];
  const withdrawal = await requestWithdrawal(store, 'owner-1', ids, {
    amountSLE: 300,
    destination: 'orange',
    account: '076 123 456',
  });
  await assert.rejects(decideWithdrawal(store, withdrawal.id, 'admin-1', { status: 'paid' }), WalletError);
  const paid = await decideWithdrawal(store, withdrawal.id, 'admin-1', { status: 'paid', reference: 'TX-991' });
  assert.equal(paid.status, 'paid');
  assert.match(decisionMessage(paid).body, /TX-991/);
  const summary = await walletSummary(store, 'owner-1', ids);
  assert.equal(summary.availableSLE, 0);
  assert.equal(summary.withdrawnSLE, 300);
  // Deciding twice is refused.
  await assert.rejects(
    decideWithdrawal(store, withdrawal.id, 'admin-1', { status: 'rejected', note: 'x' }),
    (err: unknown) => err instanceof WalletError && err.status === 409,
  );
});

test('two quick requests can never take more than the wallet holds', async () => {
  const store = setup();
  const ids = ['store-a'];
  const body = { amountSLE: 200, destination: 'afrimoney', account: '+23277123456' };
  const results = await Promise.allSettled([
    requestWithdrawal(store, 'owner-1', ids, body),
    requestWithdrawal(store, 'owner-1', ids, body),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const refused = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
  assert.ok(refused.reason instanceof WalletError);
  assert.equal(refused.reason.status, 409);
});

test('requests are checked before anything is recorded', () => {
  assert.throws(() => parseWithdrawalRequest({ amountSLE: 50, account: '076123456' }, 100), /Choose where/);
  assert.throws(() => parseWithdrawalRequest({ amountSLE: 5, destination: 'orange', account: '076123456' }, 100), /smallest/);
  assert.throws(() => parseWithdrawalRequest({ amountSLE: 150, destination: 'orange', account: '076123456' }, 100), /more than/);
  assert.throws(() => parseWithdrawalRequest({ amountSLE: 50, destination: 'orange', account: 'me@x.com' }, 100), /Orange Money number/);
  assert.equal(parseWithdrawalRequest({ amountSLE: '50.456', destination: 'anbarr', account: '076123456' }, 100).amountSLE, 50.46);
});

test('an account with nothing on sale has no wallet to send from', async () => {
  await assert.rejects(
    requestWithdrawal(setup(), 'owner-9', [], { amountSLE: 20, destination: 'orange', account: '076123456' }),
    (err: unknown) => err instanceof WalletError && err.status === 403,
  );
});
