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

/**
 * Adds units of a product to a cart, merging them into the line for the same product and
 * option. Every path that changes the cart goes through this (the plus buttons, the product
 * page and instant checkout), so buying one item can never drop the other lines.
 */
export function withAddedCartLine(
  items: CartItem[],
  product: Product,
  quantity: number,
  variant?: string,
): CartItem[] {
  const line = cartItemKey({ product, variant });
  const existing = items.find((item) => cartItemKey(item) === line);
  if (!existing) return [...items, { product, quantity, ...(variant ? { variant } : {}) }];
  return items.map((item) =>
    item === existing ? { ...item, quantity: item.quantity + quantity } : item,
  );
}
