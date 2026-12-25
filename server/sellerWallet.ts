import { isSupabaseConfigured, supabaseAdmin } from './supabase.js';

/**
 * Seller wallet: what a seller has earned on ABU and can move out.
 *
 * When DealGuard releases a paid order, a database trigger credits each seller on it with
 * their own lines (migration 20261221130000_seller_wallet.sql). The seller asks to move
 * money to their Anbarr Pay wallet, Orange Money or Afrimoney.
 *
 * An Anbarr Pay wallet is paid only once the seller has linked it: ABU asks Anbarr Pay to send a
 * request to the seller's Anbarr Pay app, the seller approves it with their PIN, and from then on
 * ABU pays that account and no other (server/sellerAnbarrLink.ts). A phone number alone is never
 * enough, because numbers get passed on and one number can sit on more than one account.
 *
 * With automatic payouts on (server/withdrawalPayouts.ts), ABU asks Anbarr Pay's payout API to
 * send it straight away from ABU's own Anbarr Pay balance: `sending` while Anbarr Pay works on
 * it, then `paid`, or `failed` with the money back in the wallet. Otherwise, or when Anbarr Pay
 * cannot take the request, it stays `pending` and ABU staff send it by hand and mark it paid; a
 * request turned down puts the money back.
 *
 * Available = credits − withdrawals that are pending, sending or paid.
 */

export type WithdrawalDestination = 'anbarr' | 'orange' | 'afrimoney';
export type WithdrawalStatus = 'pending' | 'sending' | 'paid' | 'failed' | 'rejected';
export const WITHDRAWAL_STATUSES: readonly WithdrawalStatus[] = ['pending', 'sending', 'paid', 'failed', 'rejected'];
/** Statuses whose money has left the seller's balance. */
export const MONEY_OUT_STATUSES: readonly WithdrawalStatus[] = ['pending', 'sending', 'paid'];

export const WITHDRAWAL_DESTINATIONS: readonly WithdrawalDestination[] = ['anbarr', 'orange', 'afrimoney'];
export const MIN_WITHDRAWAL_SLE = 10;

export interface WalletCredit {
  orderId: string;
  trackingNumber: string;
  sellerId: string;
  amountSLE: number;
  createdAt: string;
}

export interface Withdrawal {
  id: string;
  ownerId: string;
  amountSLE: number;
  destination: WithdrawalDestination;
  account: string;
  accountName: string;
  status: WithdrawalStatus;
  reference: string;
  note: string;
  createdAt: string;
  decidedAt: string | null;
  /** Anbarr Pay's payout id, once ABU has asked Anbarr Pay to send it. */
  payoutId: string;
  /** The cash-out fee Anbarr Pay charged (0 for a wallet). */
  payoutFeeSLE: number;
  /** Why Anbarr Pay could not send it, or could not take the request. */
  failureReason: string;
  /** When ABU first asked Anbarr Pay to pay this request; null for one paid by hand. */
  payoutRequestedAt: string | null;
  /** For an Anbarr Pay wallet: the approved link the seller had when they asked. */
  walletLinkId: string;
}

export type AnbarrLinkStatus = 'pending' | 'approved' | 'declined' | 'expired' | 'revoked';

/** A seller's link to their own Anbarr Pay account, approved by them in the Anbarr Pay app. */
export interface AnbarrLink {
  ownerId: string;
  /** Anbarr Pay's wallet link id. */
  linkId: string;
  status: AnbarrLinkStatus;
  /** What the seller typed: the phone number or email on their Anbarr Pay account. */
  account: string;
  /** Once approved: the account ABU pays, as Anbarr Pay names it. */
  handle: string;
  name: string;
  requestedAt: string;
  updatedAt: string;
}

/** What ABU records about a payout Anbarr Pay has taken or settled. */
export interface PayoutUpdate {
  status: 'sending' | 'paid' | 'failed';
  payoutId: string;
  feeSLE: number;
  failureReason?: string;
}

export interface WithdrawalRequest {
  amountSLE: number;
  destination: WithdrawalDestination;
  account: string;
  accountName: string;
  walletLinkId?: string;
}

