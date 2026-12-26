/**
 * Online payments for orders, through Anbarr Pay (server/anbarrPay.ts): from the buyer's
 * Anbarr Pay wallet, or collected from an Orange Money or Afrimoney phone.
 *
 * One row per payment attempt (`public.order_payments`); the newest attempt is the order's
 * current payment. Every state change is mirrored onto `orders.payment_status`, which is
 * what the rest of the marketplace reads. Webhook event ids are claimed in
 * `public.payment_webhook_events`, so a redelivered webhook changes nothing.
 *
 * The orchestration takes its storage and gateway as arguments, so the tests drive it
 * with in-memory fakes and a stand-in Anbarr Pay.
 */

import {
  AnbarrPayError,
  failureMessage,
  isFinalPaymentState,
  isOnlineMethod,
  paymentStateFor,
  railFor,
  toMinorUnits,
  toSierraLeoneE164,
  toWalletPhone,
  type AnbarrCheckout,
  type AnbarrClient,
  type OnlineMethod,
  type PaymentState,
} from './anbarrPay.js';
import { isSupabaseConfigured, supabaseAdmin } from './supabase.js';

export interface PaymentRecord {
  orderId: string;
  attempt: number;
  checkoutId: string;
  method: OnlineMethod;
  /** The phone asked to pay. For an Anbarr Pay wallet: the account the request was sent to, or empty. */
  phone: string;
  amountMinor: number;
  status: PaymentState;
  payerInstruction: string | null;
  failureReason: string | null;
  updatedAt: string;
  /** Anbarr Pay's page for this checkout that ABU may show in a frame, when it was created for one. */
  embedUrl?: string | null;
}

export interface PaymentStore {
  latest(orderId: string): Promise<PaymentRecord | null>;
  byCheckout(checkoutId: string): Promise<PaymentRecord | null>;
  insert(record: PaymentRecord): Promise<void>;
  update(checkoutId: string, patch: Partial<PaymentRecord>): Promise<void>;
  /** True when this event id was not seen before. */
  claimEvent(eventId: string): Promise<boolean>;
  releaseEvent(eventId: string): Promise<void>;
  /** Mirrors the state onto the order row (and its payment method, for a switch to cash). */
  setOrderPayment(orderId: string, paymentStatus: string, paymentMethod?: string): Promise<void>;
}

export class PaymentRequestError extends Error {
  constructor(message: string, readonly status: number, readonly code: string) {
    super(message);
    this.name = 'PaymentRequestError';
  }
}

/**
 * What the buyer's screen needs. Never includes the gateway's internal ids beyond the checkout.
 * An open wallet payment carries the link to Anbarr Pay's page, so the buyer can always get back,
 * and says which number's app was asked to approve it.
 */
export function paymentView(
  record: PaymentRecord | null,
  gateway?: (Pick<AnbarrClient, 'checkoutPage' | 'appLink'> & Partial<Pick<AnbarrClient, 'embedOrigin'>>) | null,
) {
  if (!record) return null;
  const open = !isFinalPaymentState(record.status);
  const wallet = record.method === 'anbarr' && open;
  return {
    status: record.status,
    method: record.method,
    attempt: record.attempt,
    instruction: record.payerInstruction,
    checkoutUrl: wallet && gateway ? gateway.checkoutPage(record.checkoutId) : null,
    appUrl: wallet && gateway ? gateway.appLink() : null,
    /**
     * Anbarr Pay's checkout to show inside ABU's page, and the only page origin it may be shown on.
     * The buyer types their code and PIN into it; ABU's page cannot read them.
     */
    embedUrl: wallet && record.embedUrl && gateway?.embedOrigin?.() ? record.embedUrl : null,
    // Named for any Anbarr Pay payment, so a buyer whose attempt ran out can start a new one here.
    embedOrigin: (record.method === 'anbarr' && gateway?.embedOrigin?.()) || null,
    /** The last digits of the number whose app has the request. */
    askedOn: wallet && record.phone ? record.phone.slice(-3) : null,
    /** They turned it down in the app; it can be sent again. */
    declined: wallet && !record.phone && Boolean(record.failureReason),
    message:
      record.status === 'paid'
        ? 'Payment received.'
        : record.status === 'processing' || record.status === 'awaiting_payment'
          ? record.method === 'anbarr'
            ? 'Waiting for you to approve the payment in Anbarr Pay.'
            : 'Waiting for you to approve the payment on your phone.'
          : failureMessage(record.status, record.failureReason),
    canRetry: ['failed', 'expired', 'cancelled'].includes(record.status),
    updatedAt: record.updatedAt,
  };
}

