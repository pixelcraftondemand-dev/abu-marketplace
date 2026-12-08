/**
 * Anbarr Pay: ABU Marketplace's payment gateway for Orange Money and Afrimoney.
 *
 * Flow: the order is saved as `awaiting_payment`, ABU creates an Anbarr Pay checkout for
 * the order total (merchant API key, idempotent per order and attempt), then starts a
 * mobile-money collection on the buyer's phone. Anbarr Pay answers with an instruction
 * for the buyer (for example "Dial *715*1*12345# and approve"). The outcome arrives as a
 * signed webhook (`checkout.succeeded` / `checkout.failed` / `checkout.expired`), and the
 * buyer's screen also polls, which refreshes from Anbarr Pay if a webhook is late.
 *
 * Configuration (server environment only, never shipped to the browser):
 *   ANBARR_PAY_BASE_URL        https://… Core API (http://localhost allowed for development)
 *   ANBARR_PAY_API_KEY         this marketplace's merchant key (X-API-Key)
 *   ANBARR_PAY_WEBHOOK_SECRET  secret Anbarr Pay signs webhooks with (≥ 32 chars)
 *   ANBARR_PAY_RETURN_URL      optional; where a hosted checkout returns the buyer
 */

import { createHmac, timingSafeEqual } from 'node:crypto';

export type MobileMoneyMethod = 'orange' | 'afrimoney';

export interface AnbarrConfig {
  baseUrl: string;
  apiKey: string;
  webhookSecret: string;
  returnUrl: string;
}

/** Reads the configuration, or explains what is missing. Never throws. */
export function anbarrConfigFromEnv(
  env: Record<string, string | undefined> = process.env,
): { config: AnbarrConfig | null; problem: string | null } {
  const baseUrl = (env.ANBARR_PAY_BASE_URL || '').trim().replace(/\/+$/, '');
  const apiKey = (env.ANBARR_PAY_API_KEY || '').trim();
  const webhookSecret = (env.ANBARR_PAY_WEBHOOK_SECRET || '').trim();
  if (!baseUrl && !apiKey && !webhookSecret) {
    return { config: null, problem: 'Anbarr Pay is not configured (ANBARR_PAY_* not set).' };
  }
  const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(baseUrl);
  if (!/^https:\/\/[^\s/]+/.test(baseUrl) && !local) {
    return { config: null, problem: 'ANBARR_PAY_BASE_URL must be an https URL.' };
  }
  if (apiKey.length < 16) {
    return { config: null, problem: 'ANBARR_PAY_API_KEY is missing or too short.' };
  }
  if (webhookSecret.length < 32) {
    return { config: null, problem: 'ANBARR_PAY_WEBHOOK_SECRET must be at least 32 characters.' };
  }
  const site = (env.PUBLIC_SITE_URL || env.APP_URL || 'https://abumarketplace.shop').trim().replace(/\/+$/, '');
  return {
    config: {
      baseUrl,
      apiKey,
      webhookSecret,
      returnUrl: (env.ANBARR_PAY_RETURN_URL || `${site}/orders`).trim(),
    },
    problem: null,
  };
}

/** Anbarr Pay's rail ids for ABU's payment method names. */
export function railFor(method: string): string | null {
  if (method === 'orange') return 'orange-money';
  if (method === 'afrimoney') return 'afrimoney';
  return null;
}

/**
 * Sierra Leone mobile numbers in E.164 (+232 and 8 digits). Accepts how shoppers type
 * them: "076 123 456", "76123456", "+232 76 123456", "0023276123456".
 */
export function toSierraLeoneE164(raw: string): string | null {
  let digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('00232')) digits = digits.slice(5);
  else if (digits.startsWith('232')) digits = digits.slice(3);
  if (digits.startsWith('0')) digits = digits.slice(1);
  return /^\d{8}$/.test(digits) ? `+232${digits}` : null;
}

/** Leones (two decimals) to minor units, without floating-point drift. */
export function toMinorUnits(amountSLE: number): number {
  return Math.round(Number(amountSLE) * 100);
}

export class AnbarrPayError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** Safe to show the shopper. */
    readonly shopperMessage: string,
  ) {
    super(message);
    this.name = 'AnbarrPayError';
  }
}

