import type { CartItem, Product } from '../types';
import { i18nKey } from './i18n';

export interface ProductOptionGroup {
  /** Shown above the choices, e.g. "Size". */
  label: string;
  /** Choices the shopper must pick before adding the item to the cart. */
  values: string[];
}

/** Specification keys that describe selectable sizes, not a single measurement. */
const SIZE_KEYS = /^(sizes?|sizes available|available sizes)$/i;

/** "M, L, XL (Adult fits)" -> "M", "L", "XL". */
function cleanOptionValue(value: string): string {
  return value
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.;]+$/, '');
}

function parseSizeValues(raw: string): string[] {
  return raw
    .split(/,|;|\s+or\s+/i)
    .map(cleanOptionValue)
    .filter(Boolean);
}

/**
 * Reads the selectable sizes a listing advertises in its specifications. A spec that
 * only gives a range (e.g. "UK/US 38 to 48") is not a picker, so it stays informational
 * text rather than becoming one confusing option.
 */
export function getProductOptions(product: Product): ProductOptionGroup | null {
  const specifications = product.specifications ?? {};
  for (const [key, raw] of Object.entries(specifications)) {
    if (!SIZE_KEYS.test(key.trim()) || typeof raw !== 'string') continue;
    const values = parseSizeValues(raw);
    if (values.length < 2) continue;
    return { label: i18nKey('Size'), values };
  }
  return null;
}

/** Cart lines are unique per product + chosen option. */
export function cartItemKey(item: { product: Product; variant?: string }): string {
  return item.variant ? `${item.product.id}::${item.variant}` : item.product.id;
}

/** At or under this many, the shop says how many are left and the admin screen calls it low. */
export const LOW_STOCK = 5;

export const isSoldOut = (product: Product): boolean => product.stockCount <= 0;

/**
 * How many more of a product fit in the cart. Every size of a listing comes out of the same
 * stock, so they are counted together.
 */
export function roomInCart(items: CartItem[], product: Product): number {
  const inCart = items.reduce((sum, item) => sum + (item.product.id === product.id ? item.quantity : 0), 0);
  // A basket saved long ago may not know the stock; the order itself is checked again.
  return Number.isFinite(product.stockCount) ? Math.max(0, product.stockCount - inCart) : Infinity;
}

/**
 * Adds units of a product to a cart, merging them into the line for the same product and
 * option. Every path that changes the cart goes through this (the plus buttons, the product
 * page and instant checkout), so buying one item can never drop the other lines, and no path
 * can put in more than the seller has.
 */
export function withAddedCartLine(
  items: CartItem[],
  product: Product,
  quantity: number,
  variant?: string,
): CartItem[] {
  const line = cartItemKey({ product, variant });
  const added = Math.min(quantity, roomInCart(items, product));
  if (added <= 0) return items;
  const existing = items.find((item) => cartItemKey(item) === line);
  if (!existing) return [...items, { product, quantity: added, ...(variant ? { variant } : {}) }];
  return items.map((item) =>
    item === existing ? { ...item, quantity: item.quantity + added } : item,
  );
}