const MAX_ATTEMPTS = 5;

function promptStillOpen(record: PaymentRecord): PaymentRequestError {
  if (record.method === 'anbarr') {
    return new PaymentRequestError(
      'Your Anbarr Pay payment is still open. Finish it, or try again in a moment.',
      409,
      'PAYMENT_IN_FLIGHT',
    );
  }
  const tail = record.phone.slice(-3);
  return new PaymentRequestError(
    `A payment request is still open on the number ending ${tail}. Approve or reject it on that phone, or wait for it to expire, then try again.`,
    409,
    'PAYMENT_IN_FLIGHT',
  );
}

/**
 * Closes an attempt the buyer is leaving for another way to pay, or for a cancelled order.
 * Anbarr Pay must agree that it can no longer be paid: a buyer may have paid on its page a
 * moment ago, and dropping that attempt here would take the money twice or lose it.
 */
export async function closeOpenPayment(
  record: PaymentRecord,
  deps: { store: PaymentStore; gateway: AnbarrClient | null; now?: () => Date },
): Promise<void> {
  if (isFinalPaymentState(record.status)) return;
  // A prompt already sent to a phone cannot be withdrawn.
  if (record.status === 'processing') throw promptStillOpen(record);
  if (deps.gateway) {
    try {
      await deps.gateway.cancelCheckout(record.checkoutId);
    } catch (error) {
      if (!(error instanceof AnbarrPayError) || error.status >= 500) throw error;
      const state = paymentStateFor((await deps.gateway.getCheckout(record.checkoutId)).status);
      if (state === 'paid' || state === 'refunded') {
        // The webhook, or the buyer's next poll, marks the order paid and secures the money.
        throw new PaymentRequestError(
          'Your payment has just gone through, so this order is already paid.',
          409,
          'ALREADY_PAID',
        );
      }
      if (!isFinalPaymentState(state)) throw promptStillOpen(record);
    }
  }
  await deps.store.update(record.checkoutId, {
    status: 'cancelled',
    updatedAt: (deps.now ?? (() => new Date()))().toISOString(),
  });
}

export interface StartPaymentInput {
  orderId: string;
  trackingNumber: string;
  method: string;
  phone: string;
  totalSLE: number;
  buyerEmail: string;
}

/**
 * Creates a checkout for the order. For mobile money it then asks the buyer's network to
 * collect it; for a wallet the buyer pays on Anbarr Pay's page (`paymentView().checkoutUrl`).
 * Safe to call again: an attempt still in progress is returned as it is, and a finished one
 * that failed starts the next attempt with a fresh checkout.
 */