export interface WalletSummary {
  availableSLE: number;
  /** Paid orders DealGuard is still holding until delivery. */
  onHoldSLE: number;
  earnedSLE: number;
  pendingSLE: number;
  /** With Anbarr Pay right now, on its way to the phone. */
  sendingSLE: number;
  withdrawnSLE: number;
  minWithdrawalSLE: number;
  credits: WalletCredit[];
  withdrawals: Withdrawal[];
}

export interface WalletStore {
  listCredits(sellerIds: string[]): Promise<WalletCredit[]>;
  heldAmount(sellerIds: string[]): Promise<number>;
  listWithdrawals(ownerId: string): Promise<Withdrawal[]>;
  /** Must refuse with WALLET_INSUFFICIENT when the balance is short, atomically. */
  requestWithdrawal(ownerId: string, sellerIds: string[], request: WithdrawalRequest): Promise<Withdrawal>;
  listAllWithdrawals(status?: WithdrawalStatus): Promise<Withdrawal[]>;
  /** Decides a pending request; null when it was already decided or does not exist. */
  decideWithdrawal(
    id: string,
    decision: { status: 'paid' | 'rejected'; actorId: string; reference: string; note: string },
  ): Promise<Withdrawal | null>;
  getWithdrawal(id: string): Promise<Withdrawal | null>;
  /** Notes that ABU is asking Anbarr Pay to pay a pending request (and why it could not, if so). */
  markPayoutRequested(id: string, failureReason: string): Promise<Withdrawal | null>;
  /**
   * Records what Anbarr Pay says about the payout. Only moves forward: pending → sending →
   * paid | failed. Null when the request is already final (or does not exist).
   */
  applyPayout(id: string, update: PayoutUpdate): Promise<Withdrawal | null>;
  /** The seller's latest Anbarr Pay wallet link, if they ever asked for one. */
  getAnbarrLink(ownerId: string): Promise<AnbarrLink | null>;
  saveAnbarrLink(link: AnbarrLink): Promise<void>;
  /** Every owner whose Anbarr Pay link is approved (the account rule for sellers reads this). */
  listApprovedAnbarrOwnerIds(): Promise<string[]>;
}

export class WalletError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const round2 = (value: number) => Math.round(value * 100) / 100;

export function destinationName(destination: WithdrawalDestination): string {
  return destination === 'anbarr' ? 'Anbarr Pay' : destination === 'orange' ? 'Orange Money' : 'Afrimoney';
}

function cleanPhone(value: string): string {
  const compact = value.replace(/[\s().-]/g, '');
  return /^\+?\d{8,15}$/.test(compact) ? compact : '';
}

function cleanEmail(value: string): string {
  const email = value.trim().toLowerCase();
  return /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/.test(email) ? email : '';
}

export const CONNECT_ANBARR_FIRST =
  'Connect your Anbarr Pay wallet first. We send a request to your Anbarr Pay app, and you approve it with your PIN.';

/**
 * Checks what the seller typed. Throws a WalletError with words they can act on. For an Anbarr
 * Pay wallet the account comes from the seller's approved link, never from what they type.
 */
export function parseWithdrawalRequest(body: unknown, availableSLE: number, link: AnbarrLink | null = null): WithdrawalRequest {
  const input = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const destination = String(input.destination || '') as WithdrawalDestination;
  if (!WITHDRAWAL_DESTINATIONS.includes(destination)) {
    throw new WalletError(400, 'Choose where to send the money.');
  }
  const amount = round2(Number(input.amountSLE));
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new WalletError(400, 'Enter how much to send.');
  }
  if (amount < MIN_WITHDRAWAL_SLE) {
    throw new WalletError(400, `The smallest amount you can send is SLE ${MIN_WITHDRAWAL_SLE}.`);
  }
  if (amount > round2(availableSLE)) {
    throw new WalletError(409, 'That is more than your wallet holds.');
  }
  if (destination === 'anbarr') {
    if (!link || link.status !== 'approved' || !link.linkId) throw new WalletError(409, CONNECT_ANBARR_FIRST);
    return {
      amountSLE: amount,
      destination,
      account: link.handle || link.account,
      accountName: link.name,
      walletLinkId: link.linkId,
    };
  }
  const account = cleanPhone(String(input.account || '').trim().slice(0, 120));
  if (!account) throw new WalletError(400, `Enter the ${destinationName(destination)} number to send to.`);
  const accountName = String(input.accountName || '').trim().replace(/\s+/g, ' ').slice(0, 120);
  return { amountSLE: amount, destination, account, accountName };
}

