import { isSupabaseConfigured, supabaseAdmin } from './supabase.js';

/**
 * Seller wallet: what a seller has earned on ABU and can move out.
 *
 * When DealGuard releases a paid order, a database trigger credits each seller on it with
 * their own lines (migration 20261221120000_seller_wallet.sql). The seller asks to move
 * money to their Anbarr Pay wallet, Orange Money or Afrimoney. Anbarr Pay has no API yet for
 * ABU to send money to another wallet, so ABU staff send it and mark the request paid; a
 * request turned down puts the money back.
 *
 * Available = credits − withdrawals that are pending or paid.
 */

export type WithdrawalDestination = 'anbarr' | 'orange' | 'afrimoney';
export type WithdrawalStatus = 'pending' | 'paid' | 'rejected';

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
}

export interface WithdrawalRequest {
  amountSLE: number;
  destination: WithdrawalDestination;
  account: string;
  accountName: string;
}

export interface WalletSummary {
  availableSLE: number;
  /** Paid orders DealGuard is still holding until delivery. */
  onHoldSLE: number;
  earnedSLE: number;
  pendingSLE: number;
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

/** Checks what the seller typed. Throws a WalletError with words they can act on. */
export function parseWithdrawalRequest(body: unknown, availableSLE: number): WithdrawalRequest {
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
  const rawAccount = String(input.account || '').trim().slice(0, 120);
  const account =
    destination === 'anbarr' ? cleanPhone(rawAccount) || cleanEmail(rawAccount) : cleanPhone(rawAccount);
  if (!account) {
    throw new WalletError(
      400,
      destination === 'anbarr'
        ? 'Enter the phone number or email your Anbarr Pay wallet uses.'
        : `Enter the ${destinationName(destination)} number to send to.`,
    );
  }
  const accountName = String(input.accountName || '').trim().replace(/\s+/g, ' ').slice(0, 120);
  return { amountSLE: amount, destination, account, accountName };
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
  const withdrawn = sumOf('paid');
  return {
    availableSLE: Math.max(0, round2(earned - pending - withdrawn)),
    onHoldSLE: round2(onHold),
    earnedSLE: earned,
    pendingSLE: pending,
    withdrawnSLE: withdrawn,
    minWithdrawalSLE: MIN_WITHDRAWAL_SLE,
    credits: credits.slice(0, 50),
    withdrawals: withdrawals.slice(0, 50),
  };
}

/** Money that would be lost sight of if the account or store went away now. */
export async function moneyStillInWallet(store: WalletStore, ownerId: string, sellerIds: string[]): Promise<number> {
  const summary = await walletSummary(store, ownerId, sellerIds);
  return round2(summary.availableSLE + summary.onHoldSLE + summary.pendingSLE);
}

export async function requestWithdrawal(
  store: WalletStore,
  ownerId: string,
  sellerIds: string[],
  body: unknown,
): Promise<Withdrawal> {
  if (!sellerIds.length) throw new WalletError(403, 'You have nothing on sale yet, so there is no wallet to send from.');
  const summary = await walletSummary(store, ownerId, sellerIds);
  const request = parseWithdrawalRequest(body, summary.availableSLE);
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

/** What the seller reads when staff decide their request. */
export function decisionMessage(withdrawal: Withdrawal): { title: string; body: string } {
  const amount = `SLE ${new Intl.NumberFormat('en-US').format(withdrawal.amountSLE)}`;
  const where = destinationName(withdrawal.destination);
  if (withdrawal.status === 'paid') {
    return {
      title: 'Money sent from your wallet',
      body: `We sent ${amount} to your ${where} (${withdrawal.account}). Reference: ${withdrawal.reference}.`,
    };
  }
  return {
    title: 'Withdrawal not sent',
    body: `We could not send ${amount} to ${where}. ${withdrawal.note} The money is back in your wallet.`,
  };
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
  };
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
      return toWithdrawal((Array.isArray(data) ? data[0] : data) as WithdrawalRow);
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
  };
}

/** In-memory wallet for tests and local development without Supabase. */
export function memoryWalletStore(seed: { credits?: WalletCredit[]; held?: Record<string, number> } = {}): WalletStore & {
  credits: WalletCredit[];
  withdrawals: Withdrawal[];
} {
  const credits = [...(seed.credits || [])];
  const withdrawals: Withdrawal[] = [];
  let counter = 0;
  const available = (ownerId: string, sellerIds: string[]) =>
    credits.filter((c) => sellerIds.includes(c.sellerId)).reduce((s, c) => s + c.amountSLE, 0) -
    withdrawals.filter((w) => w.ownerId === ownerId && w.status !== 'rejected').reduce((s, w) => s + w.amountSLE, 0);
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
      return withdrawals.filter((w) => w.ownerId === ownerId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async requestWithdrawal(ownerId, sellerIds, request) {
      if (request.amountSLE > round2(available(ownerId, sellerIds))) throw new Error('WALLET_INSUFFICIENT');
      counter += 1;
      const withdrawal: Withdrawal = {
        id: `wd-${counter}`,
        ownerId,
        ...request,
        status: 'pending',
        reference: '',
        note: '',
        createdAt: new Date(Date.now() + counter).toISOString(),
        decidedAt: null,
      };
      withdrawals.push(withdrawal);
      return withdrawal;
    },
    async listAllWithdrawals(status) {
      return withdrawals.filter((w) => !status || w.status === status);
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
  };
}

let defaultStore: WalletStore | null = null;

export function defaultWalletStore(): WalletStore {
  if (!defaultStore) defaultStore = isSupabaseConfigured() ? supabaseWalletStore() : memoryWalletStore();
  return defaultStore;
}
