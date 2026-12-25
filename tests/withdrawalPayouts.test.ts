import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AnbarrPayError,
  createAnbarrClient,
  payoutFromEvent,
  type AnbarrPayout,
  type PayoutInput,
} from '../server/anbarrPay.ts';
import { decisionMessage, memoryWalletStore, requestWithdrawal, walletSummary, type Withdrawal } from '../server/sellerWallet.ts';
import { autoPayoutConfig, createWithdrawalPayouts, type PayoutClient } from '../server/withdrawalPayouts.ts';

/**
 * Seller withdrawals paid through Anbarr Pay's payout API: once per withdrawal, the money back
 * in the wallet when Anbarr Pay cannot send it, and staff kept from paying by hand what Anbarr
 * Pay already has.
 */

const IDS = ['store-a'];

class FakeAnbarr implements PayoutClient {
  calls: PayoutInput[] = [];
  payouts = new Map<string, AnbarrPayout>();
  /** What the next createPayout does. */
  next: 'processing' | 'completed' | AnbarrPayError = 'processing';
  async createPayout(input: PayoutInput): Promise<AnbarrPayout> {
    this.calls.push(input);
    const existing = [...this.payouts.values()].find((p) => p.reference === input.withdrawalId);
    if (existing) return existing; // the same Idempotency-Key replays
    if (this.next instanceof AnbarrPayError) throw this.next;
    const mobile = input.destination !== 'anbarr';
    const fee = mobile ? Math.round(input.amountSLE) / 100 : 0;
    const payout: AnbarrPayout = {
      id: `PAYOUT-${this.payouts.size + 1}`,
      status: this.next,
      amount: mobile && input.feeBearer === 'recipient' ? input.amountSLE - fee : input.amountSLE,
      fee,
      debit: mobile && input.feeBearer === 'merchant' ? input.amountSLE + fee : input.amountSLE,
      reference: input.withdrawalId,
      failureReason: null,
      metadata: { withdrawal_id: input.withdrawalId },
    };
    this.payouts.set(payout.id, payout);
    return payout;
  }
  async getPayout(id: string) {
    const payout = this.payouts.get(id);
    if (!payout) throw new AnbarrPayError('not found', 404, '');
    return payout;
  }
  async findPayoutByReference(reference: string) {
    return [...this.payouts.values()].find((p) => p.reference === reference) ?? null;
  }
  settle(id: string, status: 'completed' | 'failed', failureReason: string | null = null) {
    const payout = { ...this.payouts.get(id)!, status, failureReason };
    this.payouts.set(id, payout);
    return payout;
  }
}

function setup(opts: { feeBearer?: 'merchant' | 'recipient'; enabled?: boolean; noClient?: boolean } = {}) {
  const store = memoryWalletStore({
    credits: [{ orderId: 'ord-1', trackingNumber: 'ABU-1', sellerId: 'store-a', amountSLE: 1000, createdAt: '2026-12-20T10:00:00.000Z' }],
  });
  const anbarr = new FakeAnbarr();
  const told: Withdrawal[] = [];
  const payouts = createWithdrawalPayouts({
    store,
    client: opts.noClient ? null : anbarr,
    config: () => ({ enabled: opts.enabled ?? true, feeBearer: opts.feeBearer ?? 'merchant' }),
    notify: async (w) => {
      told.push(w);
    },
    log: () => undefined,
  });
  const ask = (body: Record<string, unknown>) => requestWithdrawal(store, 'owner-1', IDS, body);
  const balance = async () => (await walletSummary(store, 'owner-1', IDS)).availableSLE;
  return { store, anbarr, told, payouts, ask, balance };
}

test('configuration: off unless turned on, ABU pays the fee unless told the seller does', () => {
  assert.deepEqual(autoPayoutConfig({}), { enabled: false, feeBearer: 'merchant' });
  assert.deepEqual(autoPayoutConfig({ ABU_AUTO_PAYOUTS: 'on', ABU_PAYOUT_FEE_BEARER: 'seller' }), { enabled: true, feeBearer: 'recipient' });
  assert.equal(autoPayoutConfig({ ABU_AUTO_PAYOUTS: 'maybe' }).enabled, false);
  assert.equal(createWithdrawalPayouts({ store: memoryWalletStore(), client: null, notify: async () => undefined }).enabled(), false);
});