/** The checkout fields ABU reads back. */
export interface AnbarrCheckout {
  id: string;
  status: string;
  amount_minor?: number;
  currency?: string;
  payment_code?: string;
  rail?: string | null;
  rail_reference?: string | null;
  payer_instruction?: string | null;
  failure_reason?: string | null;
  metadata?: Record<string, unknown>;
  escrow?: boolean;
  escrow_status?: string | null;
  refunded_minor?: number;
}

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export function createAnbarrClient(config: AnbarrConfig, fetchImpl: FetchLike = fetch, timeoutMs = 20_000) {
  async function call(method: string, path: string, body?: unknown, idempotencyKey?: string): Promise<AnbarrCheckout> {
    const headers: Record<string, string> = {
      'X-API-Key': config.apiKey,
      Accept: 'application/json',
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
    let response: Response;
    try {
      response = await fetchImpl(`${config.baseUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
        redirect: 'error',
      });
    } catch (error) {
      throw new AnbarrPayError(
        `Anbarr Pay unreachable: ${error instanceof Error ? error.message : String(error)}`,
        503,
        'Mobile money is not responding right now. Please try again in a moment.',
      );
    }
    const text = await response.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (!response.ok) {
      const detail = json?.message || json?.error || json?.detail || text.slice(0, 200);
      throw new AnbarrPayError(
        `Anbarr Pay ${method} ${path} answered ${response.status}: ${detail}`,
        response.status >= 500 ? 503 : response.status,
        response.status === 403
          ? 'This payment is over your mobile-money limit. Try a smaller amount or Pay on Delivery.'
          : response.status >= 500
            ? 'Mobile money is not responding right now. Please try again in a moment.'
            : 'The payment could not be started. Check the phone number and try again.',
      );
    }
    if (!json || typeof json.id !== 'string' || typeof json.status !== 'string') {
      throw new AnbarrPayError('Anbarr Pay returned an unexpected response', 502,
        'Mobile money is not responding right now. Please try again in a moment.');
    }
    return json as AnbarrCheckout;
  }

  return {
    createCheckout(input: {
      orderId: string;
      attempt: number;
      amountMinor: number;
      buyerEmail: string;
      buyerPhone: string;
      paymentCode: string;
      escrow?: boolean;
    }): Promise<AnbarrCheckout> {
      return call(
        'POST',
        '/v1/checkouts',
        {
          amount_minor: input.amountMinor,
          currency: 'SLE',
          payment_method: 'mobile_money',
          buyer: { email: input.buyerEmail, phone: input.buyerPhone },
          payment_code: input.paymentCode,
          return_url: config.returnUrl,
          metadata: { order_id: input.orderId, attempt: input.attempt, source: 'abu-marketplace' },
          // DealGuard: the money is held at Anbarr Pay until ABU releases it on delivery.
          escrow: input.escrow ?? true,
        },
        `abu-${input.orderId}-${input.attempt}`,
      );
    },
    payMobileMoney(checkoutId: string, rail: string, phoneE164: string): Promise<AnbarrCheckout> {
      return call('POST', `/v1/checkouts/${encodeURIComponent(checkoutId)}/pay-mobile-money`, {
        rail,
        phone: phoneE164,
      });
    },
    getCheckout(checkoutId: string): Promise<AnbarrCheckout> {
      return call('GET', `/v1/checkouts/${encodeURIComponent(checkoutId)}`);
    },
    cancelCheckout(checkoutId: string): Promise<AnbarrCheckout> {
      return call('POST', `/v1/checkouts/${encodeURIComponent(checkoutId)}/cancel`);
    },
    /** DealGuard: the deal is done, the held money becomes the merchant's. Repeating is harmless. */
    releaseCheckout(checkoutId: string): Promise<AnbarrCheckout> {
      return call('POST', `/v1/checkouts/${encodeURIComponent(checkoutId)}/release`);
    },
    /** Refunds the buyer (all of it when `amountMinor` is omitted). Lifts a DealGuard hold first. */
    refundCheckout(checkoutId: string, amountMinor?: number): Promise<AnbarrCheckout> {
      return call(
        'POST',
        `/v1/checkouts/${encodeURIComponent(checkoutId)}/refund`,
        amountMinor === undefined ? {} : { amount_minor: amountMinor },
      );
    },
  };
}

export type AnbarrClient = ReturnType<typeof createAnbarrClient>;

/**
 * Checks `X-Anbarr-Signature: sha256=<hex HMAC-SHA256(secret, raw body)>`. The raw bytes
 * must be the ones received: re-serialised JSON would not match.
 */
export function verifyAnbarrSignature(rawBody: Buffer | string, header: unknown, secret: string): boolean {
  if (typeof header !== 'string' || !header.startsWith('sha256=')) return false;
  const given = header.slice('sha256='.length).trim();
  if (!/^[0-9a-f]{64}$/i.test(given)) return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
  return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(given.toLowerCase(), 'hex'));
}

export function signAnbarrBody(rawBody: string, secret: string): string {
  return `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;
}

/** ABU's payment status for an Anbarr Pay checkout status. */
export type PaymentState = 'awaiting_payment' | 'processing' | 'paid' | 'failed' | 'expired' | 'cancelled' | 'refunded';

export function paymentStateFor(checkoutStatus: string): PaymentState {
  switch (checkoutStatus) {
    case 'succeeded':
      return 'paid';
    case 'partially_refunded':
      return 'paid';
    case 'refunded':
      return 'refunded';
    case 'failed':
      return 'failed';
    case 'expired':
      return 'expired';
    case 'cancelled':
      return 'cancelled';
    case 'processing':
      return 'processing';
    default:
      return 'awaiting_payment';
  }
}

/** A state the payment can no longer leave by itself (a new attempt starts a new checkout). */
export function isFinalPaymentState(state: string): boolean {
  return ['paid', 'failed', 'expired', 'cancelled', 'refunded'].includes(state);
}

/** What the buyer is told when a collection ends without money. */
export function failureMessage(state: PaymentState, reason?: string | null): string {
  if (state === 'expired') return 'The payment request timed out before it was approved.';
  if (state === 'cancelled') return 'The payment request was cancelled.';
  if (reason && /insufficient|balance/i.test(reason)) return 'The mobile-money wallet did not have enough balance.';
  if (reason && /declin|reject|cancel/i.test(reason)) return 'The payment was declined on the phone.';
  return 'The payment did not go through.';
}
