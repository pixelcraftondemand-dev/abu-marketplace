/**
 * Order placement: the single place where a checkout request becomes a priced,
 * persisted order.
 *
 * The catalog the storefront shows is assembled from three sources (merchant-owned
 * products, admin-approved listings and the legacy in-memory catalog). Order placement
 * must resolve items from that same union, otherwise a product a shopper can put in the
 * basket is answered with "unavailable" at the last step.
 *
 * Nothing here trusts client prices or totals: every line is re-priced from the live
 * catalog before the order is written.
 */

import { createHash, randomInt } from 'node:crypto';
import type { LocationNode, Order, OrderStatus, Product } from '../src/types.js';
import { hasDeliveryErrors, validateDeliveryDetails } from '../src/lib/checkoutValidation.js';
import { sanitizeLongText, sanitizeNumber, sanitizePhone, sanitizeText } from './security.js';
import { buyerRefundOpensAt, buyerRefundWaitMinutes } from './dealGuard.js';
import {
  countryName,
  currencyOf,
  destinationCountry,
  hasAbuDelivery,
  isLaunched,
  listingCountry,
  type CountryCode,
} from '../src/lib/westAfrica.js';

/** A checkout request the shopper can fix (bad address, missing stock, sold-out item). */
export class OrderRequestError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields?: Record<string, string>;

  constructor(message: string, status: number, code: string, fields?: Record<string, string>) {
    super(message);
    this.name = 'OrderRequestError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

/** A stored order row, as read back from the `orders` table. */
export interface StoredOrderRow {
  id: string;
  tracking_number: string;
  buyer_id: string | null;
  recipient_name: string;
  phone: string;
  destination_id: string;
  street_address: string;
  landmark: string | null;
  payment_method: string;
  payment_status: string;
  order_status: string;
  buyer_email?: string | null;
  rider_name?: string | null;
  rider_phone?: string | null;
  dispatched_at?: string | null;
  delivered_at?: string | null;
  delivery_confirmed_by?: string | null;
  kind?: string | null;
  escrow_status?: string | null;
  refunded_amount?: number | string | null;
  refund_due?: boolean | null;
  cancelled_by?: string | null;
  cancel_reason?: string | null;
  escrow_hold_id?: string | null;
  escrow_held_at?: string | null;
  delivery_key_used_at?: string | null;
  subtotal_sle: number | string;
  delivery_fee_sle: number | string;
  total_sle: number | string;
  created_at: string;
}

/** A stored line item, as read back from `order_items`. */
export interface StoredOrderItemRow {
  order_id: string;
  product_id: string;
  store_id: string | null;
  title: string;
  quantity: number | string;
  unit_price_sle: number | string;
  fulfillment_status?: string | null;
}

/** One priced line, ready to be persisted. */
export interface PricedOrderLine {
  product: Product;
  quantity: number;
}

/** The order fields the persistence layer writes. */
export interface PersistedOrder {
  id: string;
  trackingNumber: string;
  buyerId?: string;
  recipientName: string;
  phone: string;
  destinationId: string;
  streetAddress: string;
  landmark: string;
  paymentMethod: string;
  paymentStatus: string;
  orderStatus: string;
  subtotalSLE: number;
  deliveryFeeSLE: number;
  totalSLE: number;
}

export interface PlaceOrderInput {
  items?: unknown;
  recipientName?: unknown;
  phone?: unknown;
  destinationId?: unknown;
  streetAddress?: unknown;
  landmark?: unknown;
  paymentMethod?: unknown;
  /** Client-generated key so a retried submission cannot duplicate an order. */
  idempotencyKey?: unknown;
  buyerId?: string | null;
}

export interface PlaceOrderDeps {
  /** The same locations the storefront renders (ids and fees must match). */
  locations: LocationNode[];
  /** Every sellable product, from every catalog source. */
  loadCatalog: () => Promise<Product[]>;
  /**
   * Writes the order with its line items and takes the stock, all or nothing. Throws an error
   * marked `isDuplicate` on a clash, or `soldOut` with the item nothing is left of.
   */
  saveOrder: (order: PersistedOrder, items: PricedOrderLine[]) => Promise<void>;
  /** Reads back an order previously written with this id, if any. */
  findOrder: (orderId: string) => Promise<Order | null>;
  /** Countries ABU has launched in; defaults to the switches in westAfrica.ts. */
  launched?: readonly CountryCode[];
  log?: (message: string, details?: Record<string, unknown>) => void;
}

export interface PlaceOrderResult {
  order: Order;
  /** True when this request replayed an order that was already stored. */
  duplicate: boolean;
}

const ALLOWED_PAYMENT_METHODS = ['cash', 'anbarr', 'orange', 'afrimoney'];
const TRACKING_ATTEMPTS = 3;

/**
 * The storefront catalog union. Approved listings used to be left out of the order
 * resolver while still being sold in the browser, which is precisely how a product a
 * shopper could add to the basket became "unavailable" at confirmation. Order matters:
 * the first source with an id wins, so a merchant's live row beats a stale copy.
 */
export function sellableCatalog(...sources: Product[][]): Product[] {
  const byId = new Map<string, Product>();
  for (const source of sources) {
    for (const product of source) {
      if (product?.id && !byId.has(product.id)) byId.set(product.id, product);
    }
  }
  return [...byId.values()];
}

function isDuplicateError(error: unknown): boolean {
  return Boolean((error as { isDuplicate?: boolean } | null)?.isDuplicate);
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Older orders used a few words of their own for the same stages. */
const ORDER_STATUSES: Record<string, OrderStatus> = {
  placed: 'placed',
  packed: 'packed',
  handed_to_rider: 'in_transit',
  in_transit: 'in_transit',
  delivered: 'delivered',
  completed: 'completed',
  cancelled: 'cancelled',
  disputed: 'disputed',
  refunded: 'refunded',
};

export function orderStatusOf(stored: string): OrderStatus {
  return ORDER_STATUSES[stored] ?? 'placed';
}

// No 0/O, 1/I/L: a buyer reads this code to a rider or support over the phone.
const TRACKING_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/**
 * The tracking number is the only secret guarding the public order lookup, so it comes
 * from a cryptographic source and is long enough not to be guessed: 31^8 (about 850
 * billion) codes, against 90,000 for the old five digits, which were enumerable and would
 * also start colliding as order volume grew. Older ABU-SL-##### codes still look up.
 */
export function trackingNumber(): string {
  let code = '';
  for (let i = 0; i < 8; i += 1) code += TRACKING_ALPHABET[randomInt(TRACKING_ALPHABET.length)];
  return `ABU-SL-${code.slice(0, 4)}-${code.slice(4)}`;
}

/**
 * A retried submission reuses the same order id, so the database's primary key is the
 * idempotency guard. The buyer id is part of the hash so two shoppers can never share a
 * key by accident (or on purpose).
 */
function idempotentOrderId(key: string | null, buyerId: string | null | undefined, phone: string): string | null {
  if (!key) return null;
  const scope = buyerId ? `buyer:${buyerId}` : `guest:${phone.replace(/\D/g, '')}`;
  return `ord-${createHash('sha256').update(`${scope}:${key}`).digest('hex').slice(0, 24)}`;
}

/** Where a customer sees their order again: a newly placed one, or a stored one. */
export function toApiOrder(
  row: StoredOrderRow,
  itemRows: StoredOrderItemRow[],
  locations: LocationNode[],
): Order {
  const knownDestination = locations.find((location) => location.id === row.destination_id);
  const destination = knownDestination || locations[0];
  const placedAt = new Date(row.created_at);
  // The destination says which country the order is delivered in, and so its currency.
  const country = destinationCountry(row.destination_id);
  // When the buyer may take back the money for a parcel that has not arrived.
  const refundOpensAt = buyerRefundOpensAt(
    {
      kind: row.kind,
      paymentMethod: row.payment_method,
      orderStatus: row.order_status,
      escrowStatus: row.escrow_status ?? null,
      escrowHoldId: row.escrow_hold_id ?? null,
      heldAt: row.escrow_held_at || row.created_at,
      dispatchedAt: row.dispatched_at ?? null,
      deliveryKeyUsedAt: row.delivery_key_used_at ?? null,
      partDelivered: itemRows.some((item) => item.fulfillment_status === 'delivered'),
    },
    buyerRefundWaitMinutes(knownDestination?.transitTime),
  );
  return {
    id: row.id,
    trackingNumber: row.tracking_number,
    country,
    currency: currencyOf(country),
    items: itemRows.map((item) => ({
      quantity: Number(item.quantity) || 1,
      ...(item.fulfillment_status === 'cancelled' ? { cancelled: true } : {}),
      product: {
        id: item.product_id,
        title: item.title,
        category: 'Others',
        priceSLE: Number(item.unit_price_sle) || 0,
        originalPriceSLE: Number(item.unit_price_sle) || 0,
        rating: 0,
        reviewCount: 0,
        soldCount: 0,
        stockCount: 0,
        // Line items do not store a photo; leave it empty so the UI falls back to a
        // branded placeholder instead of showing another product's picture.
        image: '',
        sellerName: 'ABU Verified Merchant',
        sellerLocation: countryName(country),
        country,
        currency: currencyOf(country),
        isVerifiedSeller: true,
        sellerRating: 0,
        description: '',
        specifications: {},
        features: [],
        ...(item.store_id ? { storeId: item.store_id } : {}),
      },
    })),
    subtotalSLE: Number(row.subtotal_sle) || 0,
    deliveryFeeSLE: Number(row.delivery_fee_sle) || 0,
    totalSLE: Number(row.total_sle) || 0,
    recipientName: row.recipient_name,
    phone: row.phone,
    destination,
    streetAddress: row.street_address,
    landmark: row.landmark || '',
    paymentMethod: (ALLOWED_PAYMENT_METHODS.includes(row.payment_method)
      ? row.payment_method
      : 'cash') as Order['paymentMethod'],
    // The stored status is richer than the browser union; pass it through for display.
    paymentStatus: row.payment_status as Order['paymentStatus'],
    orderStatus: orderStatusOf(row.order_status),
    shipmentStatus: row.order_status,
    kind: row.kind === 'service' ? 'service' : 'goods',
    paymentHeld: row.escrow_status === 'held',
    refundedSLE: Number(row.refunded_amount) || 0,
    refundPending: Boolean(row.refund_due),
    ...(refundOpensAt ? { refundOpensAt } : {}),
    cancelledBy: (row.cancelled_by || undefined) as Order['cancelledBy'],
    cancelReason: row.cancel_reason || undefined,
    riderName: row.rider_name || undefined,
    riderPhone: row.rider_phone || undefined,
    dispatchedAt: row.dispatched_at || undefined,
    deliveredAt: row.delivered_at || undefined,
    deliveryConfirmedBy: (['customer', 'rider', 'merchant'].includes(
      row.delivery_confirmed_by || '',
    )
      ? row.delivery_confirmed_by
      : undefined) as Order['deliveryConfirmedBy'],
    placedAt: Number.isNaN(placedAt.getTime())
      ? ''
      : placedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    estimatedDelivery: destination?.transitTime || '',
  };
}

/**
 * Validates and prices a checkout request, persists it once, and returns the order the
 * browser should show. Throws `OrderRequestError` for anything a shopper can act on,
 * including a storage failure (which is never reported as a placed order).
 */
export async function placeOrder(
  input: PlaceOrderInput,
  deps: PlaceOrderDeps,
): Promise<PlaceOrderResult> {
  const log = deps.log ?? (() => {});
  const items: any[] = Array.isArray(input.items) ? input.items : [];

  if (!items.length) {
    throw new OrderRequestError('Your cart is empty. Add an item before checking out.', 400, 'EMPTY_CART');
  }
  if (items.length > 50) {
    throw new OrderRequestError('Too many items in one order.', 400, 'TOO_MANY_ITEMS');
  }

  // The browser validates these before payment; repeating the check here means an order
  // can never be created with a blank name, unreachable phone or no street address.
  const deliveryErrors = validateDeliveryDetails(
    {
      recipientName: String(input.recipientName ?? ''),
      phone: String(input.phone ?? ''),
      streetAddress: String(input.streetAddress ?? ''),
      landmark: String(input.landmark ?? ''),
    },
    destinationCountry(String(input.destinationId ?? '')),
  );
  if (hasDeliveryErrors(deliveryErrors)) {
    throw new OrderRequestError(
      'Please complete the delivery details before placing the order.',
      400,
      'INVALID_DELIVERY_DETAILS',
      deliveryErrors,
    );
  }

  const catalog = await deps.loadCatalog();
  const sellable = new Map(catalog.map((product) => [product.id, product]));
  const pricedItems: PricedOrderLine[] = [];

  for (const item of items) {
    const productId = String(item?.product?.id ?? '');
    const product = sellable.get(productId);
    if (!product || !(product.priceSLE > 0)) {
      log('[orders] cart item is not in the sellable catalog', { productId });
      throw new OrderRequestError(
        'One of the items in your cart is no longer available. Please remove it and try again.',
        400,
        'ITEM_UNAVAILABLE',
      );
    }
    const quantity = sanitizeNumber(item.quantity, 1) || 1;
    pricedItems.push({ product, quantity });
  }

  // Two lines for the same product are merged so stock is checked and taken once.
  const merged = new Map<string, PricedOrderLine>();
  for (const line of pricedItems) {
    const existing = merged.get(line.product.id);
    if (existing) existing.quantity += line.quantity;
    else merged.set(line.product.id, { ...line });
  }
  const lines = [...merged.values()];

  const destination =
    deps.locations.find((location) => location.id === String(input.destinationId ?? '')) ||
    deps.locations[0];
  if (!destination) {
    throw new OrderRequestError('Choose a delivery destination.', 400, 'INVALID_DESTINATION');
  }

  const orderCountry = destinationCountry(destination.id);
  // ABU delivers only where it has launched; elsewhere the shop says "coming soon".
  if (!isLaunched(orderCountry, deps.launched)) {
    throw new OrderRequestError(
      `ABU is not in ${countryName(orderCountry)} yet. It is coming soon.`,
      400,
      'COUNTRY_NOT_LAUNCHED',
    );
  }

  // Each country is its own market: an order is delivered inside the sellers' country, in
  // its currency, so every item has to come from the country the order goes to.
  const elsewhere = lines.find((line) => listingCountry(line.product) !== orderCountry);
  if (elsewhere) {
    const sellerCountry = countryName(listingCountry(elsewhere.product));
    throw new OrderRequestError(
      `"${elsewhere.product.title}" is sold in ${sellerCountry}, and orders are delivered inside the seller's country. Choose a delivery address in ${sellerCountry}, or order it separately.`,
      400,
      'WRONG_COUNTRY',
    );
  }

  const subtotal = round(lines.reduce((sum, line) => sum + line.product.priceSLE * line.quantity, 0));
  const deliveryFee = destination.deliveryFeeSLE;
  const total = round(subtotal + deliveryFee);
  const paymentMethod = ALLOWED_PAYMENT_METHODS.includes(String(input.paymentMethod ?? ''))
    ? String(input.paymentMethod)
    : 'cash';
  // Anbarr Pay and ABU's riders are in Sierra Leone only for now.
  if (!hasAbuDelivery(orderCountry) && paymentMethod !== 'cash') {
    throw new OrderRequestError(
      `${paymentMethod === 'anbarr' ? 'Anbarr Pay' : 'Mobile money'} works in Sierra Leone only for now. In ${countryName(orderCountry)}, choose pay on delivery.`,
      400,
      'PAYMENT_UNAVAILABLE',
    );
  }
  const phone = sanitizePhone(input.phone) || '';
  const recipientName = sanitizeText(input.recipientName, 120) || 'ABU Customer';
  const streetAddress = sanitizeLongText(input.streetAddress, 200) || 'Central';
  const landmark = sanitizeText(input.landmark, 120);

  const rawKey = typeof input.idempotencyKey === 'string' ? input.idempotencyKey.trim() : '';
  const key = rawKey.length >= 8 && rawKey.length <= 200 ? rawKey : null;
  const stableId = idempotentOrderId(key, input.buyerId, phone);
  const orderId = stableId || `ord-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;

  // A repeat submission (double click, browser retry, reconnect) returns the order that
  // already exists instead of creating a second one.
  if (stableId) {
    const existing = await deps.findOrder(stableId);
    if (existing) return { order: existing, duplicate: true };
  }

  const persisted: PersistedOrder = {
    id: orderId,
    trackingNumber: trackingNumber(),
    buyerId: input.buyerId || undefined,
    recipientName,
    phone: phone || '076 000 000',
    destinationId: destination.id,
    streetAddress,
    landmark,
    paymentMethod,
    // Pay on Delivery is unpaid until the shopper inspects and pays on arrival. Everything else
    // is unpaid until Anbarr Pay confirms the money arrived (server/payments.ts).
    paymentStatus: paymentMethod === 'cash' ? 'pending_delivery_inspection' : 'awaiting_payment',
    orderStatus: 'placed',
    subtotalSLE: subtotal,
    deliveryFeeSLE: deliveryFee,
    totalSLE: total,
  };

  let saved = false;
  for (let attempt = 0; attempt < TRACKING_ATTEMPTS && !saved; attempt += 1) {
    try {
      await deps.saveOrder(persisted, lines);
      saved = true;
    } catch (error) {
      const soldOut = (error as { soldOut?: string } | null)?.soldOut;
      if (soldOut) {
        throw new OrderRequestError(
          `“${soldOut}” has just sold out. Remove it from your cart and try again.`,
          409,
          'SOLD_OUT',
        );
      }
      if (!isDuplicateError(error)) {
        log('[orders] could not persist the order', { orderId, error });
        throw new OrderRequestError(
          'We could not save your order right now. Please try again in a moment.',
          503,
          'ORDER_NOT_SAVED',
        );
      }
      // The same request may have won the race, or the tracking number collided.
      const existing = stableId ? await deps.findOrder(stableId) : null;
      if (existing) return { order: existing, duplicate: true };
      persisted.trackingNumber = trackingNumber();
    }
  }

  if (!saved) {
    log('[orders] order could not be saved after retries', { orderId });
    throw new OrderRequestError(
      'We could not save your order right now. Please try again in a moment.',
      503,
      'ORDER_NOT_SAVED',
    );
  }

  const order: Order = {
    id: persisted.id,
    trackingNumber: persisted.trackingNumber,
    country: orderCountry,
    currency: currencyOf(orderCountry),
    items: lines.map((line) => ({ product: line.product, quantity: line.quantity })),
    subtotalSLE: subtotal,
    deliveryFeeSLE: deliveryFee,
    totalSLE: total,
    recipientName,
    phone: persisted.phone,
    destination,
    streetAddress,
    landmark,
    paymentMethod: paymentMethod as Order['paymentMethod'],
    paymentStatus: persisted.paymentStatus as Order['paymentStatus'],
    orderStatus: 'placed',
    placedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    estimatedDelivery: destination.transitTime,
  };

  log('[orders] placed', {
    orderId,
    itemCount: lines.length,
    totalSLE: total,
    paymentMethod,
  });
  return { order, duplicate: false };
}
