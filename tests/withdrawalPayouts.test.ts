import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AnbarrPayError,
  createAnbarrClient,
  payoutFromEvent,
  type AnbarrPayout,
  type AnbarrWalletLink,
  type PayoutInput,
} from '../server/anbarrPay.ts';
import { createSellerAnbarrLinks, publicAnbarrLink } from '../server/sellerAnbarrLink.ts';
import {
  CONNECT_ANBARR_FIRST,
  WalletError,
  decisionMessage,
  memoryWalletStore,
  requestWithdrawal,
  walletSummary,
  type WalletStore,
  type Withdrawal,
} from '../server/sellerWallet.ts';
import { NO_LINK_REASON, autoPayoutConfig, createWithdrawalPayouts, type PayoutClient } from '../server/withdrawalPayouts.ts';

/**
 * Seller withdrawals paid through Anbarr Pay's payout API: once per withdrawal, the money back
 * in the wallet when Anbarr Pay cannot send it, and staff kept from paying by hand what Anbarr
 * Pay already has.
 */

const IDS = ['store-a'];

class FakeAnbarr implements PayoutClient {
  calls: PayoutInput[] = [];
  payouts = new Map<string, AnbarrPayout>();
  /** What the next mobile money createPayout does. A wallet payout completes at once, as in Anbarr Pay. */
  next: 'processing' | 'completed' | AnbarrPayError = 'processing';
  links = new Map<string, AnbarrWalletLink>();
  async createPayout(input: PayoutInput): Promise<AnbarrPayout> {
    this.calls.push(input);
    if (input.destination === 'anbarr') {
      const link = input.walletLinkId ? this.links.get(input.walletLinkId) : undefined;
      if (!link) throw new AnbarrPayError('answered 404', 404, '', { error: 'Wallet link not found.' });
      if (link.status !== 'approved') throw new AnbarrPayError('answered 409', 409, '', { error: 'That wallet link is not approved.' });
    }
    const existing = [...this.payouts.values()].find((p) => p.reference === input.withdrawalId);
    if (existing) return existing; // the same Idempotency-Key replays
    if (this.next instanceof AnbarrPayError) throw this.next;
    const mobile = input.destination !== 'anbarr';
    const fee = mobile ? Math.round(input.amountSLE) / 100 : 0;
    const payout: AnbarrPayout = {
      id: `PAYOUT-${this.payouts.size + 1}`,
      status: mobile ? this.next : 'completed',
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
  async createWalletLink(_account: string, reference: string): Promise<AnbarrWalletLink> {
    const link: AnbarrWalletLink = {
      id: `WLINK-${this.links.size + 1}`, status: 'pending', reference, handle: null, name: null, expiresAt: null,
    };
    this.links.set(link.id, link);
    return { ...link };
  }
  async getWalletLink(id: string): Promise<AnbarrWalletLink> {
    const link = this.links.get(id);
    if (!link) throw new AnbarrPayError('not found', 404, '');
    return { ...link };
  }
  async revokeWalletLink(id: string): Promise<AnbarrWalletLink> {
    const link = this.links.get(id);
    if (!link) throw new AnbarrPayError('not found', 404, '');
    link.status = 'revoked';
    return { ...link };
  }
  /** The seller answers the request in their Anbarr Pay app. */
  answer(id: string, approve: boolean, handle = '@aminata') {
    const link = this.links.get(id)!;
    link.status = approve ? 'approved' : 'declined';
    if (approve) Object.assign(link, { handle, name: 'Aminata Kamara' });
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
  const links = createSellerAnbarrLinks({ store, client: anbarr, log: () => undefined });
  const ask = (body: Record<string, unknown>) => requestWithdrawal(store, 'owner-1', IDS, body);
  const balance = async () => (await walletSummary(store, 'owner-1', IDS)).availableSLE;
  /** The seller connects their wallet and approves it in the Anbarr Pay app. */
  const connect = async (approve = true) => {
    const link = await links.connect('owner-1', { account: '+232 77 123 456' });
    anbarr.answer(link.linkId, approve);
    return links.current('owner-1');
  };
  return { store, anbarr, told, payouts, links, ask, balance, connect };
}

async function linked(store: WalletStore, anbarr: FakeAnbarr) {
  const remote = await anbarr.createWalletLink('+23277123456', 'abu-seller-owner-1');
  anbarr.answer(remote.id, true);
  const now = new Date().toISOString();
  await store.saveAnbarrLink({
    ownerId: 'owner-1', linkId: remote.id, status: 'approved', account: '+23277123456',
    handle: '@aminata', name: 'Aminata Kamara', requestedAt: now, updatedAt: now,
  });
}

test('configuration: off unless turned on, ABU pays the fee unless told the seller does', () => {
  assert.deepEqual(autoPayoutConfig({}), { enabled: false, feeBearer: 'merchant' });
  assert.deepEqual(autoPayoutConfig({ ABU_AUTO_PAYOUTS: 'on', ABU_PAYOUT_FEE_BEARER: 'seller' }), { enabled: true, feeBearer: 'recipient' });
  assert.equal(autoPayoutConfig({ ABU_AUTO_PAYOUTS: 'maybe' }).enabled, false);
  assert.equal(createWithdrawalPayouts({ store: memoryWalletStore(), client: null, notify: async () => undefined }).enabled(), false);
});

test('to an Anbarr Pay wallet: paid at once, through the approved link, and the seller is told', async () => {
  const app = setup();
  await linked(app.store, app.anbarr);
  const w = await app.ask({ amountSLE: 200, destination: 'anbarr', account: 'typed-but-ignored@example.com' });
  assert.equal(w.account, '@aminata', 'the account comes from the link, not from what was typed');
  assert.equal(w.walletLinkId, 'WLINK-1');
  const after = await app.payouts.send(w);
  assert.equal(after.status, 'paid');
  assert.equal(after.payoutId, 'PAYOUT-1');
  assert.equal(after.reference, 'PAYOUT-1');
  assert.equal(await app.balance(), 800);
  assert.equal(app.anbarr.calls[0].withdrawalId, w.id);
  assert.equal(app.anbarr.calls[0].feeBearer, 'merchant');
  assert.equal(app.anbarr.calls[0].walletLinkId, 'WLINK-1');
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

test('a number Anbarr Pay cannot pay fails at once; ABU\'s own problems wait for staff', async () => {
  const app = setup();
  await linked(app.store, app.anbarr);
  app.anbarr.next = new AnbarrPayError('Anbarr Pay POST answered 400', 400, '', { error: 'That Orange Money number cannot receive money.' });
  const missing = await app.payouts.send(await app.ask({ amountSLE: 50, destination: 'orange', account: '076000000' }));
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
  await linked(blind.store, blind.anbarr);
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

test('connecting a wallet: pending until the seller approves in the app, and nothing is sent before', async () => {
  const app = setup();
  await assert.rejects(app.ask({ amountSLE: 100, destination: 'anbarr', account: '+23277123456' }), (err: unknown) =>
    err instanceof WalletError && err.status === 409 && err.message === CONNECT_ANBARR_FIRST);
  assert.equal(app.anbarr.calls.length, 0);
  await assert.rejects(app.links.connect('owner-1', { account: 'not a number' }), /phone number or email/);

  const pending = await app.links.connect('owner-1', { account: '+232 77 123 456' });
  assert.equal(pending.status, 'pending');
  assert.equal(pending.account, '+23277123456');
  assert.equal(app.anbarr.links.get(pending.linkId)!.reference, 'abu-seller-owner-1');
  await assert.rejects(app.ask({ amountSLE: 100, destination: 'anbarr' }), /Connect your Anbarr Pay wallet first/);

  app.anbarr.answer(pending.linkId, false);
  assert.equal((await app.links.current('owner-1'))!.status, 'declined');

  const approved = await app.connect();
  assert.equal(approved!.status, 'approved');
  assert.deepEqual(publicAnbarrLink(approved), {
    status: 'approved', account: '+23277123456', handle: '@aminata', name: 'Aminata Kamara', requestedAt: approved!.requestedAt,
  });
  assert.equal(app.anbarr.links.get(pending.linkId)!.status, 'declined');
  const w = await app.ask({ amountSLE: 100, destination: 'anbarr' });
  assert.equal((await app.payouts.send(w)).status, 'paid');
  assert.equal(app.anbarr.calls[0].walletLinkId, approved!.linkId);

  // A new connection replaces the old one, which stops paying anyone.
  const next = await app.links.connect('owner-1', { account: 'aminata@example.com' });
  assert.equal(app.anbarr.links.get(approved!.linkId)!.status, 'revoked');
  assert.equal(next.status, 'pending');
});

test('without an approved link an Anbarr Pay withdrawal waits, and goes once the seller connects again', async () => {
  const app = setup();
  const first = await app.connect();
  const w = await app.ask({ amountSLE: 150, destination: 'anbarr' });
  // The seller removes the wallet before ABU sends anything.
  assert.equal((await app.links.disconnect('owner-1'))!.status, 'revoked');
  assert.equal(app.anbarr.links.get(first!.linkId)!.status, 'revoked');

  const held = await app.payouts.send(w);
  assert.equal(held.status, 'pending');
  assert.equal(held.failureReason, NO_LINK_REASON);
  assert.equal(app.anbarr.calls.length, 0, 'nothing is asked of Anbarr Pay without a link');
  assert.equal(await app.balance(), 850, 'the money stays set aside for the seller');
  assert.equal(app.told.length, 0);

  const again = await app.connect();
  const paid = await app.payouts.send((await app.store.getWithdrawal(w.id))!);
  assert.equal(paid.status, 'paid');
  assert.equal(app.anbarr.calls[0].walletLinkId, again!.linkId);
});

test('a link Anbarr Pay stopped honouring holds the withdrawal and asks the seller to connect again', async () => {
  const app = setup();
  const link = await app.connect();
  const w = await app.ask({ amountSLE: 80, destination: 'anbarr' });
  // Revoked on Anbarr Pay's side (for example from the seller's app) without ABU knowing.
  app.anbarr.links.get(link!.linkId)!.status = 'revoked';
  const held = await app.payouts.send(w);
  assert.equal(held.status, 'pending');
  assert.equal(held.failureReason, NO_LINK_REASON);
  assert.equal((await app.store.getAnbarrLink('owner-1'))!.status, 'revoked');
  assert.equal(await app.balance(), 920);
});

test('the client pays a wallet only through a link and asks Anbarr Pay for links', async () => {
  const seen: Array<{ url: string; init: RequestInit }> = [];
  const fakeFetch = async (url: string, init: RequestInit) => {
    seen.push({ url, init });
    if (url.includes('/wallet-links')) {
      const walletLink = { id: 'WLINK-1', status: init.method === 'DELETE' ? 'revoked' : 'pending', reference: 'abu-seller-o1', account: null, expiresAt: null };
      return new Response(JSON.stringify({ walletLink }), { status: init.method === 'POST' ? 201 : 200 });
    }
    const payout = { id: 'PAYOUT-1', status: 'completed', amount: 50, fee: 0, debit: 50, reference: 'wd-2', metadata: null };
    return new Response(JSON.stringify({ payout }), { status: 201 });
  };
  const client = createAnbarrClient(
    { baseUrl: 'https://pay.example', apiKey: 'sk_anbarr_' + 'x'.repeat(40), webhookSecret: 'w'.repeat(40), returnUrl: 'https://abu.example/order', methods: ['anbarr'] },
    fakeFetch,
  );
  await assert.rejects(
    client.createPayout({ withdrawalId: 'wd-2', amountSLE: 50, destination: 'anbarr', account: '+23277123456', feeBearer: 'merchant' }),
    /approved wallet link/,
  );
  assert.equal(seen.length, 0, 'nothing goes out without a link');
  await client.createPayout({ withdrawalId: 'wd-2', amountSLE: 50, destination: 'anbarr', account: '@aminata', walletLinkId: 'WLINK-1', feeBearer: 'merchant' });
  assert.deepEqual(JSON.parse(String(seen[0].init.body)).destination, { type: 'anbarr_wallet', linkId: 'WLINK-1' });

  const link = await client.createWalletLink('+23277123456', 'abu-seller-o1');
  assert.equal(link.status, 'pending');
  assert.equal(seen[1].url, 'https://pay.example/api/v1/wallet-links');
  assert.deepEqual(JSON.parse(String(seen[1].init.body)), { account: '+23277123456', reference: 'abu-seller-o1' });
  assert.equal((await client.revokeWalletLink('WLINK-1')).status, 'revoked');
  assert.equal(seen[2].init.method, 'DELETE');
});