test('to an Anbarr Pay wallet: paid at once and the seller is told', async () => {
  const app = setup();
  const w = await app.ask({ amountSLE: 200, destination: 'anbarr', account: '+23277123456' });
  const after = await app.payouts.send(w);
  assert.equal(after.status, 'paid');
  assert.equal(after.payoutId, 'PAYOUT-1');
  assert.equal(after.reference, 'PAYOUT-1');
  assert.equal(await app.balance(), 800);
  assert.equal(app.anbarr.calls[0].withdrawalId, w.id);
  assert.equal(app.anbarr.calls[0].feeBearer, 'merchant');
  assert.deepEqual(app.told.map((x) => x.status), ['paid']);
  assert.match(decisionMessage(app.told[0]).body, /PAYOUT-1/);

  // Sending again is harmless: nothing new is asked of Anbarr Pay for a finished request.
  await app.payouts.send(after);
  assert.equal(app.anbarr.calls.length, 1);
});

test('to Orange Money: sending until the webhook, then paid; a second webhook changes nothing', async () => {
  const app = setup({ feeBearer: 'recipient' });
  const w = await app.ask({ amountSLE: 100, destination: 'orange', account: '076 123 456' });
  const sending = await app.payouts.send(w);
  assert.equal(sending.status, 'sending');
  assert.equal(sending.payoutFeeSLE, 1);
  assert.equal(app.anbarr.calls[0].feeBearer, 'recipient');
  assert.equal(await app.balance(), 900, 'the money stays out of the wallet while it is on its way');
  assert.equal((await walletSummary(app.store, 'owner-1', IDS)).sendingSLE, 100);

  const done = app.anbarr.settle(sending.payoutId, 'completed');
  assert.equal(await app.payouts.onWebhook(done), 'applied');
  assert.equal((await app.store.getWithdrawal(w.id))!.status, 'paid');
  await app.payouts.onWebhook(done);
  assert.equal(app.told.length, 1);
  assert.equal(await app.payouts.onWebhook({ ...done, reference: 'someone-else' , metadata: null }), 'unknown');
});

test('Anbarr Pay could not send it: failed, the money is back, the seller is told why', async () => {
  const app = setup();
  const w = await app.ask({ amountSLE: 300, destination: 'afrimoney', account: '+23230123456' });
  const sending = await app.payouts.send(w);
  assert.equal(app.anbarr.calls[0].destination, 'afrimoney');
  app.anbarr.settle(sending.payoutId, 'failed', 'provider_account_blocked');
  // No webhook arrived: the daily run finds it.
  const summary = await app.payouts.sweep();
  assert.deepEqual(summary, { checked: 1, paid: 0, failed: 1 });
  const after = (await app.store.getWithdrawal(w.id))!;
  assert.equal(after.status, 'failed');
  assert.equal(await app.balance(), 1000);
  assert.equal(app.told.length, 1);
  assert.match(decisionMessage(app.told[0]).body, /did not accept that number/);
  assert.match(decisionMessage(app.told[0]).body, /back in your wallet/);
  const seen = (await walletSummary(app.store, 'owner-1', IDS)).withdrawals[0];
  assert.doesNotMatch(seen.failureReason, /provider_/, 'the seller reads plain words');
});

test('a wallet or number that does not exist fails at once; ABU\'s own problems wait for staff', async () => {
  const app = setup();
  app.anbarr.next = new AnbarrPayError('Anbarr Pay POST answered 404', 404, '', { error: 'No Anbarr Pay wallet matches that phone, email or handle.' });
  const missing = await app.payouts.send(await app.ask({ amountSLE: 50, destination: 'anbarr', account: 'nobody@example.com' }));
  assert.equal(missing.status, 'failed');
  assert.equal(await app.balance(), 1000);

  app.anbarr.next = new AnbarrPayError('Anbarr Pay POST answered 402', 402, '', { error: 'Insufficient merchant balance. Need SLE 60.00.' });
  const short = await app.payouts.send(await app.ask({ amountSLE: 60, destination: 'anbarr', account: '+23277123456' }));
  assert.equal(short.status, 'pending', 'ABU being short is not the seller\'s fault');
  assert.ok(short.payoutRequestedAt);
  assert.match(short.failureReason, /Insufficient/);
  assert.equal(await app.balance(), 940);

  app.anbarr.next = new AnbarrPayError('Anbarr Pay POST answered 400', 400, '', { error: 'A single payout can be at most SLE 50,000.' });
  const big = await app.payouts.send(await app.ask({ amountSLE: 70, destination: 'anbarr', account: '+23277123456' }));
  assert.equal(big.status, 'pending', 'a limit on ABU\'s account waits for staff');

  app.anbarr.next = new AnbarrPayError('unreachable', 503, '');
  const down = await app.payouts.send(await app.ask({ amountSLE: 20, destination: 'anbarr', account: '+23277123456' }));
  assert.equal(down.status, 'pending');

  // Once Anbarr Pay can take them, the daily run sends them, with the same Idempotency-Key.
  app.anbarr.next = 'completed';
  const summary = await app.payouts.sweep();
  assert.equal(summary.paid, 3);
  assert.equal(app.told.filter((w) => w.status === 'paid').length, 3);
});

