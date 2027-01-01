import { Product, LocationNode, Order, MobileMoneyProvider, OrderPaymentView, PaymentMethod, CartItem, VendorStore, BlueCollarService, ServiceJob } from '../types';
import { SITE_CONTACT } from '../lib/contact';
import { wantsToSell } from '../lib/sellIntent';
import type { DeletionBlocker } from '../lib/accountDeletion';
import type { StoreDeletionBlocker } from '../lib/storeDeletion';
import type { RunKey } from '../lib/riderRuns';
import type { CountryCode, CurrencyCode, ExchangeRates } from '../lib/westAfrica';
import { bulkQuery, type BulkAction, type BulkOrderFilter, type BulkOrderPage, type BulkSummary } from '../lib/bulkOrders';

type ClerkTokenOptions = { skipCache?: boolean };

let clerkTokenProvider: ((options?: ClerkTokenOptions) => Promise<string | null>) | null = null;

export function setClerkTokenProvider(provider: ((options?: ClerkTokenOptions) => Promise<string | null>) | null) {
  clerkTokenProvider = provider;
}

async function authHeaders(required = false, options?: ClerkTokenOptions): Promise<Record<string, string>> {
  let token = await clerkTokenProvider?.(options);
  // A session that is still being established hands back no token at all. Asking once more,
  // bypassing the cache, lets the submission go through instead of failing unauthenticated.
  if (!token && required && !options?.skipCache) {
    token = (await clerkTokenProvider?.({ skipCache: true })) ?? null;
  }
  // Carries the 401 so callers report a session problem instead of an outage.
  if (required && !token) throw new ApiError('Please sign in to continue', 401);
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/**
 * Calls an authenticated endpoint and retries once with a freshly minted Clerk token
 * when the server rejects the cached one. A session refreshed in another tab, or a token
 * that was still being minted when the call started, lands here as a 401 that the retry
 * fixes instead of surfacing "please sign in again" to a signed-in visitor.
 */
/** What the ABU assistant answers: its words plus live cards to show under them. */
export interface AssistantReply {
  reply: string;
  action?: { type: string; label: string; payload?: string };
  products?: Product[];
  artisans?: BlueCollarService[];
  orders?: { trackingNumber: string; status: string; total: number; currency: string }[];
}

async function authFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = { ...(init.headers as Record<string, string> | undefined), ...await authHeaders(true) };
  const res = await fetch(path, { ...init, headers });
  if (res.status !== 401) return res;

  let freshToken: string | null = null;
  try {
    freshToken = (await clerkTokenProvider?.({ skipCache: true })) ?? null;
  } catch {
    freshToken = null;
  }
  if (!freshToken) {
    // If we can't get a fresh token, return the original response
    // but let the caller handle it rather than surfacing sign-in immediately.
    // The caller (e.g., getCurrentUser) can check res.ok and provide a better UX.
    return res;
  }
  return fetch(path, { ...init, headers: { ...headers, Authorization: `Bearer ${freshToken}` } });
}

/** Admins get the full readiness report; everyone else only learns that the site is up. */
export async function fetchHealth(): Promise<Response> {
  const headers = await authHeaders().catch(() => ({}));
  return fetch('/api/health', { headers: { Accept: 'application/json', ...headers }, cache: 'no-store' });
}

/** A logo upload that stalls for this long is treated as a dropped connection and retried once. */
const STORE_LOGO_UPLOAD_TIMEOUT_MS = 45_000;

/**
 * How long checkout waits for the buyer's sign-in token. Clerk usually has one ready at
 * once, but every minute or so it mints a fresh one over the network, which can take
 * several seconds on a slow phone connection. The server refuses an order without a token,
 * so sending one early only fails; past this long the buyer is told to try again instead
 * of watching "Placing Order..." forever.
 */
const ORDER_TOKEN_TIMEOUT_MS = 15_000;
/** A token request that has not answered in this long is given up on. */
const OPTIONAL_TOKEN_TIMEOUT_MS = 3_000;

/** A checkout request that never answers is reported, not left spinning forever. */
const ORDER_REQUEST_TIMEOUT_MS = 30_000;

/** The session token if one comes quickly, for calls that also work without one. */
async function optionalAuthHeaders(): Promise<Record<string, string>> {
  try {
    const token = await Promise.race<string | null>([
      Promise.resolve(clerkTokenProvider?.() ?? null),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), OPTIONAL_TOKEN_TIMEOUT_MS)),
    ]);
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    // A rider on the road has no session; the call goes out without one.
    return {};
  }
}

/** The buyer's session token for an order, waiting up to ORDER_TOKEN_TIMEOUT_MS for it. */
async function orderToken(fresh = false): Promise<string | null> {
  try {
    return await Promise.race<string | null>([
      Promise.resolve(clerkTokenProvider?.(fresh ? { skipCache: true } : undefined) ?? null),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), ORDER_TOKEN_TIMEOUT_MS)),
    ]);
  } catch {
    return null;
  }
}

/**
 * An API failure that keeps the HTTP status, so callers can tell auth problems apart from
 * outages. `code` is the server's short reason when it supplies one (`token-expired`,
 * `secret-missing`, `azp-mismatch`, …); it never contains key material.
 */
