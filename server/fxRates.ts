import type { CurrencyCode, ExchangeRates } from '../src/lib/westAfrica.js';
import { CURRENCIES } from '../src/lib/westAfrica.js';

/**
 * Exchange rates for the "≈ in your currency" estimates. They come from ExchangeRate-API's
 * free daily feed (no key; its terms ask for a credit, which the shop shows next to the
 * estimates). Rates are kept in memory for six hours, so a busy day costs a handful of
 * requests. If the feed cannot be reached, the reference rates below are used and marked
 * as such, so an estimate is never shown as fresher than it is.
 */

const FEED_URL = 'https://open.er-api.com/v6/latest/USD';
const CACHE_MS = 6 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 4000;

/** Units per US dollar from the same feed on 13 December 2026, for when it is unreachable. */
export const REFERENCE_RATES: Required<ExchangeRates> = {
  SLE: 23.65877,
  NGN: 1386.901274,
  GHS: 12.034535,
  LRD: 164.07895,
  GMD: 75.010457,
  GNF: 8904.199683,
  XOF: 607.587008,
  CVE: 102.134106,
  MRU: 41.124935,
  USD: 1,
};
export const REFERENCE_RATES_DATE = '2026-12-13T00:02:32.000Z';

export interface RatesSnapshot {
  rates: ExchangeRates;
  /** When the rates were published. */
  asOf: string;
  source: 'exchangerate-api' | 'reference';
}

type Fetch = (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; json(): Promise<any> }>;

let cache: { at: number; snapshot: RatesSnapshot } | null = null;

/** Keeps only our currencies, and only sensible positive numbers. */
export function pickRates(raw: unknown): ExchangeRates | null {
  if (!raw || typeof raw !== 'object') return null;
  // The feed is in dollars, so a dollar is always 1.
  const rates: ExchangeRates = { USD: 1 };
  for (const code of Object.keys(CURRENCIES) as CurrencyCode[]) {
    const value = Number((raw as Record<string, unknown>)[code]);
    if (Number.isFinite(value) && value > 0) rates[code] = value;
  }
  return Object.keys(rates).length === Object.keys(CURRENCIES).length ? rates : null;
}

export function referenceSnapshot(): RatesSnapshot {
  return { rates: { ...REFERENCE_RATES }, asOf: REFERENCE_RATES_DATE, source: 'reference' };
}

/** Today's rates, from the cache, the feed or the reference table, in that order. */
export async function exchangeRates(
  options: { fetchImpl?: Fetch; now?: () => number } = {},
): Promise<RatesSnapshot> {
  const now = options.now ?? Date.now;
  if (cache && now() - cache.at < CACHE_MS) return cache.snapshot;
  const fetchImpl = options.fetchImpl ?? (globalThis.fetch as unknown as Fetch);
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    const response = await fetchImpl(FEED_URL, { signal: controller.signal }).finally(() => clearTimeout(timer));
    if (!response.ok) throw new Error('rates feed answered with an error');
    const body = await response.json();
    const rates = body?.result === 'success' ? pickRates(body.rates) : null;
    if (!rates) throw new Error('rates feed is missing a West African currency');
    const published = Date.parse(body.time_last_update_utc);
    const snapshot: RatesSnapshot = {
      rates,
      asOf: Number.isFinite(published) ? new Date(published).toISOString() : new Date(now()).toISOString(),
      source: 'exchangerate-api',
    };
    cache = { at: now(), snapshot };
    return snapshot;
  } catch (error) {
    console.warn('[rates] using reference rates:', error instanceof Error ? error.message : error);
    const snapshot = referenceSnapshot();
    // Try the feed again in ten minutes rather than on every request.
    cache = { at: now() - CACHE_MS + 10 * 60 * 1000, snapshot };
    return snapshot;
  }
}

/** For tests: forget cached rates. */
export function resetRatesCache(): void {
  cache = null;
}