/** A withdrawal as the seller sees it: Anbarr Pay's failure reason in words they can act on. */
export function forSeller(withdrawal: Withdrawal): Withdrawal {
  return withdrawal.status === 'failed' && withdrawal.failureReason
    ? { ...withdrawal, failureReason: sellerReason(withdrawal.failureReason) }
    : withdrawal;
}

export async function walletSummary(store: WalletStore, ownerId: string, sellerIds: string[]): Promise<WalletSummary> {
  const [credits, withdrawals, onHold] = await Promise.all([
    sellerIds.length ? store.listCredits(sellerIds) : Promise.resolve([]),
    store.listWithdrawals(ownerId),
    sellerIds.length ? store.heldAmount(sellerIds) : Promise.resolve(0),
  ]);
  const earned = round2(credits.reduce((sum, credit) => sum + credit.amountSLE, 0));
  const sumOf = (status: WithdrawalStatus) =>
    round2(withdrawals.filter((w) => w.status === status).reduce((sum, w) => sum + w.amountSLE, 0));
  const pending = sumOf('pending');
  const sending = sumOf('sending');
  const withdrawn = sumOf('paid');
  return {
    availableSLE: Math.max(0, round2(earned - pending - sending - withdrawn)),
    onHoldSLE: round2(onHold),
    earnedSLE: earned,
    pendingSLE: pending,
    sendingSLE: sending,
    withdrawnSLE: withdrawn,
    minWithdrawalSLE: MIN_WITHDRAWAL_SLE,
    credits: credits.slice(0, 50),
    withdrawals: withdrawals.slice(0, 50).map(forSeller),
  };
}

/** Money that would be lost sight of if the account or store went away now. */
export async function moneyStillInWallet(store: WalletStore, ownerId: string, sellerIds: string[]): Promise<number> {
  const summary = await walletSummary(store, ownerId, sellerIds);
  return round2(summary.availableSLE + summary.onHoldSLE + summary.pendingSLE + summary.sendingSLE);
}

export async function requestWithdrawal(
  store: WalletStore,
  ownerId: string,
  sellerIds: string[],
  body: unknown,
): Promise<Withdrawal> {
  if (!sellerIds.length) throw new WalletError(403, 'You have nothing on sale yet, so there is no wallet to send from.');
  const [summary, link] = await Promise.all([walletSummary(store, ownerId, sellerIds), store.getAnbarrLink(ownerId)]);
  const request = parseWithdrawalRequest(body, summary.availableSLE, link);
  try {
    return await store.requestWithdrawal(ownerId, sellerIds, request);
  } catch (err) {
    if (err instanceof Error && err.message.includes('WALLET_INSUFFICIENT')) {
      throw new WalletError(409, 'That is more than your wallet holds.');
    }
    throw err;
  }
}

/** Staff: mark a request sent (with the transfer's reference) or turn it down (with a reason). */
export async function decideWithdrawal(
  store: WalletStore,
  id: string,
  actorId: string,
  body: unknown,
): Promise<Withdrawal> {
  const input = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const status = input.status === 'paid' || input.status === 'rejected' ? input.status : null;
  if (!status) throw new WalletError(400, 'Say whether the money was sent or the request is turned down.');
  const reference = String(input.reference || '').trim().slice(0, 120);
  const note = String(input.note || '').trim().slice(0, 500);
  if (status === 'paid' && !reference) throw new WalletError(400, 'Enter the transfer reference.');
  if (status === 'rejected' && !note) throw new WalletError(400, 'Give the seller a reason.');
  const decided = await store.decideWithdrawal(id, { status, actorId, reference, note });
  if (!decided) throw new WalletError(409, 'This request was already handled.');
  return decided;
}