export async function startPayment(
  input: StartPaymentInput,
  deps: { store: PaymentStore; gateway: AnbarrClient; now?: () => Date },
): Promise<PaymentRecord> {
  const now = deps.now ?? (() => new Date());
  const { method } = input;
  if (!isOnlineMethod(method)) {
    throw new PaymentRequestError('Choose Anbarr Pay, Orange Money or Afrimoney.', 400, 'INVALID_METHOD');
  }
  const rail = railFor(method);
  const phone = rail ? toSierraLeoneE164(input.phone) : '';
  if (phone === null) {
    throw new PaymentRequestError(
      'Enter the Sierra Leone mobile number that will pay, for example 076 123 456.',
      400,
      'INVALID_PHONE',
    );
  }

  const current = await deps.store.latest(input.orderId);
  if (current?.status === 'paid' || current?.status === 'refunded') {
    throw new PaymentRequestError('This order is already paid.', 409, 'ALREADY_PAID');
  }
  const amountMinor = toMinorUnits(input.totalSLE);
  if (
    current &&
    !isFinalPaymentState(current.status) &&
    current.method === method &&
    (!rail || current.phone === phone) &&
    // The total drops when a seller turns down their part; the old checkout then asks too much.
    current.amountMinor === amountMinor
  ) {
    return current;
  }
  const attempt = (current?.attempt ?? 0) + 1;
  if (attempt > MAX_ATTEMPTS) {
    throw new PaymentRequestError(
      'Too many payment attempts. Pay in cash instead, or contact support.',
      429,
      'TOO_MANY_ATTEMPTS',
    );
  }
  // A different phone, network or wallet while an attempt is still open: only one may ever
  // be payable, or the buyer could pay twice.
  if (current) await closeOpenPayment(current, deps);

  const checkout = await deps.gateway.createCheckout({
    orderId: input.orderId,
    attempt,
    amountMinor,
    buyerEmail: input.buyerEmail,
    buyerPhone: phone,
    paymentCode: `${input.trackingNumber}-${attempt}`,
  });
  const record: PaymentRecord = {
    orderId: input.orderId,
    attempt,
    checkoutId: checkout.id,
    method,
    phone,
    amountMinor,
    status: 'awaiting_payment',
    payerInstruction: null,
    failureReason: null,
    updatedAt: now().toISOString(),
    embedUrl: rail ? null : checkout.embed_url ?? null,
  };
  await deps.store.insert(record);

  if (!rail) {
    await deps.store.setOrderPayment(input.orderId, record.status, method);
    return record;
  }

  let started: AnbarrCheckout;
  try {
    started = await deps.gateway.payMobileMoney(checkout.id, rail, phone);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    await deps.store.update(checkout.id, { status: 'failed', failureReason: reason, updatedAt: now().toISOString() });
    await deps.store.setOrderPayment(input.orderId, 'failed');
    throw error;
  }
  const status = paymentStateFor(started.status);
  const patch: Partial<PaymentRecord> = {
    status,
    payerInstruction: started.payer_instruction ?? null,
    failureReason: started.failure_reason ?? null,
    updatedAt: now().toISOString(),
  };
  await deps.store.update(checkout.id, patch);
  await deps.store.setOrderPayment(input.orderId, status, method);
  return { ...record, ...patch } as PaymentRecord;
}

/**
 * Pays from an Anbarr Pay wallet without leaving ABU: opens the order's checkout (or keeps the
 * one already open) and shows it in the app of the account with this phone number. The buyer
 * approves it there with their PIN.
 */
export async function payInApp(
  input: Omit<StartPaymentInput, 'method'>,
  deps: { store: PaymentStore; gateway: AnbarrClient; now?: () => Date },
): Promise<PaymentRecord> {
  const phone = toWalletPhone(input.phone);
  if (!phone) {
    throw new PaymentRequestError(
      'Enter the phone number of your Anbarr Pay account, for example 076 123 456.',
      400,
      'INVALID_PHONE',
    );
  }
  const record = await startPayment({ ...input, method: 'anbarr', phone: '' }, deps);
  try {
    await deps.gateway.requestApproval(record.checkoutId, phone);
  } catch (error) {
    if (!(error instanceof AnbarrPayError) || error.status >= 500) throw error;
    if (error.status === 429) {
      throw new PaymentRequestError(
        'This payment can’t be sent to your app again right now. Pay on Anbarr Pay’s page instead.',
        429,
        'ASK_ON_PAGE',
      );
    }
    // The checkout has run out, or was paid a moment ago: the caller finds out which.
    throw new PaymentRequestError(
      'Anbarr Pay did not take this request. Check the number, or pay on Anbarr Pay’s page instead.',
      409,
      'CHECKOUT_CLOSED',
    );
  }
  const patch = { phone, failureReason: null, updatedAt: (deps.now ?? (() => new Date()))().toISOString() };
  await deps.store.update(record.checkoutId, patch);
  return { ...record, ...patch };
}

/** A wallet payment takes seconds, a prompt on a phone longer: when to ask without waiting for news. */
const ASK_AFTER_MS = { anbarr: 5_000, orange: 15_000, afrimoney: 15_000 } as const;
/**
 * One checkout is asked about no more often than this, and less often the longer it waits: Anbarr
 * Pay counts every question from ABU together, so a screen left open must not hold up other buyers.
 */
const ASK_EVERY_MS = 8_000;
const lastAsked = new WeakMap<object, Map<string, number>>();

/**
 * The buyer's screen polls this. When no news has come for a while, Anbarr Pay is asked
 * directly, so a lost webhook cannot leave the order waiting forever. `staleAfterMs` asks as
 * soon as the attempt is that old, whatever was asked before.
 */
