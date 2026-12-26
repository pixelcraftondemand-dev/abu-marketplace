/**
 * Anbarr Pay (github.com/pixelcraftondemand-dev/anbarr-pay): ABU Marketplace's payment gateway
 * for Anbarr Pay wallets, Orange Money and Afrimoney.
 *
 * Wallet flow: ABU creates a checkout session with DealGuard on. The buyer types the phone number
 * of their Anbarr Pay account on ABU, the payment appears in their Anbarr Pay app, and they
 * approve it there with their PIN: no sign-in and no change of page. Anbarr Pay's own checkout
 * page stays open as the other way; it sends them back to `/order/<id>` on ABU. ABU never sees
 * the buyer's Anbarr Pay sign-in or PIN.
 *
 * Mobile-money flow: the order is saved as `awaiting_payment`; ABU creates an Anbarr Pay checkout session for
 * the order total with DealGuard on (merchant secret key, idempotent per order and attempt), then
 * asks Anbarr Pay to collect it from the buyer's phone. Anbarr Pay answers with what the buyer
 * must do (for example "Dial *715*1*12345# … and approve"). The outcome arrives as a signed
 * webhook (`payment.succeeded`, `payment.failed`, `checkout.session.expired`), and the buyer's
 * screen also polls, which refreshes from Anbarr Pay if a webhook is late.
 *
 * Configuration (server environment only, never shipped to the browser):
 *   ANBARR_PAY_BASE_URL        https://… the Anbarr Pay app (http://localhost allowed for development)
 *   ANBARR_PAY_API_KEY         ABU's secret key from Anbarr Pay (sk_anbarr_…)
 *   ANBARR_PAY_WEBHOOK_SECRET  the key's webhook signing secret (whsec_anbarr_…)
 *   ANBARR_PAY_METHODS         optional; which to offer, for example "anbarr" or
 *                              "anbarr,orange,afrimoney" (all three when not set)
 *   ANBARR_PAY_RETURN_URL      optional; the order page Anbarr Pay returns the buyer to. The
 *                              order id is added to the end (https://…/order → /order/<id>)
 *   ANBARR_PAY_EMBED_ORIGIN    optional; ABU's own origin. Defaults to ABU's site
 *                              (PUBLIC_SITE_URL, else https://www.abumarketplace.shop); "off"
 *                              turns it off. Wallet checkouts are shown inside ABU's checkout in an Anbarr
 *                              Pay frame: the buyer types their number or email, a one-time code
 *                              and their PIN there, and never leaves ABU. It must also be listed
 *                              exactly in the allowed origins of ABU's key on Anbarr Pay.
 */

import { createHmac, timingSafeEqual } from 'node:crypto';

export type MobileMoneyMethod = 'orange' | 'afrimoney';
/** Every way to pay online through Anbarr Pay: its own wallet, or a mobile-money phone. */
export type OnlineMethod = 'anbarr' | MobileMoneyMethod;
export const ONLINE_METHODS: readonly OnlineMethod[] = ['anbarr', 'orange', 'afrimoney'];
/** What checkout offers: Anbarr Pay only. Orange and Afrimoney remain known for older orders. */
export const CHECKOUT_METHODS: readonly OnlineMethod[] = ['anbarr'];

export function isOnlineMethod(method: unknown): method is OnlineMethod {
  return ONLINE_METHODS.includes(method as OnlineMethod);
}

/** What a buyer reads for a payment method. */
export function methodName(method: OnlineMethod): string {
  return method === 'anbarr' ? 'Anbarr Pay' : method === 'orange' ? 'Orange Money' : 'Afrimoney';
}

export interface AnbarrConfig {
  baseUrl: string;
  apiKey: string;
  webhookSecret: string;
  /** The order page on ABU; `/<order id>` is added. */
  returnUrl: string;
  methods: OnlineMethod[];
  /** ABU's origin, for checkouts shown inside ABU's page. Null: Anbarr Pay's page and app only. */
  embedOrigin?: string | null;
}

/**
 * Checkout offers Anbarr Pay only, whatever ANBARR_PAY_METHODS says: it can switch Anbarr Pay off
 * (name no method checkout offers) but never turns Orange Money or Afrimoney on.
 */