/** What the seller reads when their request is paid, fails or is turned down. */
export function decisionMessage(withdrawal: Withdrawal): { title: string; body: string } {
  const amount = `SLE ${new Intl.NumberFormat('en-US').format(withdrawal.amountSLE)}`;
  const where = destinationName(withdrawal.destination);
  if (withdrawal.status === 'paid') {
    return {
      title: 'Money sent from your wallet',
      body: `We sent ${amount} to your ${where} (${withdrawal.account}). Reference: ${withdrawal.reference}.`,
    };
  }
  if (withdrawal.status === 'failed') {
    const why = withdrawal.failureReason ? ` ${sellerReason(withdrawal.failureReason)}` : '';
    return {
      title: 'Withdrawal not sent',
      body: `Anbarr Pay could not send ${amount} to your ${where} (${withdrawal.account}).${why} The money is back in your wallet, so you can try again.`,
    };
  }
  return {
    title: 'Withdrawal not sent',
    body: `We could not send ${amount} to ${where}. ${withdrawal.note} The money is back in your wallet.`,
  };
}

/** Anbarr Pay's failure reasons, in words a seller can act on. */
export function sellerReason(reason: string): string {
  if (/wallet link|not been approved|linked .*account|connect your anbarr/i.test(reason)) {
    return 'Your Anbarr Pay wallet is not connected. Connect it again from your wallet page.';
  }
  if (/no anbarr pay wallet|not found|404/i.test(reason)) return 'No Anbarr Pay wallet uses that phone number or email.';
  if (/blocked|barred|inactive|not registered|invalid.*(number|msisdn)|msisdn/i.test(reason)) {
    return 'The network did not accept that number. Check it is a registered mobile money number.';
  }
  if (/cannot take|balance cap|limit/i.test(reason)) return 'The receiving wallet cannot take this amount.';
  return 'Check the number and try again, or choose another way to receive it.';
}

// ---- Stores -----------------------------------------------------------------------------

interface WithdrawalRow {
  id: string;
  owner_id: string;
  amount_sle: number | string;
  destination: WithdrawalDestination;
  account: string;
  account_name: string | null;
  status: WithdrawalStatus;
  reference: string | null;
  note: string | null;
  created_at: string;
  decided_at: string | null;
  payout_id?: string | null;
  payout_fee_sle?: number | string | null;
  failure_reason?: string | null;
  payout_requested_at?: string | null;
  wallet_link_id?: string | null;
}

function toWithdrawal(row: WithdrawalRow): Withdrawal {
  return {
    id: row.id,
    ownerId: row.owner_id,
    amountSLE: Number(row.amount_sle) || 0,
    destination: row.destination,
    account: row.account,
    accountName: row.account_name || '',
    status: row.status,
    reference: row.reference || '',
    note: row.note || '',
    createdAt: row.created_at,
    decidedAt: row.decided_at,
    payoutId: row.payout_id || '',
    payoutFeeSLE: Number(row.payout_fee_sle) || 0,
    failureReason: row.failure_reason || '',
    payoutRequestedAt: row.payout_requested_at || null,
    walletLinkId: row.wallet_link_id || '',
  };
}

interface AnbarrLinkRow {
  owner_id: string;
  link_id: string;
  status: AnbarrLinkStatus;
  account: string;
  account_handle: string | null;
  account_name: string | null;
  requested_at: string;
  updated_at: string;
}

function toAnbarrLink(row: AnbarrLinkRow): AnbarrLink {
  return {
    ownerId: row.owner_id,
    linkId: row.link_id,
    status: row.status,
    account: row.account,
    handle: row.account_handle || '',
    name: row.account_name || '',
    requestedAt: row.requested_at,
    updatedAt: row.updated_at,
  };
}

/** The statuses a payout update may move a request out of. */
function canMoveTo(from: WithdrawalStatus, to: PayoutUpdate['status']): boolean {
  if (from === 'pending') return true;
  if (from === 'sending') return to !== 'sending';
  return false;
}