export async function refreshPayment(
  orderId: string,
  deps: { store: PaymentStore; gateway: AnbarrClient | null; now?: () => Date; staleAfterMs?: number },
): Promise<{ record: PaymentRecord | null; changed: boolean }> {
  const now = deps.now ?? (() => new Date());
  const record = await deps.store.latest(orderId);
  if (!record || isFinalPaymentState(record.status) || !deps.gateway) return { record, changed: false };
  const t = now().getTime();
  const age = t - new Date(record.updatedAt).getTime();
  if (age < (deps.staleAfterMs ?? ASK_AFTER_MS[record.method])) return { record, changed: false };
  const asked = lastAsked.get(deps.gateway) ?? new Map<string, number>();
  lastAsked.set(deps.gateway, asked);
  const every = Math.max(ASK_EVERY_MS, age / 4);
  if (deps.staleAfterMs === undefined && t - (asked.get(record.checkoutId) ?? -Infinity) < every) {
    return { record, changed: false };
  }
  if (asked.size > 500) asked.clear();
  asked.set(record.checkoutId, t);
  let checkout: AnbarrCheckout;
  try {
    checkout = await deps.gateway.getCheckout(record.checkoutId);
  } catch {
    return { record, changed: false };
  }
  if (record.method === 'anbarr' && record.phone && checkout.approval_declined) {
    // Turned down in the app. The checkout stays open, so they can send it again or pay another way.
    const patch = { phone: '', failureReason: 'turned down in the app' };
    await deps.store.update(record.checkoutId, patch);
    return { record: { ...record, ...patch }, changed: false };
  }
  const outcome = await applyCheckoutState(record, checkout, deps.store, now);
  return { record: outcome.record, changed: outcome.changed };
}

async function applyCheckoutState(
  record: PaymentRecord,
  checkout: AnbarrCheckout,
  store: PaymentStore,
  now: () => Date,
): Promise<{ record: PaymentRecord; changed: boolean; problem?: string }> {
  const next = paymentStateFor(checkout.status);
  if (next === 'paid' && isFinalPaymentState(record.status) && record.status !== 'paid') {
    // Money arrived for an attempt this side had already closed. Do not silently reopen
    // the order; a person decides between keeping the payment and refunding it.
    return { record, changed: false, problem: `paid after the attempt was marked ${record.status}` };
  }
  if (next === 'paid' && typeof checkout.amount_minor === 'number' && checkout.amount_minor !== record.amountMinor) {
    // Never mark an order paid for a different amount; this needs a person.
    return { record, changed: false, problem: `amount ${checkout.amount_minor} ≠ ${record.amountMinor}` };
  }
  const allowed =
    next !== record.status &&
    (!isFinalPaymentState(record.status) || (record.status === 'paid' && next === 'refunded'));
  if (!allowed) return { record, changed: false };
  const patch: Partial<PaymentRecord> = {
    status: next,
    failureReason: checkout.failure_reason ?? record.failureReason,
    payerInstruction: checkout.payer_instruction ?? record.payerInstruction,
    updatedAt: now().toISOString(),
  };
  await store.update(record.checkoutId, patch);
  await store.setOrderPayment(record.orderId, next);
  return { record: { ...record, ...patch } as PaymentRecord, changed: true };
}

export type WebhookOutcome =
  | { http: 401; result: 'bad_signature' }
  | { http: 400; result: 'malformed' }
  | { http: 200; result: 'duplicate' | 'unknown_checkout' | 'ignored' | 'needs_review' }
  | { http: 200; result: 'applied'; record: PaymentRecord }
  | { http: 503; result: 'retry' };