export class ApiError extends Error {
  status: number;
  code: string | null;
  constructor(message: string, status: number, code: string | null = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function throwApiError(res: Response, fallback: string): Promise<never> {
  const text = await res.text();
  let message = fallback;
  let code: string | null = null;
  if (text) {
    try {
      const payload = JSON.parse(text);
      if (typeof payload.error === 'string') message = payload.error;
      if (typeof payload.code === 'string') code = payload.code;
    } catch {
      message = text;
    }
  }
  throw new ApiError(message, res.status, code);
}

/** What the API says after a booking request reached the artisan. */
export interface BookingResult {
  /** The saved booking; null only when the shop runs without a database. */
  bookingId: string | null;
  serviceId: string;
  providerName: string;
  providerPhone: string;
  delivery: { inbox: boolean; email: 'sent' | 'logged' | 'failed' | 'none' };
}

export type ReviewStatus = 'pending' | 'approved' | 'rejected';

export interface StoreSubmission {
  id: string;
  kind: 'store' | 'product' | 'service';
  /** The full Product/BlueCollarService saved for a listing submission. */
  payload: Product | BlueCollarService | null;
  owner_id: string | null;
  owner_email: string;
  owner_name: string | null;
  name: string;
  slug: string;
  tagline: string | null;
  description: string | null;
  location_hub: string | null;
  province: string | null;
  street_address: string | null;
  phone: string;
  payout_provider: string | null;
  payout_phone: string | null;
  logo: string | null;
  status: ReviewStatus;
  review_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_store_id: string | null;
  created_at: string;
  updated_at: string;
}

/** A live catalog item the merchant manages from their own dashboard. */
export interface MerchantProduct {
  id: string;
  title: string;
  category: string;
  priceSLE: number;
  stockCount: number;
  isActive: boolean;
  image: string;
  description: string;
  createdAt: string | null;
}

/** The merchant's editable store profile, mirrored from the approved application. */
export interface MerchantStoreProfile {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  description: string;
  locationHub: string;
  province: string;
  streetAddress: string;
  phone: string;
  payoutProvider: string;
  payoutPhone: string;
  logo: string;
  status: string;
  reviewNote: string | null;
  reviewedAt: string | null;
  /** Where the store trades; its prices are in this country's currency. */
  country?: CountryCode;
}

export type FulfillmentStatus =
  | 'placed'
  | 'packed'
  | 'dispatched'
  | 'delivered'
  | 'cancelled'
  /** An exception on an active parcel: the courier could not hand it over. */
  | 'failed';

/** One timestamped step in a parcel's journey. */
export interface TrackingMilestone {
  status: FulfillmentStatus;
  label: string;
  at: string | null;
  message: string | null;
  actorRole: string | null;
  storeName: string | null;
}

export interface TrackingTimeline {
  status: FulfillmentStatus;
  completed: Array<'placed' | 'packed' | 'dispatched' | 'delivered'>;
  next: { status: string; action: string; description: string } | null;
  milestones: TrackingMilestone[];
  /** The destination's promised delivery window, once the parcel is on its way. */
  eta: { from: string; to: string } | null;
  updatedAt: string | null;
}

/** The operations center as the server describes it (admin only). */
export interface OpsOverview {
  lastCheckAt: string | null;
  schedule: string;
  totals: { openAlerts: number; urgent: number; blockedNow: number; refused24h: number };
  units: Array<{ id: string; name: string; watches: string; openAlerts: number; seen24h: number }>;
  activity: Array<{ label: string; count: number }>;
  alerts: Array<{
    id: string;
    unitName: string;
    severity: 'low' | 'medium' | 'high' | 'critical';
    title: string;
    detail: string;
    advice: string;
    subject: string;
    status: 'open' | 'closed';
    hits: number;
    first_at: string;
    last_at: string;
    closed_at: string | null;
    closed_by: string | null;
    note: string | null;
  }>;
  blocks: Array<{ ip: string; reason: string; until: string; created_by: string; created_at: string }>;
  actions: Array<{ admin: string; action: string; target: string | null; detail: string; created_at: string }>;
}

export interface MerchantSaleRow {
  orderId: string;
  trackingNumber: string;
  /** This store's own progress on the order. */
  status: FulfillmentStatus;
  recipientName: string;
  itemsSummary: string;
  quantity: number;
  totalSLE: number;
  createdAt: string;
  /** Delivery and payment details, present in the seller's inbox. */
  phone?: string;
  streetAddress?: string;
  destinationName?: string;
  paymentMethod?: string;
  awaitingPayment?: boolean;
  /** Where the whole order stands: a reported or cancelled one cannot be moved on. */
  orderStatus?: string;
  /** DealGuard is holding the buyer's payment until delivery. */
  paymentHeld?: boolean;
  /** How many characters the buyer's delivery key has: 6, or 5 for an older order. */
  keyLength?: number;
  riderPhone?: string;
  /** Opens this delivery on the rider's phone, while there is one to make. */
  riderCode?: string;
  /** The same milestone list the buyer's tracker shows. */
  timeline: TrackingTimeline;
}

export interface MerchantSalesSummary {
  revenueSLE: number;
  unitsSold: number;
  orderCount: number;
  revenueLast30SLE: number;
  unitsLast30: number;
  ordersLast30: number;
  recentOrders: MerchantSaleRow[];
  /** Every order still waiting to be handed to a carrier (dashboard shows up to 50). */
  awaitingDispatch: MerchantSaleRow[];
  awaitingDispatchCount: number;
}

/** Seller wallet (server/sellerWallet.ts). */
export type WithdrawalDestination = 'anbarr' | 'orange' | 'afrimoney';
export interface SellerWithdrawal {
  id: string;
  ownerId: string;
  amountSLE: number;
  destination: WithdrawalDestination;
  account: string;
  accountName: string;
  /** sending: Anbarr Pay is sending it; failed: Anbarr Pay could not, and the money is back. */
  status: 'pending' | 'sending' | 'paid' | 'failed' | 'rejected';
  reference: string;
  note: string;
  createdAt: string;
  decidedAt: string | null;
  /** Anbarr Pay's payout id, once ABU asked Anbarr Pay to send it. */
  payoutId?: string;
  payoutFeeSLE?: number;
  failureReason?: string;
  /** Set when ABU asked Anbarr Pay to pay it; null for a request paid by hand. */
  payoutRequestedAt?: string | null;
  /** For an Anbarr Pay wallet: the approved link the seller had when they asked. */
  walletLinkId?: string;
  /** Who is asking, for the staff who send the money. */
  sellerName?: string;
}
/** The seller's own Anbarr Pay wallet, connected by approving ABU's request in the Anbarr Pay app. */
export interface SellerAnbarrLink {
  status: 'pending' | 'approved' | 'declined' | 'expired' | 'revoked';
  account: string;
  /** Once approved: the account ABU pays. */
  handle: string;
  name: string;
  requestedAt: string;
}
/** Whether a seller still has to link an Anbarr Pay account before selling on ABU. */
export interface AnbarrRequirement {
  /** Sellers of goods must link an account. */
  required: boolean;
  linked: boolean;
  /** When the listings of a seller without a link hide (ISO), or null when no date is set. */
  hideFrom: string | null;
  hidden: boolean;
  anbarrLink: SellerAnbarrLink | null;
}
export interface SellerWallet {
  availableSLE: number;
  onHoldSLE: number;
  earnedSLE: number;
  pendingSLE: number;
  sendingSLE?: number;
  withdrawnSLE: number;
  minWithdrawalSLE: number;
  /** Requests are paid through Anbarr Pay as soon as they are made. */
  autoPayouts?: boolean;
  anbarrLink?: SellerAnbarrLink | null;
  credits: Array<{ orderId: string; trackingNumber: string; sellerId: string; amountSLE: number; createdAt: string }>;
  withdrawals: SellerWithdrawal[];
}

export interface MerchantOverview {
  /** null until an admin approves the merchant's store application. */
  store: MerchantStoreProfile | null;
  products: MerchantProduct[];
  sales: MerchantSalesSummary;
}

export type MerchantProductInput = Omit<MerchantProduct, 'id' | 'createdAt'>;

/** One row of the admin operations board: an order, its courier and its handover. */
export interface AdminOrderRow {
  id: string;
  trackingNumber: string;
  recipientName: string;
  phone: string;
  destinationId: string;
  destinationName: string;
  orderStatus: string;
  totalSLE: number;
  currency: CurrencyCode;
  /** Where the money is: 'cash' at the door, 'waiting' for the buyer, 'held' by DealGuard, or done. */
  payment: 'cash' | 'waiting' | 'held' | 'paid' | 'refunded';
  riderName: string | null;
  riderPhone: string | null;
  /** Opens the delivery on the rider's phone; empty once the order is closed. */
  riderCode: string;
  deliveryConfirmedBy: string | null;
  createdAt: string;
}

/** One delivery a rider was sent, with everything needed to hand it over. */
export interface RiderRun {
  id: string;
  /** What lets this rider act on the delivery. */
  code: string;
  trackingNumber: string;
  orderStatus: string;
  recipientName: string;
  /** Where it goes. Empty once the delivery is closed. */
  phone: string;
  streetAddress: string;
  landmark: string;
  destinationId: string;
  destinationName: string;
  itemsSummary: string;
  quantity: number;
  currency: CurrencyCode;
  /** Cash to take at the door; null when it is already paid. */
  collectSLE: number | null;
  /** DealGuard holds the payment, so only the buyer's key closes this delivery. */
  needsKey: boolean;
  /** How many characters the buyer's delivery key has: 6, or 5 for an older order. */
  keyLength?: number;
  /** Who the parcel is collected from. */
  sellers: Array<{ name: string; phone: string; place: string }>;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  createdAt: string;
}

/** One GPS fix from a rider's phone. */
export interface RiderPositionPoint {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  timestamp: string;
}

/** The latest courier position plus the trail and rider details for an order. */
export interface RiderLocationSnapshot {
  latest: RiderPositionPoint | null;
  /** Oldest first. */
  history: RiderPositionPoint[];
  riderName: string | null;
  orderStatus: string;
}

/** A buyer complaint opened against an order, reviewed by ABU support. */
export type DisputeStatus = 'open' | 'resolved' | 'dismissed';

export interface DisputeRow {
  id: string;
  order_id: string;
  opened_by: string;
  opened_by_role: string;
  reason: string;
  status: DisputeStatus;
  resolution: string | null;
  resolved_at: string | null;
  created_at: string;
  /** The order it is about, with what support needs to decide. */
  order: {
    trackingNumber: string;
    kind: string;
    stoodAt: string;
    totalSLE: number;
    refundedSLE: number;
    currency: string;
    paymentMethod: string;
    /** DealGuard still holds the payment, so support can send it either way. */
    held: boolean;
    buyerName: string;
    buyerPhone: string;
    items: Array<{ title: string; quantity: number; amountSLE: number; status: string }>;
    sellers: Array<{ name: string; phone: string; email: string }>;
  } | null;
}

/** Where the money is after an order or job is cancelled. */
export type RefundState = 'none' | 'returned' | 'pending';

/** What the signed-in person booked, and what they were booked for. */
export interface MyBookings {
  bookings: ServiceJob[];
  jobs: ServiceJob[];
  /** They have a service on ABU, so the artisan's side is shown even while it is empty. */
  isArtisan: boolean;
}

/** One step on a booking; `reprice` and `give_up` go out as `price` and `decline`. */
export type BookingStep =
  | { action: 'accept'; price?: number; note?: string }
  | { action: 'price'; price: number; note?: string }
  | { action: 'decline' | 'report'; reason: string }
  | { action: 'start' | 'finish' | 'cancel' | 'confirm' }
  | { action: 'review'; rating: number; comment: string };

/** One published buyer review: stars, comment and date, never the buyer's identity. */
export interface StoreReview {
  rating: number;
  comment: string;
  createdAt: string;
}

/** The paid AI plan shown on the merchant paywall. */
export interface AiProPlan {
  id: string;
  name: string;
  priceSLE: number;
  days: number;
  perks: string[];
}

export interface AiProEntitlement {
  active: boolean;
  plan: string | null;
  activeUntil: string | null;
}

/** Inbox tabs, matching the server's notification categories. */
export type NotificationCategory = 'all' | 'orders' | 'services' | 'payments' | 'system';

/** One row from the signed-in user's notification inbox. */
export interface AppNotification {
  id: string;
  user_id: string;
  type: string;
  title: string;
  body: string;
  link: string | null;
  entity_type: string | null;
  entity_id: string | null;
  read_at: string | null;
  created_at: string;
}

export interface NotificationPage {
  notifications: AppNotification[];
  total: number;
  unreadCount: number;
}

export const api = {
  async getCurrentUser() {
    const res = await authFetch('/api/custom-auth/me');
    if (!res.ok) return throwApiError(res, 'Could not load your account');
    const data = await res.json();
    return { user: data.user, isAdmin: data.isAdmin === true };
  },

  /** The signed-in user's notifications, newest first. */
  async getNotifications(params?: {
    category?: NotificationCategory;
    limit?: number;
    offset?: number;
  }): Promise<NotificationPage> {
    const query = new URLSearchParams();
    if (params?.category && params.category !== 'all') query.set('category', params.category);
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.offset) query.set('offset', String(params.offset));
    const suffix = query.toString() ? `?${query.toString()}` : '';
    const res = await authFetch(`/api/notifications${suffix}`);
    if (!res.ok) return throwApiError(res, 'Could not load your notifications');
    const data = await res.json();
    return {
      notifications: (data.data || []) as AppNotification[],
      total: Number(data.total) || 0,
      unreadCount: Number(data.unreadCount) || 0,
    };
  },

  async getUnreadNotificationCount(): Promise<number> {
    const res = await authFetch('/api/notifications/unread-count');
    if (!res.ok) return throwApiError(res, 'Could not load your notifications');
    const data = await res.json();
    return Number(data.unreadCount) || 0;
  },

  async markNotificationRead(id: string): Promise<void> {
    const res = await authFetch(`/api/notifications/${encodeURIComponent(id)}/read`, {
      method: 'PATCH',
    });
    if (!res.ok) await throwApiError(res, 'Could not mark the notification as read');
  },

  /** Marks every unread notification as read and returns how many changed. */
  async markAllNotificationsRead(): Promise<number> {
    const res = await authFetch('/api/notifications/mark-all-read', { method: 'PATCH' });
    if (!res.ok) return throwApiError(res, 'Could not mark your notifications as read');
    const data = await res.json();
    return Number(data.markedCount) || 0;
  },

  /** Whether to ask this account to allow phone notifications in the ABU app (sellers only, for now). */
  async shouldAskForPhoneAlerts(): Promise<boolean> {
    const res = await authFetch('/api/push/setup');
    if (!res.ok) return false;
    const data = await res.json().catch(() => ({}));
    return data?.ask === true;
  },

  /** Tells the shop that this phone's notifications belong to the signed-in account. */
  async savePushDevice(token: string, platform: 'android' | 'ios'): Promise<void> {
    const res = await authFetch('/api/push/devices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, platform }),
    });
    if (!res.ok) await throwApiError(res, 'Could not turn on notifications');
  },