test('a lost answer is never paid twice: a 409 finds the payout Anbarr Pay already has', async () => {
  const app = setup();
  const w = await app.ask({ amountSLE: 100, destination: 'orange', account: '076123456' });
  await app.payouts.send(w);
  // ABU did not hear back and thinks it is still pending; Anbarr Pay refuses a second payout.
  const stale = { ...w, payoutRequestedAt: new Date().toISOString() };
  const refusing = new FakeAnbarr();
  refusing.payouts = app.anbarr.payouts;
  refusing.createPayout = async () => {
    throw new AnbarrPayError('answered 409', 409, '', { error: 'A payout with reference already exists.' });
  };
  const other = createWithdrawalPayouts({ store: app.store, client: refusing, notify: async () => undefined, log: () => undefined });
  const after = await other.send(stale);
  assert.equal(after.status, 'sending');
  assert.equal(after.payoutId, 'PAYOUT-1');
});

test('staff cannot pay by hand what Anbarr Pay already has, but can once it failed', async () => {
  const app = setup();
  app.anbarr.next = new AnbarrPayError('unreachable', 503, '');
  const w = await app.payouts.send(await app.ask({ amountSLE: 100, destination: 'orange', account: '076123456' }));
  assert.equal(w.status, 'pending');
  await app.payouts.guardManualDecision(w); // Anbarr Pay has nothing: staff may pay by hand.

  // Anbarr Pay did take it after all (the answer was lost).
  app.anbarr.payouts.set('PAYOUT-9', {
    id: 'PAYOUT-9', status: 'processing', amount: 100, fee: 1, debit: 101, reference: w.id, failureReason: null, metadata: null,
  });
  await assert.rejects(app.payouts.guardManualDecision(w), /already has this payout/);
  assert.equal((await app.store.getWithdrawal(w.id))!.status, 'sending');

  // Without Anbarr Pay set up, a request ABU asked it to pay is not paid by hand blind.
  const blind = setup({ noClient: true });
  const asked = { ...(await blind.ask({ amountSLE: 10, destination: 'anbarr', account: '+23277123456' })), payoutRequestedAt: 'x' };
  await assert.rejects(blind.payouts.guardManualDecision(asked), /not set up/);
  await assert.rejects(blind.payouts.send(asked), /by hand/);
});

test('the client sends the withdrawal as the key and the reference, and reads payout webhooks', async () => {
  const seen: Array<{ url: string; init: RequestInit }> = [];
  const fakeFetch = async (url: string, init: RequestInit) => {
    seen.push({ url, init });
    const payout = { id: 'PAYOUT-1', status: 'processing', amount: 100, fee: 1, debit: 101, reference: 'wd-1', metadata: { withdrawal_id: 'wd-1' } };
    if (init.method === 'POST') return new Response(JSON.stringify({ payout }), { status: 201 });
    return new Response(JSON.stringify({ payouts: [{ ...payout, id: 'PAYOUT-0', status: 'failed' }, payout] }), { status: 200 });
  };
  const client = createAnbarrClient(
    { baseUrl: 'https://pay.example', apiKey: 'sk_anbarr_' + 'x'.repeat(40), webhookSecret: 'w'.repeat(40), returnUrl: 'https://abu.example/order', methods: ['anbarr'] },
    fakeFetch,
  );
  const payout = await client.createPayout({
    withdrawalId: 'wd-1', amountSLE: 100, destination: 'afrimoney', account: '+23230123456', accountName: 'Aminata', feeBearer: 'merchant',
  });
  assert.equal(payout.status, 'processing');
  const headers = seen[0].init.headers as Record<string, string>;
  assert.equal(headers['Idempotency-Key'], 'abu-withdrawal-wd-1');
  const body = JSON.parse(String(seen[0].init.body));
  assert.deepEqual(body.destination, { type: 'mobile_money', phone: '+23230123456', network: 'africell' });
  assert.equal(body.reference, 'wd-1');
  assert.equal(body.feeBearer, 'merchant');
  assert.equal(seen[0].url, 'https://pay.example/api/v1/payouts');

  const found = await client.findPayoutByReference('wd-1');
  assert.equal(found?.id, 'PAYOUT-1', 'a live payout wins over a failed one');
  assert.match(seen[1].url, /\/api\/v1\/payouts\?reference=wd-1/);

  assert.equal(payoutFromEvent({ id: 'evt', type: 'payout.failed', data: { id: 'PAYOUT-1', status: 'failed', reference: 'wd-1', failureReason: 'x' } })?.status, 'failed');
  assert.equal(payoutFromEvent({ id: 'evt', type: 'payment.succeeded', data: { sessionId: 'CHK' } }), null);
});