/** Handles one Anbarr Pay webhook delivery. The signature is checked by the caller first. */
export async function handlePaymentWebhook(
  event: unknown,
  deps: {
    store: PaymentStore;
    now?: () => Date;
    log?: (message: string, details?: unknown) => void;
    onPaid?: (record: PaymentRecord) => Promise<void> | void;
  },
): Promise<WebhookOutcome> {
  const now = deps.now ?? (() => new Date());
  const log = deps.log ?? (() => undefined);
  const e = event as { id?: unknown; type?: unknown; data?: Record<string, unknown> } | null;
  if (!e || typeof e.id !== 'string' || typeof e.type !== 'string' || !e.data || typeof e.data !== 'object') {
    return { http: 400, result: 'malformed' };
  }
  const checkoutId = e.data.checkout_id;
  if (typeof checkoutId !== 'string') return { http: 400, result: 'malformed' };
  if (!(await deps.store.claimEvent(e.id))) return { http: 200, result: 'duplicate' };

  try {
    const record = await deps.store.byCheckout(checkoutId);
    if (!record) {
      log('[payments] webhook for an unknown checkout', { checkoutId, type: e.type });
      return { http: 200, result: 'unknown_checkout' };
    }
    const metadata = (e.data.metadata || {}) as Record<string, unknown>;
    if (metadata.order_id !== undefined && metadata.order_id !== record.orderId) {
      log('[payments] webhook order mismatch; not applied', { checkoutId, expected: record.orderId });
      return { http: 200, result: 'needs_review' };
    }
    const outcome = await applyCheckoutState(
      record,
      {
        id: checkoutId,
        status: String(e.data.status || ''),
        amount_minor: typeof e.data.amount_minor === 'number' ? e.data.amount_minor : undefined,
        failure_reason: typeof e.data.failure_reason === 'string' ? e.data.failure_reason : null,
      },
      deps.store,
      now,
    );
    if (outcome.problem) {
      log('[payments] webhook needs review; order not marked paid', { checkoutId, problem: outcome.problem });
      return { http: 200, result: 'needs_review' };
    }
    // Also when the payment was already known: the first news may have been lost half way,
    // after the payment was marked and before its money was recorded as held.
    if (outcome.record.status === 'paid') await deps.onPaid?.(outcome.record);
    if (!outcome.changed) return { http: 200, result: 'ignored' };
    return { http: 200, result: 'applied', record: outcome.record };
  } catch (error) {
    // Let Anbarr Pay redeliver: give the event id back so the retry is not a "duplicate".
    await deps.store.releaseEvent(e.id).catch(() => undefined);
    log('[payments] webhook could not be applied; asking for redelivery', {
      checkoutId,
      error: error instanceof Error ? error.message : error,
    });
    return { http: 503, result: 'retry' };
  }
}

/** The buyer gives up on paying online for this order and pays the rider in cash instead. */
export async function switchToCash(
  orderId: string,
  deps: { store: PaymentStore; gateway: AnbarrClient | null; now?: () => Date },
): Promise<void> {
  const current = await deps.store.latest(orderId);
  if (current?.status === 'paid' || current?.status === 'refunded') {
    throw new PaymentRequestError('This order is already paid.', 409, 'ALREADY_PAID');
  }
  // An open payment could still be approved after the switch and take the money as well.
  if (current) await closeOpenPayment(current, deps);
  await deps.store.setOrderPayment(orderId, 'pending_delivery_inspection', 'cash');
}

// ---- storage ---------------------------------------------------------------------------

type Row = {
  order_id: string;
  attempt: number;
  checkout_id: string;
  method: string;
  phone: string;
  amount_minor: number | string;
  status: string;
  payer_instruction: string | null;
  failure_reason: string | null;
  updated_at: string;
  embed_url?: string | null;
};

function fromRow(row: Row): PaymentRecord {
  return {
    orderId: row.order_id,
    attempt: Number(row.attempt),
    checkoutId: row.checkout_id,
    method: row.method as PaymentRecord['method'],
    phone: row.phone,
    amountMinor: Number(row.amount_minor),
    status: row.status as PaymentState,
    payerInstruction: row.payer_instruction,
    failureReason: row.failure_reason,
    updatedAt: row.updated_at,
    embedUrl: row.embed_url ?? null,
  };
}

function toRowPatch(patch: Partial<PaymentRecord>): Partial<Row> {
  const row: Partial<Row> = {};
  if (patch.status !== undefined) row.status = patch.status;
  if (patch.phone !== undefined) row.phone = patch.phone;
  if (patch.payerInstruction !== undefined) row.payer_instruction = patch.payerInstruction;
  if (patch.failureReason !== undefined) row.failure_reason = patch.failureReason?.slice(0, 500) ?? null;
  if (patch.updatedAt !== undefined) row.updated_at = patch.updatedAt;
  return row;
}

