/**
 * The last public catalog this phone saw (products, stores, services), kept so a repeat
 * visit shows the shop at once while fresh data loads behind it. Only public listings are
 * kept, never orders or account data, and only for a day; a full or private-mode storage
 * simply means the shop loads from the network as before.
 */
import type { BlueCollarService, Product, VendorStore } from '../types';

const KEY = 'abu_catalog_v1';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** Beyond this the snapshot is not worth the storage on a small phone. */
const MAX_BYTES = 1_500_000;

export interface CatalogSnapshot {
  products?: Product[];
  stores?: VendorStore[];
  services?: BlueCollarService[];
}

export function readCatalogCache(now = Date.now()): CatalogSnapshot | null {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { at?: number } & CatalogSnapshot;
    if (typeof parsed.at !== 'number' || now - parsed.at > MAX_AGE_MS) return null;
    return {
      products: Array.isArray(parsed.products) ? parsed.products : undefined,
      stores: Array.isArray(parsed.stores) ? parsed.stores : undefined,
      services: Array.isArray(parsed.services) ? parsed.services : undefined,
    };
  } catch {
    return null;
  }
}

/** Merges one part of the catalog into the saved snapshot. */
export function writeCatalogCache(part: CatalogSnapshot, now = Date.now()): void {
  try {
    const current = readCatalogCache(now) ?? {};
    const text = JSON.stringify({ ...current, ...part, at: now });
    if (text.length > MAX_BYTES) return;
    localStorage.setItem(KEY, text);
  } catch {
    // Storage full or unavailable: the next visit loads from the network.
  }
}