function methodsFromEnv(value: string | undefined): OnlineMethod[] {
  const named = String(value || '').toLowerCase().split(/[\s,]+/).filter(isOnlineMethod);
  return CHECKOUT_METHODS.filter((method) => !named.length || named.includes(method));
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
  const named = (env.PUBLIC_SITE_URL || env.APP_URL || '').trim();
  // Buyers come back here from Anbarr Pay's page; a localhost address would strand them.
  const localSite = /\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(named) && env.NODE_ENV === 'production';
  const site = (named && !localSite ? named : 'https://www.abumarketplace.shop').replace(/\/+$/, '');
  return {
    config: {
      baseUrl,
      apiKey,
      webhookSecret,
      returnUrl: (env.ANBARR_PAY_RETURN_URL || `${site}/order`).trim().replace(/\/+$/, ''),
      methods: methodsFromEnv(env.ANBARR_PAY_METHODS),
      embedOrigin: embedOriginFromEnv(env.ANBARR_PAY_EMBED_ORIGIN, env.NODE_ENV, site),
    },
    problem: null,
  };
}

/**
 * ABU's origin for the embedded checkout: https only (http://localhost in development). When the
 * setting is empty, ABU's own site is used, so paying inside ABU is on without extra setup; "off"
 * turns it off. If Anbarr Pay refuses the origin, checkout falls back to Anbarr Pay's own page.
 */
export function embedOriginFromEnv(value: string | undefined, nodeEnv?: string, site?: string): string | null {
  const setting = String(value || '').trim();
  if (setting.toLowerCase() === 'off') return null;
  const raw = setting || String(site || '').trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (url.protocol === 'https:' || (local && url.protocol === 'http:' && nodeEnv !== 'production')) return url.origin;
  } catch {
    // Not an address: leave the embedded checkout off.
  }
  return null;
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

/** The number of an Anbarr Pay account: Sierra Leone as above, or a foreign one typed with its +. */
export function toWalletPhone(raw: string): string | null {
  const compact = String(raw || '').replace(/[\s().-]/g, '');
  const foreign = /^\+\d{8,15}$/.test(compact) && !compact.startsWith('+232');
  return foreign ? compact : toSierraLeoneE164(raw);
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
    /** Anbarr Pay's JSON answer, when it sent one. */
    readonly body: any = null,
  ) {
    super(message);
    this.name = 'AnbarrPayError';
  }
}

/** The checkout fields ABU reads back (ABU's own shape; mapped from Anbarr Pay's session). */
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
  /** The buyer turned the request down in their app; the checkout itself is still open. */
  approval_declined?: boolean;
  /** Anbarr Pay's page for this checkout that ABU may show in a frame (given only on creation). */
  embed_url?: string | null;
}

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/** Anbarr Pay's checkout session (amounts in Leones) and its latest mobile-money attempt. */
interface AnbarrSession {
  id: string;
  status: string;
  amount?: number;
  refundedAmount?: number;
  metadata?: Record<string, unknown>;
  escrow?: boolean;
  escrowStatus?: string | null;
  approvalDeclined?: boolean;
}
interface AnbarrMobileMoney {
  status: string;
  network?: string;
  payerInstruction?: string | null;
  failureReason?: string | null;
}

/**
 * One status for ABU from Anbarr Pay's session plus its latest phone attempt:
 * open + prompt waiting → processing; open + prompt failed → failed (ABU may retry);
 * paid → succeeded (partially_refunded once some was refunded); refunded; expired.
 */
export function checkoutFromSession(session: AnbarrSession, mobileMoney?: AnbarrMobileMoney | null): AnbarrCheckout {
  const amountMinor = toMinorUnits(Number(session.amount ?? 0));
  const refundedMinor = toMinorUnits(Number(session.refundedAmount ?? 0));
  let status: string;
  switch (session.status) {
    case 'paid':
      status = refundedMinor > 0 ? 'partially_refunded' : 'succeeded';
      break;
    case 'refunded':
      status = 'refunded';
      break;
    case 'expired':
      status = 'expired';
      break;
    default:
      status = mobileMoney?.status === 'processing' ? 'processing'
        : mobileMoney?.status === 'failed' ? 'failed'
          : 'created';
  }
  return {
    id: session.id,
    status,
    amount_minor: amountMinor,
    currency: 'SLE',
    rail: mobileMoney?.network ?? null,
    payer_instruction: mobileMoney?.status === 'processing' ? mobileMoney.payerInstruction ?? null : null,
    failure_reason: status === 'failed' ? mobileMoney?.failureReason ?? null : null,
    metadata: session.metadata,
    escrow: Boolean(session.escrow),
    escrow_status: session.escrowStatus ?? null,
    refunded_minor: refundedMinor,
    approval_declined: session.status === 'open' && Boolean(session.approvalDeclined),
  };
}