export function supabasePaymentStore(onOrderPayment?: (orderId: string, status: string, method?: string) => void): PaymentStore {
  return {
    async latest(orderId) {
      const { data, error } = await supabaseAdmin
        .from('order_payments')
        .select('*')
        .eq('order_id', orderId)
        .order('attempt', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw new Error(`Could not read the payment: ${error.message}`);
      return data ? fromRow(data as Row) : null;
    },
    async byCheckout(checkoutId) {
      const { data, error } = await supabaseAdmin
        .from('order_payments')
        .select('*')
        .eq('checkout_id', checkoutId)
        .maybeSingle();
      if (error) throw new Error(`Could not read the payment: ${error.message}`);
      return data ? fromRow(data as Row) : null;
    },
    async insert(record) {
      const { error } = await supabaseAdmin.from('order_payments').insert({
        order_id: record.orderId,
        attempt: record.attempt,
        checkout_id: record.checkoutId,
        method: record.method,
        phone: record.phone,
        amount_minor: record.amountMinor,
        status: record.status,
        payer_instruction: record.payerInstruction,
        failure_reason: record.failureReason,
        updated_at: record.updatedAt,
        // Only written when there is one, so saving still works before the column exists.
        ...(record.embedUrl ? { embed_url: record.embedUrl } : {}),
      });
      if (error) throw new Error(`Could not save the payment: ${error.message}`);
    },
    async update(checkoutId, patch) {
      const { error } = await supabaseAdmin.from('order_payments').update(toRowPatch(patch)).eq('checkout_id', checkoutId);
      if (error) throw new Error(`Could not update the payment: ${error.message}`);
    },
    async claimEvent(eventId) {
      const { error } = await supabaseAdmin.from('payment_webhook_events').insert({ event_id: eventId });
      if (!error) return true;
      if (error.code === '23505') return false;
      throw new Error(`Could not record the webhook: ${error.message}`);
    },
    async releaseEvent(eventId) {
      await supabaseAdmin.from('payment_webhook_events').delete().eq('event_id', eventId);
    },
    async setOrderPayment(orderId, status, method) {
      const patch: Record<string, string> = { payment_status: status, updated_at: new Date().toISOString() };
      if (method) patch.payment_method = method;
      const { error } = await supabaseAdmin.from('orders').update(patch).eq('id', orderId);
      if (error) throw new Error(`Could not update the order payment: ${error.message}`);
      onOrderPayment?.(orderId, status, method);
    },
  };
}

/** Development without Supabase, and tests. Lost on restart, so never used in production. */
export function memoryPaymentStore(onOrderPayment?: (orderId: string, status: string, method?: string) => void): PaymentStore & {
  records: PaymentRecord[];
  orderPayments: Map<string, { status: string; method?: string }>;
} {
  const records: PaymentRecord[] = [];
  const events = new Set<string>();
  const orderPayments = new Map<string, { status: string; method?: string }>();
  return {
    records,
    orderPayments,
    async latest(orderId) {
      const mine = records.filter((r) => r.orderId === orderId).sort((a, b) => b.attempt - a.attempt);
      return mine[0] ? { ...mine[0] } : null;
    },
    async byCheckout(checkoutId) {
      const found = records.find((r) => r.checkoutId === checkoutId);
      return found ? { ...found } : null;
    },
    async insert(record) {
      if (records.some((r) => r.checkoutId === record.checkoutId || (r.orderId === record.orderId && r.attempt === record.attempt))) {
        throw new Error('duplicate payment');
      }
      records.push({ ...record });
    },
    async update(checkoutId, patch) {
      const found = records.find((r) => r.checkoutId === checkoutId);
      if (found) Object.assign(found, patch);
    },
    async claimEvent(eventId) {
      if (events.has(eventId)) return false;
      events.add(eventId);
      return true;
    },
    async releaseEvent(eventId) {
      events.delete(eventId);
    },
    async setOrderPayment(orderId, status, method) {
      const previous = orderPayments.get(orderId);
      orderPayments.set(orderId, { status, method: method ?? previous?.method });
      onOrderPayment?.(orderId, status, method);
    },
  };
}

export function defaultPaymentStore(onOrderPayment?: (orderId: string, status: string, method?: string) => void): PaymentStore {
  return isSupabaseConfigured() ? supabasePaymentStore(onOrderPayment) : memoryPaymentStore(onOrderPayment);
}
