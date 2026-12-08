/**
 * Mobile-money payments for orders, through Anbarr Pay (server/anbarrPay.ts).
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
  paymentStateFor,
  railFor,
  toMinorUnits,
  toSierraLeoneE164,
  type AnbarrCheckout,
  type AnbarrClient,
  type PaymentState,
} from './anbarrPay.js';
import { isSupabaseConfigured, supabaseAdmin } from './supabase.js';

export interface PaymentRecord {
  orderId: string;
  attempt: number;
  checkoutId: string;
  method: 'orange' | 'afrimoney';
  phone: string;
  amountMinor: number;
  status: PaymentState;
  payerInstruction: string | null;
  failureReason: string | null;
  updatedAt: string;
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

/** What the buyer's screen needs. Never includes the gateway's internal ids beyond the checkout. */
export function paymentView(record: PaymentRecord | null) {
  if (!record) return null;
  return {
    status: record.status,
    method: record.method,
    attempt: record.attempt,
    instruction: record.payerInstruction,
    message:
      record.status === 'paid'
        ? 'Payment received.'
        : record.status === 'processing' || record.status === 'awaiting_payment'
          ? 'Waiting for you to approve the payment on your phone.'
          : failureMessage(record.status, record.failureReason),
    canRetry: ['failed', 'expired', 'cancelled'].includes(record.status),
    updatedAt: record.updatedAt,
  };
}

const MAX_ATTEMPTS = 5;

function promptStillOpen(record: PaymentRecord): PaymentRequestError {
  const tail = record.phone.slice(-3);
  return new PaymentRequestError(
    `A payment request is still open on the number ending ${tail}. Approve or reject it on that phone, or wait for it to expire, then try again.`,
    409,
    'PAYMENT_IN_FLIGHT',
  );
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
 * Creates a checkout for the order and asks the buyer's network to collect it. Safe to
 * call again: an attempt still in progress is returned as it is, and a finished one that
 * failed starts the next attempt with a fresh checkout.
 */
export async function startPayment(
  input: StartPaymentInput,
  deps: { store: PaymentStore; gateway: AnbarrClient; now?: () => Date },
): Promise<PaymentRecord> {
  const now = deps.now ?? (() => new Date());
  const rail = railFor(input.method);
  if (!rail) throw new PaymentRequestError('Choose Orange Money or Afrimoney.', 400, 'INVALID_METHOD');
  const phone = toSierraLeoneE164(input.phone);
  if (!phone) {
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
  if (current && !isFinalPaymentState(current.status) && current.method === input.method && current.phone === phone) {
    return current;
  }
  const attempt = (current?.attempt ?? 0) + 1;
  if (attempt > MAX_ATTEMPTS) {
    throw new PaymentRequestError(
      'Too many payment attempts for this order. Choose Pay on Delivery or contact support.',
      429,
      'TOO_MANY_ATTEMPTS',
    );
  }
  // A different phone or network while an attempt is still open. A prompt already sent to
  // a phone cannot be withdrawn, so the buyer must finish or let it expire first; anything
  // else could take the money twice.
  if (current && !isFinalPaymentState(current.status)) {
    if (current.status === 'processing') throw promptStillOpen(current);
    await deps.gateway.cancelCheckout(current.checkoutId).catch(() => undefined);
    await deps.store.update(current.checkoutId, { status: 'cancelled', updatedAt: now().toISOString() });
  }

  const amountMinor = toMinorUnits(input.totalSLE);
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
    method: input.method as PaymentRecord['method'],
    phone,
    amountMinor,
    status: 'awaiting_payment',
    payerInstruction: null,
    failureReason: null,
    updatedAt: now().toISOString(),
  };
  await deps.store.insert(record);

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
  await deps.store.setOrderPayment(input.orderId, status, input.method);
  return { ...record, ...patch } as PaymentRecord;
}

/**
 * The buyer's screen polls this. When an attempt has waited more than `staleAfterMs`, the
 * gateway is asked directly, so a lost webhook cannot leave the order waiting forever.
 */
export async function refreshPayment(
  orderId: string,
  deps: { store: PaymentStore; gateway: AnbarrClient | null; now?: () => Date; staleAfterMs?: number },
): Promise<{ record: PaymentRecord | null; changed: boolean }> {
  const now = deps.now ?? (() => new Date());
  const record = await deps.store.latest(orderId);
  if (!record || isFinalPaymentState(record.status) || !deps.gateway) return { record, changed: false };
  const age = now().getTime() - new Date(record.updatedAt).getTime();
  if (age < (deps.staleAfterMs ?? 15_000)) return { record, changed: false };
  let checkout: AnbarrCheckout;
  try {
    checkout = await deps.gateway.getCheckout(record.checkoutId);
  } catch {
    return { record, changed: false };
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
    if (!outcome.changed) return { http: 200, result: 'ignored' };
    if (outcome.record.status === 'paid') await deps.onPaid?.(outcome.record);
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

/** The buyer gives up on mobile money for this order and pays the rider in cash instead. */
export async function switchToCash(
  orderId: string,
  deps: { store: PaymentStore; gateway: AnbarrClient | null; now?: () => Date },
): Promise<void> {
  const now = deps.now ?? (() => new Date());
  const current = await deps.store.latest(orderId);
  if (current?.status === 'paid' || current?.status === 'refunded') {
    throw new PaymentRequestError('This order is already paid.', 409, 'ALREADY_PAID');
  }
  if (current && !isFinalPaymentState(current.status)) {
    // An open prompt could still be approved after the switch and take the money as well.
    if (current.status === 'processing') throw promptStillOpen(current);
    if (deps.gateway) {
      try {
        await deps.gateway.cancelCheckout(current.checkoutId);
      } catch (error) {
        if (error instanceof AnbarrPayError && error.status === 409) throw promptStillOpen(current);
        throw error;
      }
    }
    await deps.store.update(current.checkoutId, { status: 'cancelled', updatedAt: now().toISOString() });
  }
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
  };
}

function toRowPatch(patch: Partial<PaymentRecord>): Partial<Row> {
  const row: Partial<Row> = {};
  if (patch.status !== undefined) row.status = patch.status;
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