export function supabaseWalletStore(): WalletStore {
  return {
    async listCredits(sellerIds) {
      const { data, error } = await supabaseAdmin
        .from('seller_wallet_credits')
        .select('order_id, seller_id, amount_sle, created_at, orders(tracking_number)')
        .in('seller_id', sellerIds)
        .order('created_at', { ascending: false })
        .limit(500);
      if (error) throw new Error(`Could not load wallet credits: ${error.message}`);
      return (data || []).map((row: any) => ({
        orderId: row.order_id,
        trackingNumber: (Array.isArray(row.orders) ? row.orders[0] : row.orders)?.tracking_number || row.order_id,
        sellerId: row.seller_id,
        amountSLE: Number(row.amount_sle) || 0,
        createdAt: row.created_at,
      }));
    },
    async heldAmount(sellerIds) {
      const { data, error } = await supabaseAdmin
        .from('order_items')
        .select('quantity, unit_price_sle, orders!inner(escrow_status)')
        .in('store_id', sellerIds)
        .neq('fulfillment_status', 'cancelled')
        .eq('orders.escrow_status', 'held')
        .limit(2000);
      if (error) throw new Error(`Could not load held sales: ${error.message}`);
      return (data || []).reduce(
        (sum: number, row: any) => sum + (Number(row.quantity) || 0) * (Number(row.unit_price_sle) || 0),
        0,
      );
    },
    async listWithdrawals(ownerId) {
      const { data, error } = await supabaseAdmin
        .from('seller_withdrawals')
        .select('*')
        .eq('owner_id', ownerId)
        .order('created_at', { ascending: false })
        .limit(500);
      if (error) throw new Error(`Could not load withdrawals: ${error.message}`);
      return ((data || []) as WithdrawalRow[]).map(toWithdrawal);
    },
    async requestWithdrawal(ownerId, sellerIds, request) {
      const { data, error } = await supabaseAdmin.rpc('request_seller_withdrawal', {
        p_owner_id: ownerId,
        p_seller_ids: sellerIds,
        p_amount: request.amountSLE,
        p_destination: request.destination,
        p_account: request.account,
        p_account_name: request.accountName || null,
      });
      if (error) throw new Error(error.message);
      const created = toWithdrawal((Array.isArray(data) ? data[0] : data) as WithdrawalRow);
      if (!request.walletLinkId) return created;
      // Pins the link the seller approved to this request, so it is paid to that account.
      const { data: linked, error: linkError } = await supabaseAdmin
        .from('seller_withdrawals')
        .update({ wallet_link_id: request.walletLinkId })
        .eq('id', created.id)
        .select('*');
      if (linkError) throw new Error(`Could not save the wallet link on the withdrawal: ${linkError.message}`);
      const row = (linked || [])[0] as WithdrawalRow | undefined;
      return row ? toWithdrawal(row) : { ...created, walletLinkId: request.walletLinkId };
    },
    async getAnbarrLink(ownerId) {
      const { data, error } = await supabaseAdmin.from('seller_anbarr_links').select('*').eq('owner_id', ownerId).limit(1);
      if (error) throw new Error(`Could not load the Anbarr Pay link: ${error.message}`);
      const row = (data || [])[0] as AnbarrLinkRow | undefined;
      return row ? toAnbarrLink(row) : null;
    },
    async saveAnbarrLink(link) {
      const { error } = await supabaseAdmin.from('seller_anbarr_links').upsert(
        {
          owner_id: link.ownerId,
          link_id: link.linkId,
          status: link.status,
          account: link.account,
          account_handle: link.handle || null,
          account_name: link.name || null,
          requested_at: link.requestedAt,
          updated_at: link.updatedAt,
        },
        { onConflict: 'owner_id' },
      );
      if (error) throw new Error(`Could not save the Anbarr Pay link: ${error.message}`);
    },
    async listApprovedAnbarrOwnerIds() {
      const owners: string[] = [];
      // Read in pages so a large seller base is never cut off at the default row limit.
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabaseAdmin
          .from('seller_anbarr_links')
          .select('owner_id')
          .eq('status', 'approved')
          .order('owner_id')
          .range(from, from + 999);
        if (error) throw new Error(`Could not load linked sellers: ${error.message}`);
        const rows = (data || []) as Array<{ owner_id: string }>;
        owners.push(...rows.map((row) => row.owner_id));
        if (rows.length < 1000) return owners;
      }
    },
    async listAllWithdrawals(status) {
      let query = supabaseAdmin.from('seller_withdrawals').select('*').order('created_at', { ascending: true }).limit(500);
      if (status) query = query.eq('status', status);
      const { data, error } = await query;
      if (error) throw new Error(`Could not load withdrawals: ${error.message}`);
      return ((data || []) as WithdrawalRow[]).map(toWithdrawal);
    },
    async decideWithdrawal(id, decision) {
      const { data, error } = await supabaseAdmin
        .from('seller_withdrawals')
        .update({
          status: decision.status,
          reference: decision.reference || null,
          note: decision.note || null,
          decided_by: decision.actorId,
          decided_at: new Date().toISOString(),
        })
        .eq('id', id)
        .eq('status', 'pending')
        .select('*');
      if (error) throw new Error(`Could not update the withdrawal: ${error.message}`);
      const row = (data || [])[0] as WithdrawalRow | undefined;
      return row ? toWithdrawal(row) : null;
    },
    async getWithdrawal(id) {
      const { data, error } = await supabaseAdmin.from('seller_withdrawals').select('*').eq('id', id).limit(1);
      if (error) throw new Error(`Could not load the withdrawal: ${error.message}`);
      const row = (data || [])[0] as WithdrawalRow | undefined;
      return row ? toWithdrawal(row) : null;
    },
    async markPayoutRequested(id, failureReason) {
      const { data: rows, error: readError } = await supabaseAdmin.from('seller_withdrawals').select('*').eq('id', id).limit(1);
      if (readError) throw new Error(`Could not load the withdrawal: ${readError.message}`);
      const found = (rows || [])[0] as WithdrawalRow | undefined;
      const current = found ? toWithdrawal(found) : null;
      if (!current || current.status !== 'pending') return null;
      const { data, error } = await supabaseAdmin
        .from('seller_withdrawals')
        .update({
          payout_requested_at: current.payoutRequestedAt || new Date().toISOString(),
          failure_reason: failureReason || null,
        })
        .eq('id', id)
        .eq('status', 'pending')
        .select('*');
      if (error) throw new Error(`Could not update the withdrawal: ${error.message}`);
      const row = (data || [])[0] as WithdrawalRow | undefined;
      return row ? toWithdrawal(row) : null;
    },
    async applyPayout(id, update) {
      const from: WithdrawalStatus[] = update.status === 'sending' ? ['pending'] : ['pending', 'sending'];
      const final = update.status !== 'sending';
      const { data, error } = await supabaseAdmin
        .from('seller_withdrawals')
        .update({
          status: update.status,
          payout_id: update.payoutId,
          payout_fee_sle: update.feeSLE,
          failure_reason: update.status === 'failed' ? update.failureReason || 'Anbarr Pay could not send it.' : null,
          ...(update.status === 'paid' ? { reference: update.payoutId } : {}),
          ...(final ? { decided_by: 'anbarr-pay', decided_at: new Date().toISOString() } : {}),
        })
        .eq('id', id)
        .in('status', from)
        .select('*');
      if (error) throw new Error(`Could not update the withdrawal: ${error.message}`);
      const row = (data || [])[0] as WithdrawalRow | undefined;
      return row ? toWithdrawal(row) : null;
    },
  };
}