const NOT_RESPONDING = 'Anbarr Pay is not responding right now. Please try again in a moment.';

/** What the shopper reads when Anbarr Pay turns a request down. */
function shopperWords(status: number, detail: string): string {
  // ABU as a whole is asking too often. It says nothing about this shopper or this amount.
  if (status === 429) return 'Anbarr Pay is busy right now. Please try again in a minute.';
  if (status >= 500) return NOT_RESPONDING;
  if (/limit/i.test(detail)) return 'This payment is over your Anbarr Pay limit. Try a smaller amount or Pay on Delivery.';
  // ABU's own account with Anbarr Pay: nothing a shopper can put right.
  if (status === 401 || status === 403) {
    return 'Anbarr Pay is not available on ABU right now. Try again later, or choose Pay on Delivery.';
  }
  if (status === 409) return detail || 'This payment is already in progress.';
  return 'The payment could not be started. Check the phone number and try again.';
}

export function createAnbarrClient(config: AnbarrConfig, fetchImpl: FetchLike = fetch, timeoutMs = 20_000) {
  async function send(method: string, path: string, body?: unknown, idempotencyKey?: string): Promise<any> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${config.apiKey}`,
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
        NOT_RESPONDING,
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
      const detail = String(json?.error || json?.message || text.slice(0, 200));
      throw new AnbarrPayError(
        `Anbarr Pay ${method} ${path} answered ${response.status}: ${detail}`,
        response.status >= 500 ? 503 : response.status,
        shopperWords(response.status, detail),
        json,
      );
    }
    return json;
  }
  /** A request answered with a checkout session. */
  async function call(method: string, path: string, body?: unknown, idempotencyKey?: string): Promise<any> {
    const json = await send(method, path, body, idempotencyKey);
    if (!json || typeof json !== 'object' || !json.session || typeof json.session.id !== 'string') {
      throw new AnbarrPayError('Anbarr Pay returned an unexpected response', 502, NOT_RESPONDING);
    }
    return json;
  }
  const session = (json: any) => checkoutFromSession(json.session, json.mobileMoney ?? null);
  const payoutOf = (json: any): AnbarrPayout => {
    const payout = toAnbarrPayout(json?.payout);
    if (!payout) throw new AnbarrPayError('Anbarr Pay returned an unexpected payout response', 502, NOT_RESPONDING);
    return payout;
  };
  const walletLinkOf = (json: any): AnbarrWalletLink => {
    const link = toAnbarrWalletLink(json?.walletLink);
    if (!link) throw new AnbarrPayError('Anbarr Pay returned an unexpected wallet link response', 502, NOT_RESPONDING);
    return link;
  };
  const sessionPath = (id: string) => `/api/v1/checkout/sessions/${encodeURIComponent(id)}`;

  return {
    /** Anbarr Pay's own page for a checkout, where the buyer pays from their wallet. */
    checkoutPage(checkoutId: string): string {
      return `${config.baseUrl}/?mode=gateway&session=${encodeURIComponent(checkoutId)}`;
    },
    /** ABU's origin when checkouts are shown inside ABU's page, otherwise null. */
    embedOrigin(): string | null {
      return config.embedOrigin ?? null;
    },
    /** Anbarr Pay itself: on a phone with the app installed this address opens the app. */
    appLink(): string {
      return `${config.baseUrl}/`;
    },
    /**
     * Shows an open checkout in the app of the Anbarr Pay account with this phone number. The
     * answer is the same whether or not the number has an account, so nobody can look one up.
     */
    async requestApproval(checkoutId: string, phoneE164: string): Promise<void> {
      try {
        await send('POST', `${sessionPath(checkoutId)}/request-approval`, { phone: phoneE164 });
      } catch (error) {
        // An Anbarr Pay without the shop's own route yet has the same one for its checkout page.
        if (!(error instanceof AnbarrPayError) || error.status !== 404) throw error;
        await send('POST', `/api/gateway/sessions/${encodeURIComponent(checkoutId)}/request-approval`, { phone: phoneE164 });
      }
    },
    async createCheckout(input: {
      orderId: string;
      attempt: number;
      amountMinor: number;
      buyerEmail: string;
      buyerPhone: string;
      paymentCode: string;
      escrow?: boolean;
    }): Promise<AnbarrCheckout> {
      const orderPage = `${config.returnUrl}/${encodeURIComponent(input.orderId)}`;
      const body = {
        amount: input.amountMinor / 100,
        title: `ABU Marketplace order ${input.paymentCode}`.slice(0, 100),
        reference: input.orderId.slice(0, 64),
        customerEmail: input.buyerEmail || undefined,
        metadata: { order_id: input.orderId, attempt: String(input.attempt), source: 'abu-marketplace' },
        successUrl: orderPage,
        cancelUrl: orderPage,
        // Long enough for the buyer to approve; ABU expires it itself when switching.
        expiresInMinutes: 60,
        // DealGuard: the money is held at Anbarr Pay until ABU releases it on delivery.
        escrow: input.escrow ?? true,
      };
      const idempotencyKey = `abu-${input.orderId}-${input.attempt}`;
      if (!config.embedOrigin) return session(await call('POST', '/api/v1/checkout/sessions', body, idempotencyKey));
      let json: any;
      try {
        json = await call('POST', '/api/v1/checkout/sessions', { ...body, embedOrigin: config.embedOrigin }, `${idempotencyKey}-embed`);
      } catch (error) {
        // Anbarr Pay does not know embedded checkout yet, or ABU's origin is not on its key:
        // pay the way it worked before rather than not at all.
        if (!(error instanceof AnbarrPayError) || error.status !== 400 || !/embedOrigin/i.test(error.message)) throw error;
        console.warn('[anbarr] embedded checkout refused, using Anbarr Pay\'s page instead:', error.message);
        return session(await call('POST', '/api/v1/checkout/sessions', body, idempotencyKey));
      }
      const checkout = session(json);
      const embedUrl = typeof json.embedUrl === 'string' ? json.embedUrl : '';
      // Only Anbarr Pay's own embed page for this checkout, never an address from elsewhere.
      checkout.embed_url =
        embedUrl === `${config.baseUrl}/embed/checkout/${encodeURIComponent(checkout.id)}` ? embedUrl : null;
      return checkout;
    },
    async payMobileMoney(checkoutId: string, rail: string, phoneE164: string): Promise<AnbarrCheckout> {
      return session(await call(
        'POST',
        `${sessionPath(checkoutId)}/pay-mobile-money`,
        { network: rail === 'orange-money' ? 'orange' : 'africell', phone: phoneE164 },
        `abu-pay-${checkoutId}-${phoneE164.replace(/\D/g, '')}`,
      ));
    },
    async getCheckout(checkoutId: string): Promise<AnbarrCheckout> {
      return session(await call('GET', sessionPath(checkoutId)));
    },
    async cancelCheckout(checkoutId: string): Promise<AnbarrCheckout> {
      return session(await call('POST', `${sessionPath(checkoutId)}/expire`, {}, `abu-expire-${checkoutId}`));
    },
    /** DealGuard: the deal is done, the held money becomes the merchant's. Repeating is harmless. */
    async releaseCheckout(checkoutId: string): Promise<AnbarrCheckout> {
      return session(await call('POST', `${sessionPath(checkoutId)}/release`, {}, `abu-release-${checkoutId}`));
    },
    /**
     * Refunds the buyer from the DealGuard hold: back to the wallet or the phone that paid.
     * `totalMinor` is what the buyer will have had back altogether, this refund included. It names
     * the request, so a retry after a lost answer is replayed and never paid twice, while a second
     * refund of the same size still goes through.
     */
    async refundCheckout(checkoutId: string, amountMinor: number, totalMinor: number): Promise<AnbarrCheckout> {
      const out = await call(
        'POST',
        '/api/v1/refunds',
        { sessionId: checkoutId, amount: amountMinor / 100, reason: 'ABU Marketplace refund' },
        `abu-refund-${checkoutId}-to-${totalMinor}`,
      );
      return session(out);
    },
    /**
     * Pays a seller's withdrawal from ABU's own Anbarr Pay balance (POST /api/v1/payouts). The
     * withdrawal id is both the Idempotency-Key and the reference, so a retry after a lost answer
     * returns the same payout and Anbarr Pay refuses a second payout for the same withdrawal.
     */
    async createPayout(input: PayoutInput): Promise<AnbarrPayout> {
      if (input.destination === 'anbarr' && !input.walletLinkId) {
        throw new AnbarrPayError('An Anbarr Pay wallet payout needs the seller\'s approved wallet link.', 400, NOT_RESPONDING);
      }
      // A wallet is paid only through the link its holder approved in the Anbarr Pay app.
      const destination = input.destination === 'anbarr'
        ? { type: 'anbarr_wallet', linkId: input.walletLinkId }
        : { type: 'mobile_money', phone: input.account, network: input.destination === 'orange' ? 'orange' : 'africell' };
      return payoutOf(await send(
        'POST',
        '/api/v1/payouts',
        {
          amount: input.amountSLE,
          destination,
          feeBearer: input.feeBearer,
          reference: input.withdrawalId.slice(0, 64),
          description: 'ABU Marketplace seller earnings',
          recipientName: input.accountName ? input.accountName.slice(0, 80) : undefined,
          metadata: { withdrawal_id: input.withdrawalId, source: 'abu-marketplace' },
        },
        `abu-withdrawal-${input.withdrawalId}`,
      ));
    },
    /**
     * Asks the Anbarr Pay account with this phone, email or @handle to approve, in its app, that
     * ABU may pay it. The answer is the same whether or not an account matched.
     */
    async createWalletLink(account: string, reference: string): Promise<AnbarrWalletLink> {
      return walletLinkOf(await send('POST', '/api/v1/wallet-links', { account, reference: reference.slice(0, 64) }));
    },
    async getWalletLink(linkId: string): Promise<AnbarrWalletLink> {
      return walletLinkOf(await send('GET', `/api/v1/wallet-links/${encodeURIComponent(linkId)}`));
    },
    async revokeWalletLink(linkId: string): Promise<AnbarrWalletLink> {
      return walletLinkOf(await send('DELETE', `/api/v1/wallet-links/${encodeURIComponent(linkId)}`));
    },
    async getPayout(payoutId: string): Promise<AnbarrPayout> {
      return payoutOf(await send('GET', `/api/v1/payouts/${encodeURIComponent(payoutId)}`));
    },
    /** The payout Anbarr Pay holds for this withdrawal, if any; the newest first. */
    async findPayoutByReference(reference: string): Promise<AnbarrPayout | null> {
      const json = await send('GET', `/api/v1/payouts?reference=${encodeURIComponent(reference.slice(0, 64))}&limit=10`);
      const list: AnbarrPayout[] = (Array.isArray(json?.payouts) ? json.payouts : [])
        .map(toAnbarrPayout)
        .filter((p: AnbarrPayout | null): p is AnbarrPayout => Boolean(p));
      return list.find((p) => p.status !== 'failed') || list[0] || null;
    },
  };
}

export interface PayoutInput {
  withdrawalId: string;
  amountSLE: number;
  destination: 'anbarr' | 'orange' | 'afrimoney';
  account: string;
  accountName?: string;
  /** For an Anbarr Pay wallet: the link the seller approved in the app. Required there. */
  walletLinkId?: string;
  /** Who pays the 1% mobile-money cash-out fee: ABU ('merchant') or the seller ('recipient'). */
  feeBearer: 'merchant' | 'recipient';
}

/** A seller's link to one Anbarr Pay account, approved by its holder in the app. */
export interface AnbarrWalletLink {
  id: string;
  status: 'pending' | 'approved' | 'declined' | 'expired' | 'revoked';
  reference: string | null;
  /** Set once approved: the account ABU will pay. */
  handle: string | null;
  name: string | null;
  expiresAt: string | null;
}

export function toAnbarrWalletLink(raw: any): AnbarrWalletLink | null {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string') return null;
  const status = ['pending', 'approved', 'declined', 'expired', 'revoked'].includes(raw.status) ? raw.status : null;
  if (!status) return null;
  const account = raw.account && typeof raw.account === 'object' ? raw.account : null;
  return {
    id: raw.id,
    status,
    reference: typeof raw.reference === 'string' ? raw.reference : null,
    handle: account && typeof account.handle === 'string' ? account.handle : null,
    name: account && typeof account.name === 'string' ? account.name : null,
    expiresAt: typeof raw.expiresAt === 'string' ? raw.expiresAt : null,
  };
}

/** The payout fields ABU reads back from Anbarr Pay. Amounts in Leones. */
export interface AnbarrPayout {
  id: string;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  amount: number;
  fee: number;
  debit: number;
  reference: string | null;
  failureReason: string | null;
  metadata: Record<string, unknown> | null;
}

export function toAnbarrPayout(raw: any): AnbarrPayout | null {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string') return null;
  const status = ['pending', 'processing', 'completed', 'failed'].includes(raw.status) ? raw.status : null;
  if (!status) return null;
  return {
    id: raw.id,
    status,
    amount: Number(raw.amount) || 0,
    fee: Number(raw.fee) || 0,
    debit: Number(raw.debit) || 0,
    reference: typeof raw.reference === 'string' ? raw.reference : null,
    failureReason: typeof raw.failureReason === 'string' ? raw.failureReason : null,
    metadata: raw.metadata && typeof raw.metadata === 'object' ? raw.metadata : null,
  };
}

/**
 * A signed `payout.completed` / `payout.failed` event from Anbarr Pay, or null for any other
 * event. `data` is the payout as GET /api/v1/payouts/:id returns it.
 */
export function payoutFromEvent(body: unknown): AnbarrPayout | null {
  const e = body as { type?: unknown; data?: unknown } | null;
  if (!e || (e.type !== 'payout.completed' && e.type !== 'payout.failed')) return null;
  return toAnbarrPayout(e.data);
}

export type AnbarrClient = ReturnType<typeof createAnbarrClient>;

const TOLERANCE_SECONDS = 300;

/**
 * Checks `X-Anbarr-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>`,
 * at most five minutes old. The raw bytes must be the ones received: re-serialised JSON would
 * not match.
 */
export function verifyAnbarrSignature(
  rawBody: Buffer | string,
  header: unknown,
  secret: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): boolean {
  if (typeof header !== 'string') return false;
  const parts = Object.fromEntries(header.split(',').map((p) => {
    const [k, ...v] = p.trim().split('=');
    return [k, v.join('=')];
  }));
  const t = Number(parts.t);
  const v1 = String(parts.v1 || '');
  if (!Number.isFinite(t) || !/^[0-9a-f]{64}$/i.test(v1)) return false;
  if (Math.abs(nowSeconds - t) > TOLERANCE_SECONDS) return false;
  const expected = createHmac('sha256', secret).update(`${t}.`).update(rawBody).digest('hex');
  return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(v1.toLowerCase(), 'hex'));
}

export function signAnbarrBody(rawBody: string, secret: string, nowSeconds: number = Math.floor(Date.now() / 1000)): string {
  return `t=${nowSeconds},v1=${createHmac('sha256', secret).update(`${nowSeconds}.${rawBody}`).digest('hex')}`;
}

/**
 * Anbarr Pay's merchant event (`{id, type, data}`) as the event ABU's payment logic reads
 * (`{id, type, data: {checkout_id, status, amount_minor, metadata, failure_reason}}`).
 * Events ABU does not act on (created, refunded, released, refund payouts) come back as null.
 */
export function normalizeAnbarrEvent(body: unknown): { id: string; type: string; data: Record<string, unknown> } | null | 'malformed' {
  const e = body as { id?: unknown; type?: unknown; data?: Record<string, unknown> } | null;
  if (!e || typeof e.id !== 'string' || typeof e.type !== 'string' || !e.data || typeof e.data !== 'object') {
    return 'malformed';
  }
  const status = e.type === 'payment.succeeded' ? 'succeeded'
    : e.type === 'payment.failed' ? 'failed'
      : e.type === 'checkout.session.expired' ? 'expired'
        : null;
  if (!status) return null;
  const d = e.data;
  return {
    id: e.id,
    type: `checkout.${status}`,
    data: {
      checkout_id: d.sessionId,
      status,
      amount_minor: typeof d.amount === 'number' ? toMinorUnits(d.amount) : undefined,
      metadata: d.metadata ?? undefined,
      failure_reason: typeof d.reason === 'string' ? d.reason : null,
    },
  };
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
  if (reason && /insufficient|balance/i.test(reason)) return 'The wallet did not have enough balance.';
  if (reason && /declin|reject|cancel/i.test(reason)) return 'The payment was turned down on the phone.';
  return 'The payment did not go through.';
}