  /** After sign-out: this phone stops getting the account's notifications. */
  async forgetPushDevice(token: string): Promise<void> {
    await fetch('/api/push/devices', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });
  },

  // 1. Fetch products
  async getProducts(params?: { category?: string; search?: string; flashDeals?: boolean }): Promise<Product[]> {
    try {
      const query = new URLSearchParams();
      if (params?.category && params.category !== 'All') query.set('category', params.category);
      if (params?.search) query.set('search', params.search);
      if (params?.flashDeals) query.set('flashDeals', 'true');

      // index.html preloads exactly `/api/products`, so the unfiltered list asks for that address.
      const search = query.toString();
      const res = await fetch(search ? `/api/products?${search}` : '/api/products');
      // Handle non-JSON error responses from the server
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || 'Failed to fetch products');
      }
      const data = await res.json();
      return data.data;
    } catch (err) {
      console.warn('API error fetching products, using local state:', err);
      return [];
    }
  },

  /** One public listing, for a shared link. Null when it is gone or cannot be reached. */
  async getProduct(id: string): Promise<Product | null> {
    try {
      const res = await fetch(`/api/products/${encodeURIComponent(id)}`);
      if (!res.ok) return null;
      const data = await res.json();
      return (data?.data as Product) ?? null;
    } catch {
      return null;
    }
  },

  /**
   * The visitor's West African country (from their connection, when it is one of the
   * 16), the countries ABU has launched in, and today's exchange rates. Null when the
   * server cannot be reached: the shop then keeps its defaults and shows no estimates.
   */
  async getLocale(): Promise<{
    country: CountryCode | null;
    launched?: CountryCode[];
    rates: ExchangeRates;
    ratesAsOf: string;
    ratesSource: 'exchangerate-api' | 'reference';
  } | null> {
    try {
      const res = await fetch('/api/locale');
      if (!res.ok) return null;
      const body = await res.json();
      return body?.data ?? null;
    } catch {
      return null;
    }
  },

  // 3. Fetch Locations
  async getLocations(): Promise<LocationNode[]> {
    try {
      const res = await fetch('/api/locations');
      // Handle non-JSON error responses from the server
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || 'Failed to fetch locations');
      }
      const data = await res.json();
      return data.data;
    } catch (err) {
      console.warn('API error fetching locations:', err);
      return [];
    }
  },

  // 4. Create Order
  async createOrder(orderPayload: {
    items: CartItem[];
    recipientName: string;
    phone: string;
    destinationId: string;
    streetAddress: string;
    landmark?: string;
    /** Optional receipt address; guests may leave it blank. */
    email?: string;
    paymentMethod: MobileMoneyProvider;
    buyerId?: string;
    /** Stable per checkout attempt, so a retried submission cannot duplicate the order. */
    idempotencyKey?: string;
    /** The Anbarr Pay number whose app is asked to approve the payment. */
    paymentPhone?: string;
  }): Promise<Order & { payment?: OrderPaymentView | null }> {
    // Every order belongs to a signed-in buyer, so it waits for the session token rather than
    // going out without one, which the server would refuse.
    const token = await orderToken();
    if (!token) {
      throw new ApiError(
        'We could not confirm that you are signed in. Check your connection and try again. Your cart is kept.',
        401,
        'missing-token',
      );
    }

    // The idempotency key makes a retry after a timeout safe: the same order is returned
    // instead of a second one being created.
    const send = async (bearer: string): Promise<Response> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), ORDER_REQUEST_TIMEOUT_MS);
      try {
        return await fetch('/api/orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bearer}` },
          body: JSON.stringify(orderPayload),
          signal: controller.signal,
        });
      } catch {
        // A dropped connection is retryable: the idempotency key makes the retry safe.
        throw new ApiError(
          'We could not reach the server. Check your connection and try again.',
          0,
          'NETWORK_ERROR',
        );
      } finally {
        clearTimeout(timer);
      }
    };

    let res = await send(token);
    if (res.status === 401) {
      // A token that expired on the way is replaced once by a freshly minted one.
      const fresh = await orderToken(true);
      if (fresh && fresh !== token) res = await send(fresh);
    }

    // The server's message names the real problem (sold out, missing address, storage
    // failure), so the shopper gets something actionable instead of a generic failure.
    if (!res.ok) {
      return throwApiError(res, 'We could not confirm your order. It was not placed. Please try again.');
    }
    const data = await res.json();
    if (!data?.data?.id) {
      throw new ApiError('The server did not confirm an order. Please try again.', 500, 'BAD_RESPONSE');
    }
    // Mobile-money orders carry the payment that was started for them.
    return data.payment ? { ...data.data, payment: data.payment } : data.data;
  },

  // 4b. Fetch Orders with Better Auth Row-Level Security
  async getOrders(): Promise<Order[]> {
    try {
      const headers = await authHeaders();

      const res = await fetch('/api/orders', { headers });
      // Handle non-JSON error responses from the server
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || 'Failed to fetch orders');
      }
      const data = await res.json();
      return data.data;
    } catch (err) {
      console.warn('API error fetching orders:', err);
      return [];
    }
  },

  // 5. Track Order
  /** Buyer confirms the parcel was handed over. */
  async confirmOrderDelivery(orderId: string): Promise<void> {
    const res = await authFetch(`/api/orders/${encodeURIComponent(orderId)}/confirm-delivery`, {
      method: 'POST',
    });
    if (!res.ok) await throwApiError(res, 'Could not confirm the delivery');
  },

  /** Rider collects a packed parcel, which puts the order on its way. */
  async markRiderPickedUp(orderId: string, code: string): Promise<void> {
    const res = await fetch(`/api/rider/orders/${encodeURIComponent(orderId)}/pickup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    if (!res.ok) await throwApiError(res, 'Could not start this delivery');
  },

  /** Rider hands over an order that is paid in cash. */
  async confirmRiderDelivery(orderId: string, code: string): Promise<void> {
    const res = await fetch(`/api/rider/orders/${encodeURIComponent(orderId)}/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    if (!res.ok) await throwApiError(res, 'Could not confirm the handover');
  },

  /** Buyer: reveal the delivery key that was sent with the payment notification. */
  async getBuyerDeliveryKey(
    orderId: string,
  ): Promise<{ deliveryKey: string; used: boolean; orderStatus: string }> {
    const res = await authFetch(`/api/orders/${encodeURIComponent(orderId)}/delivery-key`);
    if (!res.ok) await throwApiError(res, 'Could not load your delivery key');
    const data = await res.json();
    return data.data;
  },

  /**
   * Confirms a handover with the buyer's 6-character key (5 on older orders). A seller who brings the parcel sends
   * their session; a rider on the road needs none and gives the delivery's own code instead.
   * `complete` is false while another seller's part is still coming.
   */
  async verifyDeliveryKey(
    orderId: string,
    key: string,
    riderCode?: string,
  ): Promise<{ message: string; data: { complete: boolean } }> {
    const optionalHeaders = await optionalAuthHeaders();
    const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/verify-delivery-key`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...optionalHeaders },
      body: JSON.stringify({ key, riderCode }),
    });
    if (!res.ok) await throwApiError(res, 'Could not confirm the delivery key');
    return res.json();
  },

  /** Buyer: open a dispute on an order that went wrong. */
  async reportOrderProblem(orderId: string, reason: string): Promise<void> {
    const res = await authFetch(`/api/orders/${encodeURIComponent(orderId)}/report-problem`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
    if (!res.ok) await throwApiError(res, 'Could not report the problem');
  },

  /**
   * The buyer cancels an order. DealGuard allows it only before a seller starts preparing
   * it; the server's refusal explains why, and a held payment is refunded automatically.
   */
  async cancelOrder(orderId: string): Promise<{ refund: RefundState }> {
    const res = await authFetch(`/api/orders/${encodeURIComponent(orderId)}/cancel`, { method: 'POST' });
    if (!res.ok) await throwApiError(res, 'Could not cancel the order');
    const data = await res.json();
    return { refund: (data?.data?.refund as RefundState) || 'none' };
  },

  /**
   * The buyer takes back their money for a parcel that has not arrived, once the order's
   * `refundOpensAt` has passed. Refused once the delivery key was given.
   */
  async refundUndeliveredOrder(orderId: string): Promise<{ refund: RefundState }> {
    const res = await authFetch(`/api/orders/${encodeURIComponent(orderId)}/refund-undelivered`, { method: 'POST' });
    if (!res.ok) await throwApiError(res, 'Could not request the refund.');
    const data = await res.json();
    return { refund: (data?.data?.refund as RefundState) || 'none' };
  },

  /**
   * Admin: close a dispute. Resolving gives the buyer `refundAmount` back (everything held when
   * it is left out) and pays the seller the rest. Answers with what happened, in words.
   */
  async closeAdminDispute(
    disputeId: string,
    decision: {
      action: 'resolve' | 'dismiss';
      resolution: string;
      refundAmount?: number;
      /** False when buyer and seller settled the money outside ABU. */
      settleInEscrow?: boolean;
    },
  ): Promise<string> {
    const res = await authFetch(`/api/admin/disputes/${encodeURIComponent(disputeId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(decision),
    });
    if (!res.ok) await throwApiError(res, 'Could not close the dispute');
    const data = await res.json();
    return String(data.message || 'Report closed.');
  },

  /** Admin: every buyer dispute, newest first, optionally filtered by status. */
  async getAdminDisputes(status?: DisputeStatus): Promise<DisputeRow[]> {
    const suffix = status ? `?status=${encodeURIComponent(status)}` : '';
    const res = await authFetch(`/api/admin/disputes${suffix}`);
    if (!res.ok) await throwApiError(res, 'Could not load disputes');
    const data = await res.json();
    return (data.data || []) as DisputeRow[];
  },

  /** Buyer: rate a delivered order. The average is what the selling store shows. */
  async rateOrder(orderId: string, rating: number, comment = ''): Promise<void> {
    const res = await authFetch(`/api/orders/${encodeURIComponent(orderId)}/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rating, comment }),
    });
    if (!res.ok) await throwApiError(res, 'Could not save your rating');
  },

  /** Rider: the deliveries they were sent, newest first. A code that does not fit opens nothing. */
  async getRiderRuns(runs: RunKey[]): Promise<RiderRun[]> {
    const res = await fetch('/api/rider/runs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ runs }),
    });
    if (!res.ok) await throwApiError(res, 'Could not load your deliveries');
    const data = await res.json();
    return (data.data || []) as RiderRun[];
  },

  /**
   * Upload the rider's GPS position for one delivery. The delivery's code authorises the
   * write, so this works on the road without a signed-in session. It throws so the rider
   * page can keep the fix and retry on a weak connection.
   */
  async uploadRiderPosition(
    orderId: string,
    code: string,
    latitude: number,
    longitude: number,
    accuracy?: number,
  ): Promise<void> {
    const res = await fetch('/api/rider/positions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId, code, latitude, longitude, accuracy }),
    });
    if (!res.ok) await throwApiError(res, 'Could not upload rider position');
  },

  /** Buyer, vendor or admin: the courier's latest position and recent trail (after `since`, if given). */
  async getRiderLocation(orderId: string, since?: string): Promise<RiderLocationSnapshot> {
    const query = since ? `?since=${encodeURIComponent(since)}` : '';
    const res = await authFetch(`/api/orders/${encodeURIComponent(orderId)}/rider-location${query}`);
    if (!res.ok) await throwApiError(res, 'Could not load the courier map');
    const data = await res.json();
    return data.data as RiderLocationSnapshot;
  },

  /**
   * One order by its tracking number. Its own buyer gets every detail; anyone else who has the
   * number sees only where the parcel is.
   */
  async getOrder(trackingNumber: string): Promise<Order | null> {
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(trackingNumber)}`, {
        headers: await optionalAuthHeaders(),
      });
      // Handle non-JSON error responses from the server
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || 'Order not found');
      }
      const data = await res.json();
      return data.data;
    } catch (err) {
      console.warn('API error tracking order:', err);
      return null;
    }
  },

  // 6. Payments through Anbarr Pay
  /** Which payment methods this deployment can take. Falls back to cash only. */
  async getPaymentOptions(): Promise<{ methods: PaymentMethod[]; embedOrigin?: string | null }> {
    const cashOnly: { methods: PaymentMethod[]; embedOrigin?: string | null } = { methods: ['cash'] };
    try {
      const res = await fetch('/api/payments/options');
      if (!res.ok) return cashOnly;
      const data = await res.json();
      return Array.isArray(data?.data?.methods)
        ? {
            methods: data.data.methods,
            embedOrigin: typeof data.data.embedOrigin === 'string' ? data.data.embedOrigin : null,
          }
        : cashOnly;
    } catch {
      return cashOnly;
    }
  },

  async getOrderPayment(orderId: string): Promise<{ paymentMethod: string; payment: OrderPaymentView | null }> {
    const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/payment`, {
      headers: await authHeaders(true),
    });
    if (!res.ok) return throwApiError(res, 'Could not check the payment.');
    const data = await res.json();
    return data.data;
  },

  /** Pay again online (optionally another method or number), or switch to cash. */
  async retryOrderPayment(
    orderId: string,
    method: MobileMoneyProvider,
    phone?: string,
  ): Promise<{ paymentMethod: string; payment: OrderPaymentView | null }> {
    const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/payment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await authHeaders(true)) },
      body: JSON.stringify({ method, phone }),
    });
    if (!res.ok) return throwApiError(res, 'The payment could not be started. Please try again.');
    const data = await res.json();
    return data.data;
  },

  /**
   * Sends an order's payment to the Anbarr Pay app of the account with this number, where the
   * buyer approves it with their PIN. Nobody signs in to Anbarr Pay on this page.
   */
  async askForApproval(orderId: string, phone: string): Promise<OrderPaymentView> {
    const res = await authFetch(`/api/orders/${encodeURIComponent(orderId)}/payment/approval`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone }),
    });
    if (!res.ok) return throwApiError(res, 'The payment could not be started. Please try again.');
    const data = await res.json();
    return data.data.payment as OrderPaymentView;
  },

  // 7. Vendor Stores API
  async getStores(): Promise<VendorStore[]> {
    try {
      const res = await fetch('/api/stores');
      // Handle non-JSON error responses from the server
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || 'Failed to fetch stores');
      }
      const data = await res.json();
      return data.data;
    } catch (err) {
      console.warn('API error fetching stores:', err);
      return [];
    }
  },

  /** One storefront's profile and its own catalog, resolved by id or slug. */
  async getStore(idOrSlug: string): Promise<{ store: VendorStore; products: Product[] } | null> {
    try {
      const res = await fetch(`/api/stores/${encodeURIComponent(idOrSlug)}`);
      // A store that is not live yet answers 404; the caller keeps its current view.
      if (!res.ok) return null;
      const data = await res.json();
      return data?.data ?? null;
    } catch (err) {
      console.warn('API error fetching store catalog:', err);
      return null;
    }
  },

  /** A store's published buyer reviews, newest first. */
  async getStoreReviews(
    idOrSlug: string,
  ): Promise<{ reviews: StoreReview[]; rating: number; count: number } | null> {
    try {
      const res = await fetch(`/api/stores/${encodeURIComponent(idOrSlug)}/reviews`);
      if (!res.ok) return null;
      const data = await res.json();
      return {
        reviews: (data.data || []) as StoreReview[],
        rating: Number(data.summary?.rating) || 0,
        count: Number(data.summary?.count) || 0,
      };
    } catch (err) {
      console.warn('API error fetching store reviews:', err);
      return null;
    }
  },

  async getProductReviews(
    productId: string,
  ): Promise<{ reviews: StoreReview[]; rating: number; count: number } | null> {
    try {
      const res = await fetch(`/api/products/${encodeURIComponent(productId)}/reviews`);
      if (!res.ok) return null;
      const data = await res.json();
      return {
        reviews: (data.data || []) as StoreReview[],
        rating: Number(data.summary?.rating) || 0,
        count: Number(data.summary?.count) || 0,
      };
    } catch (err) {
      console.warn('API error fetching product reviews:', err);
      return null;
    }
  },

  /**
   * Uploads a store logo and returns its hosted URL. The store form only opens for a
   * signed-in merchant, so this reports on the image and the transfer: the file body is
   * sent with the session token, a dropped or stalled transfer is retried once instead of
   * asking for the file again, and every failure comes back as an upload problem.
   */
  async uploadStoreLogo(file: File): Promise<string> {
    const post = async (): Promise<Response> => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), STORE_LOGO_UPLOAD_TIMEOUT_MS);
      try {
        return await authFetch('/api/stores/logo', {
          method: 'POST',
          headers: {
            'Content-Type': file.type || 'application/octet-stream',
            'X-File-Name': encodeURIComponent(file.name),
          },
          body: file,
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeout);
      }
    };

    let res: Response;
    try {
      res = await post();
    } catch {
      // The bytes are still in hand, so a stalled or dropped transfer costs one retry
      // rather than making the merchant pick the image again.
      res = await post();
    }

    if (!res.ok) return throwApiError(res, 'Could not upload the store logo');
    const data = await res.json().catch(() => null);
    if (!data?.success || typeof data.url !== 'string' || !data.url) {
      throw new ApiError('The image service returned an invalid logo URL', 502);
    }
    return data.url;
  },

  /** Merchant: submit a single item or artisan registration for review. */
  async submitListing(
    kind: 'product' | 'service',
    payload: Partial<Product> | Partial<BlueCollarService>,
  ): Promise<{ submission: StoreSubmission; emailStatus: string }> {
    const endpoint = kind === 'product' ? '/api/products' : '/api/services';
    const res = await authFetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      return throwApiError(res, kind === 'product' ? 'Could not submit the listing' : 'Could not submit the registration');
    }
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Could not submit for review');
    return { submission: data.data as StoreSubmission, emailStatus: data.emailStatus };
  },

  /** Merchant: submit a store for review. Returns the pending application — the store only becomes public once an admin approves it. */
  async submitStoreApplication(storeData: Partial<VendorStore>): Promise<{ submission: StoreSubmission; emailStatus: 'sent' | 'logged' | 'failed' }> {
    const res = await authFetch('/api/stores/submissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(storeData),
    });
    // Handle non-JSON error responses from the server
    if (!res.ok) return throwApiError(res, 'Could not submit your store');
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Could not submit your store');
    return { submission: data.data as StoreSubmission, emailStatus: data.emailStatus };
  },

  /** Merchant: my own applications, for showing pending/rejected status. */
  async getMyStoreApplications(): Promise<StoreSubmission[]> {
    const res = await authFetch('/api/stores/submissions/mine');
    // Handle non-JSON error responses from the server
    if (!res.ok) return throwApiError(res, 'Could not load your applications');
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Could not load your applications');
    return data.data as StoreSubmission[];
  },

  /** Merchant: everything the store dashboard shows — store, catalog and sales. */
  /** Merchant: recent orders for the storefront inbox. */
  async getMerchantOrderInbox(): Promise<MerchantSaleRow[]> {
    const res = await authFetch('/api/merchant/order-inbox');
    if (!res.ok) return throwApiError(res, 'Could not load your orders');
    const data = await res.json();
    return data.data as MerchantSaleRow[];
  },

  async getMerchantOverview(): Promise<MerchantOverview> {
    const res = await authFetch('/api/merchant/overview');
    if (!res.ok) return throwApiError(res, 'Could not load your store dashboard');
    const data = await res.json();
    return data.data as MerchantOverview;
  },

  /** Seller: wallet balance, money DealGuard still holds, earnings and withdrawals. */
  async getSellerWallet(): Promise<SellerWallet> {
    const res = await authFetch('/api/merchant/wallet');
    if (!res.ok) return throwApiError(res, 'Could not load your wallet');
    const data = await res.json();
    return data.data as SellerWallet;
  },

  /**
   * Seller: the wallet as a stream that sends it again whenever money in it moves
   * (server/walletLive.ts). Read it with startLiveFeed (src/lib/walletLive.ts).
   */
  openSellerWalletStream(signal: AbortSignal): Promise<Response> {
    return authFetch('/api/merchant/wallet/stream', {
      headers: { Accept: 'text/event-stream' },
      cache: 'no-store',
      signal,
    });
  },

  /** Seller: ask ABU to move money out of the wallet. */
  async requestSellerWithdrawal(input: {
    amountSLE: number;
    destination: WithdrawalDestination;
    account: string;
    accountName?: string;
  }): Promise<{ message: string; withdrawal: SellerWithdrawal; wallet: SellerWallet }> {
    const res = await authFetch('/api/merchant/wallet/withdrawals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    if (!res.ok) return throwApiError(res, 'Could not send your request');
    const data = await res.json();
    return { message: data.message, ...data.data };
  },

  /** Seller: send a request to their Anbarr Pay app to connect that wallet. */
  async connectSellerAnbarrWallet(account: string): Promise<SellerAnbarrLink> {
    const res = await authFetch('/api/merchant/wallet/anbarr-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ account }),
    });
    if (!res.ok) return throwApiError(res, 'Could not send your request');
    const data = await res.json();
    return data.data.anbarrLink as SellerAnbarrLink;
  },

  /** Seller or applicant: whether an Anbarr Pay account still has to be linked. */
  async getAnbarrRequirement(): Promise<AnbarrRequirement> {
    const res = await authFetch('/api/merchant/anbarr-requirement');
    if (!res.ok) return throwApiError(res, 'Could not reach Anbarr Pay just now. Please try again.');
    const data = await res.json();
    return data.data as AnbarrRequirement;
  },

  /** Seller: stop sending money to the connected Anbarr Pay wallet. */
  async disconnectSellerAnbarrWallet(): Promise<SellerAnbarrLink | null> {
    const res = await authFetch('/api/merchant/wallet/anbarr-link', { method: 'DELETE' });
    if (!res.ok) return throwApiError(res, 'Could not send your request');
    const data = await res.json();
    return (data.data.anbarrLink ?? null) as SellerAnbarrLink | null;
  },

  /** Admin: withdrawal requests, pending by default. */
  async getAdminWithdrawals(status: SellerWithdrawal['status'] = 'pending'): Promise<SellerWithdrawal[]> {
    const res = await authFetch(`/api/admin/withdrawals?status=${status}`);
    if (!res.ok) return throwApiError(res, 'Could not load withdrawals');
    const data = await res.json();
    return data.data as SellerWithdrawal[];
  },

  /** Admin: mark a request sent (with its reference) or turn it down (with a reason). */
  async decideAdminWithdrawal(
    id: string,
    decision: { status: 'paid' | 'rejected'; reference?: string; note?: string },
  ): Promise<SellerWithdrawal> {
    const res = await authFetch(`/api/admin/withdrawals/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(decision),
    });
    if (!res.ok) return throwApiError(res, 'Could not update the withdrawal');
    const data = await res.json();
    return data.data as SellerWithdrawal;
  },

  /** Admin: send a waiting request through Anbarr Pay's payout API now. */
  async sendAdminWithdrawal(id: string): Promise<SellerWithdrawal> {
    const res = await authFetch(`/api/admin/withdrawals/${encodeURIComponent(id)}/send`, { method: 'POST' });
    if (!res.ok) return throwApiError(res, 'Could not send it through Anbarr Pay');
    const data = await res.json();
    return data.data as SellerWithdrawal;
  },

  /** Merchant: save the editable parts of the store profile. */
  async updateMerchantStore(
    patch: Partial<Omit<MerchantStoreProfile, 'id' | 'slug' | 'status' | 'reviewNote' | 'reviewedAt'>>,
  ): Promise<MerchantStoreProfile> {
    const res = await authFetch('/api/merchant/store', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!res.ok) return throwApiError(res, 'Could not save your store');
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Could not save your store');
    return data.data as MerchantStoreProfile;
  },

  /** Merchant: add a product to the live catalog. */
  async createMerchantProduct(product: MerchantProductInput): Promise<MerchantProduct> {
    const res = await authFetch('/api/merchant/products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(product),
    });
    if (!res.ok) return throwApiError(res, 'Could not add the product');
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Could not add the product');
    return data.data as MerchantProduct;
  },

  /** Merchant: change price, stock, description or visibility of own product. */
  async updateMerchantProduct(id: string, patch: Partial<MerchantProductInput>): Promise<MerchantProduct> {
    const res = await authFetch(`/api/merchant/products/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!res.ok) return throwApiError(res, 'Could not save the product');
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Could not save the product');
    return data.data as MerchantProduct;
  },

  /** Merchant AI tools: whether Abu Merchant Pro is active for this account. */
  async getAiStatus(): Promise<{ plan: AiProPlan; pro: AiProEntitlement }> {
    const res = await authFetch('/api/ai/status');
    if (!res.ok) return throwApiError(res, 'Could not check your AI plan');
    const data = await res.json();
    return { plan: data.plan as AiProPlan, pro: data.pro as AiProEntitlement };
  },

  /** Merchant AI: writes one product description. Throws ApiError(402) behind the paywall. */
  async generateProductDescription(input: {
    title: string;
    category?: string;
    notes?: string;
  }): Promise<string> {
    const res = await authFetch('/api/ai/product-description', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    if (!res.ok) return throwApiError(res, 'Could not write a description');
    const data = await res.json();
    return String(data.data?.description ?? '');
  },

  /** Merchant AI: generates one product photo as a data URL. Throws ApiError(402) behind the paywall. */
  async generateProductImage(input: { title: string; category?: string }): Promise<string> {
    const res = await authFetch('/api/ai/product-image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    if (!res.ok) return throwApiError(res, 'Could not generate a product photo');
    const data = await res.json();
    return String(data.data?.dataUrl ?? '');
  },

  /** Merchant: mark their lines of an order as dispatched or delivered. */
  async updateMerchantOrderStatus(
    orderId: string,
    status: 'placed' | 'packed' | 'dispatched' | 'delivered' | 'cancelled',
    rider?: { name: string; phone: string },
  ): Promise<{ status: FulfillmentStatus; orderStatus: string; changed: boolean }> {
    const res = await authFetch(`/api/merchant/orders/${encodeURIComponent(orderId)}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status,
        ...(rider ? { riderName: rider.name, riderPhone: rider.phone } : {}),
      }),
    });
    if (!res.ok) return throwApiError(res, 'Could not update the order');
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Could not update the order');
    return data.data;
  },

  /** Merchant: their orders, filtered and paged, for the bulk order screen. */
  async listMerchantOrders(
    filter: BulkOrderFilter,
    options: { page?: number; pageSize?: number; all?: boolean; before?: string } = {},
  ): Promise<BulkOrderPage> {
    const res = await authFetch(`/api/merchant/orders/manage?${bulkQuery(filter, options)}`);
    if (!res.ok) return throwApiError(res, 'Could not load your orders');
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Could not load your orders');
    return data.data;
  },

  /** Merchant: pack or send out up to 100 orders in one call. Each one is checked on its own. */
  async bulkUpdateMerchantOrders(
    orderIds: string[],
    status: BulkAction,
    rider?: { name: string; phone: string },
  ): Promise<BulkSummary> {
    const res = await authFetch('/api/merchant/orders/bulk-status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderIds, status, ...(rider ? { riderName: rider.name, riderPhone: rider.phone } : {}) }),
    });
    if (!res.ok) return throwApiError(res, 'Could not update the orders');
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Could not update the orders');
    return data.data;
  },

  /**
   * Merchant: they cannot send their part of an order. The buyer is told why and gets that
   * money back. Answers with what happened, in words.
   */
  async declineMerchantOrder(orderId: string, input: { reason: string; outOfStock: boolean }): Promise<string> {
    const res = await authFetch(`/api/merchant/orders/${encodeURIComponent(orderId)}/decline`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    if (!res.ok) return throwApiError(res, 'Could not update the order');
    const data = await res.json();
    return String(data.message || '');
  },

  /** Merchant: record that a courier could not complete the delivery. */
  async reportDeliveryIssue(
    orderId: string,
    reason: string,
  ): Promise<{ orderId: string; reason: string; reportedAt: string }> {
    const res = await authFetch(
      `/api/merchant/orders/${encodeURIComponent(orderId)}/delivery-issue`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
      },
    );
    if (!res.ok) return throwApiError(res, 'Could not record the delivery problem');
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Could not record the delivery problem');
    return data.data;
  },

  /** Admin: the operations center. Every name and description in it comes from the server. */
  async opsCenter(
    action?:
      | { type: 'check' }
      | { type: 'resolve'; id: string; note: string }
      | { type: 'block'; ip: string; hours: number; reason: string }
      | { type: 'unblock'; ip: string },
  ): Promise<OpsOverview | null> {
    const json = { 'Content-Type': 'application/json' };
    const res = !action
      ? await authFetch('/api/admin/ops')
      : action.type === 'check'
        ? await authFetch('/api/admin/ops/check', { method: 'POST' })
        : action.type === 'resolve'
          ? await authFetch(`/api/admin/ops/alerts/${encodeURIComponent(action.id)}/close`, {
              method: 'POST',
              headers: json,
              body: JSON.stringify({ note: action.note }),
            })
          : action.type === 'block'
            ? await authFetch('/api/admin/ops/blocks', {
                method: 'POST',
                headers: json,
                body: JSON.stringify({ ip: action.ip, hours: action.hours, reason: action.reason }),
              })
            : await authFetch(`/api/admin/ops/blocks/${encodeURIComponent(action.ip)}`, { method: 'DELETE' });
    if (!res.ok) return throwApiError(res, 'Could not load this. Please try again.');
    const data = await res.json();
    return !action || action.type === 'check' ? (data.data as OpsOverview) : null;
  },

  /** Admin: the operations board of every order and its handover state. */
  async getAdminOrders(status?: string): Promise<AdminOrderRow[]> {
    const query = status && status !== 'all' ? `?status=${encodeURIComponent(status)}` : '';
    const res = await authFetch(`/api/admin/orders${query}`);
    if (!res.ok) return throwApiError(res, 'Could not load the order board');
    const data = await res.json();
    return (data.data || []) as AdminOrderRow[];
  },

  /** Admin: assign or replace the rider carrying an order. */
  async assignAdminRider(
    orderId: string,
    rider: { riderName: string; riderPhone: string },
  ): Promise<void> {
    const res = await authFetch(`/api/admin/orders/${encodeURIComponent(orderId)}/rider`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(rider),
    });
    if (!res.ok) await throwApiError(res, 'Could not assign the rider');
  },

  /** Merchant: what must be finished before their store can be deleted. Empty means it can go now. */
  async storeDeletionBlockers(): Promise<StoreDeletionBlocker[]> {
    const res = await authFetch('/api/merchant/store/deletion');
    if (!res.ok) return throwApiError(res, 'We could not check your store. Please try again.');
    const data = await res.json();
    return (data.blockers || []) as StoreDeletionBlocker[];
  },

  /**
   * Merchant: delete their own store; its name must be typed. Resolves with the blockers instead
   * when something must be finished first (the server answers 409 and changes nothing).
   */
  async deleteMerchantStore(
    confirmName: string,
  ): Promise<{ deleted: true; emailed: boolean } | { deleted: false; blockers: StoreDeletionBlocker[] }> {
    const res = await authFetch('/api/merchant/store', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmName }),
    });
    if (res.status === 409) {
      const data = await res.json().catch(() => ({}));
      return { deleted: false, blockers: (data.blockers || []) as StoreDeletionBlocker[] };
    }
    if (!res.ok) return throwApiError(res, 'We could not delete your store. Please try again.');
    const data = await res.json();
    return { deleted: true, emailed: Boolean(data.data?.emailed) };
  },

  /** What must be finished before this account can be deleted. Empty means it can go now. */
  async deletionBlockers(): Promise<DeletionBlocker[]> {
    const res = await authFetch('/api/account/deletion');
    if (!res.ok) return throwApiError(res, 'We could not check your account. Please try again.');
    const data = await res.json();
    return (data.blockers || []) as DeletionBlocker[];
  },

  /**
   * Deletes the signed-in account. Resolves with the blockers instead when something must be
   * finished first (the server answers 409 and changes nothing).
   */
  async deleteAccount(): Promise<{ deleted: true } | { deleted: false; blockers: DeletionBlocker[] }> {
    const res = await authFetch('/api/account', { method: 'DELETE' });
    if (res.status === 409) {
      const data = await res.json().catch(() => ({}));
      return { deleted: false, blockers: (data.blockers || []) as DeletionBlocker[] };
    }
    if (!res.ok) return throwApiError(res, 'We could not delete your account. Please try again.');
    return { deleted: true };
  },

  /** Merchant: remove a product from the catalog. */
  async deleteMerchantProduct(id: string): Promise<void> {
    const res = await authFetch(`/api/merchant/products/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!res.ok) return throwApiError(res, 'Could not remove the product');
  },

  /** Admin: the review queue. */
  async getStoreSubmissions(status?: ReviewStatus): Promise<StoreSubmission[]> {
    const query = status ? `?status=${status}` : '';
    const res = await authFetch(`/api/admin/store-submissions${query}`);
    // Handle non-JSON error responses from the server
    if (!res.ok) return throwApiError(res, 'Could not load the review queue');
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Could not load the review queue');
    return data.data as StoreSubmission[];
  },

  /** Admin: the exact approval email, built but not sent, so it can be reviewed first. */
  async previewApprovalEmail(
    id: string,
    note: string,
  ): Promise<{ subject: string; html: string; text: string }> {
    const res = await authFetch(`/api/admin/store-submissions/${id}/approval-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note }),
    });
    // Handle non-JSON error responses from the server
    if (!res.ok) return throwApiError(res, 'Could not build the email preview');
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Could not build the email preview');
    return data.data;
  },

  /** Admin: approve a pending application, publishing the store and emailing the merchant. */
  async approveStoreSubmission(id: string, note?: string): Promise<{ submission: StoreSubmission; emailStatus: string }> {
    const res = await authFetch(`/api/admin/store-submissions/${id}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note }),
    });
    // Handle non-JSON error responses from the server
    if (!res.ok) return throwApiError(res, 'Could not approve the application');
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Could not approve the application');
    return { submission: data.data as StoreSubmission, emailStatus: data.emailStatus };
  },

  /** Admin: add, edit or clear the note on an approved application without re-deciding it. */
  async updateStoreSubmissionNote(id: string, note: string): Promise<StoreSubmission> {
    const res = await authFetch(`/api/admin/store-submissions/${id}/note`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note }),
    });
    // Handle non-JSON error responses from the server
    if (!res.ok) return throwApiError(res, 'Could not save the approval note');
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Could not save the approval note');
    return data.data as StoreSubmission;
  },

  /** Admin: reject a pending application with a reason that is emailed to the merchant. */
  async rejectStoreSubmission(id: string, reason: string): Promise<{ submission: StoreSubmission; emailStatus: string }> {
    const res = await authFetch(`/api/admin/store-submissions/${id}/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
    // Handle non-JSON error responses from the server
    if (!res.ok) return throwApiError(res, 'Could not reject the application');
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Could not reject the application');
    return { submission: data.data as StoreSubmission, emailStatus: data.emailStatus };
  },

  // 8. Blue-Collar Services API
  async getServices(tradeCategory?: string): Promise<BlueCollarService[]> {
    try {
      const url = tradeCategory && tradeCategory !== 'All'
        ? `/api/services?tradeCategory=${encodeURIComponent(tradeCategory)}`
        : '/api/services';
      const res = await fetch(url);
      // Handle non-JSON error responses from the server
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || 'Failed to fetch services');
      }
      const data = await res.json();
      return data.data;
    } catch (err) {
      console.warn('API error fetching services:', err);
      return [];
    }
  },

  /**
   * Sends a booking request to the artisan. It needs a signed-in customer, and it throws an
   * ApiError when the request did not reach the artisan, so the form never claims a booking
   * that nobody received.
   */
  async bookService(bookingData: {
    serviceId: string;
    customerName: string;
    customerPhone: string;
    location: string;
    preferredTime: string;
    issueDescription: string;
    paymentMethod: 'cash' | 'anbarr';
  }): Promise<BookingResult> {
    const res = await authFetch('/api/services/book', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bookingData),
    });
    if (!res.ok) return throwApiError(res, 'We could not send your request. Please try again.');
    const data = await res.json();
    return data.data as BookingResult;
  },

  /** What the signed-in person booked, and the jobs they were booked for. */
  async getBookings(): Promise<MyBookings> {
    const res = await authFetch('/api/bookings');
    if (!res.ok) return throwApiError(res, 'Could not load your bookings. Please try again.');
    const data = await res.json();
    return data.data as MyBookings;
  },

  /** Takes one step on a booking and answers with the booking as it now stands. */
  async stepBooking(
    bookingId: string,
    step: BookingStep,
  ): Promise<{ job: ServiceJob; outcome?: { refund?: RefundState; paid?: 'none' | 'released' | 'release_pending' } }> {
    const { action, ...body } = step;
    const res = await authFetch(`/api/bookings/${encodeURIComponent(bookingId)}/${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) return throwApiError(res, 'That did not work. Please try again.');
    const data = await res.json();
    return { job: data.data as ServiceJob, outcome: data.outcome };
  },

  /** An artisan's reviews, written by customers after a real job. */
  async getServiceReviews(
    serviceId: string,
  ): Promise<{ reviews: StoreReview[]; rating: number; count: number } | null> {
    try {
      const res = await fetch(`/api/services/${encodeURIComponent(serviceId)}/reviews`);
      if (!res.ok) return null;
      const data = await res.json();
      return {
        reviews: (data.data || []) as StoreReview[],
        rating: Number(data.summary?.rating) || 0,
        count: Number(data.summary?.reviews) || 0,
      };
    } catch {
      return null;
    }
  },

  // 9. Interactive Chatbot Q&A API
  async sendChatMessage(
    message: string,
    history?: { sender: 'user' | 'assistant'; text: string }[]
  ): Promise<AssistantReply> {
    try {
      // Signed in, the assistant can show the person's own orders; signed out it still answers.
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders(false).catch(() => ({}))) },
        body: JSON.stringify({ message, history }),
      });
      // Handle non-JSON error responses from the server
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || 'Chatbot service unavailable');
      }
      const data = await res.json();
      return {
        reply: data.reply,
        action: data.action,
        products: Array.isArray(data.products) ? data.products : [],
        artisans: Array.isArray(data.artisans) ? data.artisans : [],
        orders: Array.isArray(data.orders) ? data.orders : [],
      };
    } catch (err) {
      console.warn('API error in chat, using versatile client fallback:', err);
      const query = message.toLowerCase();
      if (
        query.includes('contact') ||
        query.includes('support desk') ||
        query.includes('support team') ||
        query.includes('address') ||
        query.includes('phone number') ||
        query.includes('call us') ||
        query.includes('call you') ||
        query.includes('whatsapp') ||
        query.includes('opening hour') ||
        query.includes('opening time') ||
        query.includes('open hours') ||
        query.includes('business hour') ||
        query.includes('office hour') ||
        query.includes('where are you') ||
        query.includes('where is your') ||
        query.includes('your office')
      ) {
        return {
          reply: `Our Freetown support desk is at ${SITE_CONTACT.addressFull}.\n\n**Phone / WhatsApp:** ${SITE_CONTACT.phoneDisplay} (local ${SITE_CONTACT.phoneLocal})\n**Opening hours:** ${SITE_CONTACT.hours}\n\nYou can call us, message us on WhatsApp, or visit the desk for help with an order, a return or opening your store.`,
        };
      }
      if (query.includes('login') || query.includes('sign in') || query.includes('signing') || query.includes('signup') || query.includes('register') || query.includes('auth')) {
        return {
          reply: 'Tap Sign in to enter your account, or choose sign up to create a free one. An account is needed to place an order, so you can track it and confirm delivery.',
          action: { type: 'open_auth', label: 'Sign in' },
        };
      }
      if (wantsToSell(query)) {
        return {
          reply: 'Opening a store on Abu Marketplace takes just 2 minutes! Open the Merchant Hub to configure your storefront, list products, or register as a certified trade artisan.',
          action: { type: 'open_merchant', label: 'Open Merchant Hub' },
        };
      }
      if (query.includes('track') || query.includes('order')) {
        return {
          reply: 'You can track your order status live anytime using your tracking number in the Order Tracking portal.',
          action: { type: 'open_tracking', label: 'Track Order' },
        };
      }
      if (query.includes('pay') || query.includes('money') || query.includes('cash')) {
        return {
          reply: 'You can pay in cash when your order arrives, after checking it. Any other ways to pay are shown at checkout, with the total before you confirm.',
          action: { type: 'view_cart', label: 'View Cart' },
        };
      }
      return {
        reply: 'I am Abu Marketplace\'s AI Assistant, ready to help with products, delivery schedules across Sierra Leone, vendor stores, account features, or technical questions. How can I assist you?',
      };
    }
  },

  // 10. Listings already on ABU
  /** The owner changes their single item or service; ABU staff can correct any listing. */
  async editListing(id: string, changes: Record<string, unknown>): Promise<Record<string, unknown>> {
    const res = await authFetch(`/api/listings/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(changes),
    });
    if (!res.ok) return throwApiError(res, 'Could not save your changes. Please try again.');
    const data = await res.json();
    return data.data as Record<string, unknown>;
  },

  /** Takes a listing off ABU. Staff say why, and the seller is told. */
  async takeDownListing(id: string, reason = ''): Promise<void> {
    const res = await authFetch(`/api/listings/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
    if (!res.ok) await throwApiError(res, 'Could not take the listing down. Please try again.');
  },
};