/** In-memory wallet for tests and local development without Supabase. */
export function memoryWalletStore(seed: { credits?: WalletCredit[]; held?: Record<string, number> } = {}): WalletStore & {
  credits: WalletCredit[];
  withdrawals: Withdrawal[];
} {
  const credits = [...(seed.credits || [])];
  const withdrawals: Withdrawal[] = [];
  const links = new Map<string, AnbarrLink>();
  let counter = 0;
  const available = (ownerId: string, sellerIds: string[]) =>
    credits.filter((c) => sellerIds.includes(c.sellerId)).reduce((s, c) => s + c.amountSLE, 0) -
    withdrawals
      .filter((w) => w.ownerId === ownerId && MONEY_OUT_STATUSES.includes(w.status))
      .reduce((s, w) => s + w.amountSLE, 0);
  return {
    credits,
    withdrawals,
    async listCredits(sellerIds) {
      return credits.filter((c) => sellerIds.includes(c.sellerId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async heldAmount(sellerIds) {
      return sellerIds.reduce((sum, id) => sum + (seed.held?.[id] || 0), 0);
    },
    async listWithdrawals(ownerId) {
      // Copies, as Supabase would hand back: a caller must not see later changes in what it read.
      return withdrawals
        .filter((w) => w.ownerId === ownerId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((w) => ({ ...w }));
    },
    async requestWithdrawal(ownerId, sellerIds, request) {
      if (request.amountSLE > round2(available(ownerId, sellerIds))) throw new Error('WALLET_INSUFFICIENT');
      counter += 1;
      const withdrawal: Withdrawal = {
        id: `wd-${counter}`,
        ownerId,
        ...request,
        walletLinkId: request.walletLinkId || '',
        status: 'pending',
        reference: '',
        note: '',
        createdAt: new Date(Date.now() + counter).toISOString(),
        decidedAt: null,
        payoutId: '',
        payoutFeeSLE: 0,
        failureReason: '',
        payoutRequestedAt: null,
      };
      withdrawals.push(withdrawal);
      return withdrawal;
    },
    async listAllWithdrawals(status) {
      return withdrawals.filter((w) => !status || w.status === status).map((w) => ({ ...w }));
    },
    async decideWithdrawal(id, decision) {
      const withdrawal = withdrawals.find((w) => w.id === id && w.status === 'pending');
      if (!withdrawal) return null;
      Object.assign(withdrawal, {
        status: decision.status,
        reference: decision.reference,
        note: decision.note,
        decidedAt: new Date().toISOString(),
      });
      return { ...withdrawal };
    },
    async getWithdrawal(id) {
      const withdrawal = withdrawals.find((w) => w.id === id);
      return withdrawal ? { ...withdrawal } : null;
    },
    async markPayoutRequested(id, failureReason) {
      const withdrawal = withdrawals.find((w) => w.id === id && w.status === 'pending');
      if (!withdrawal) return null;
      withdrawal.payoutRequestedAt = withdrawal.payoutRequestedAt || new Date().toISOString();
      withdrawal.failureReason = failureReason;
      return { ...withdrawal };
    },
    async applyPayout(id, update) {
      const withdrawal = withdrawals.find((w) => w.id === id);
      if (!withdrawal || !canMoveTo(withdrawal.status, update.status)) return null;
      Object.assign(withdrawal, {
        status: update.status,
        payoutId: update.payoutId,
        payoutFeeSLE: update.feeSLE,
        failureReason: update.status === 'failed' ? update.failureReason || 'Anbarr Pay could not send it.' : '',
        ...(update.status === 'paid' ? { reference: update.payoutId } : {}),
        ...(update.status !== 'sending' ? { decidedAt: new Date().toISOString() } : {}),
      });
      return { ...withdrawal };
    },
    async getAnbarrLink(ownerId) {
      const link = links.get(ownerId);
      return link ? { ...link } : null;
    },
    async saveAnbarrLink(link) {
      links.set(link.ownerId, { ...link });
    },
    async listApprovedAnbarrOwnerIds() {
      return [...links.values()].filter((link) => link.status === 'approved').map((link) => link.ownerId);
    },
  };
}

let defaultStore: WalletStore | null = null;

export function defaultWalletStore(): WalletStore {
  if (!defaultStore) defaultStore = isSupabaseConfigured() ? supabaseWalletStore() : memoryWalletStore();
  return defaultStore;
}
