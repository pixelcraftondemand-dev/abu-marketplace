/**
 * What /api/locale tells the shop on a visitor's first request: their country (from the
 * hosting platform's IP country header, when it is one of ABU's 16), the countries ABU has
 * launched in, and today's exchange rates for the "≈ in your currency" estimates.
 *
 * The shop decides from the first two where the visitor starts: their own country's
 * market when ABU has launched there, otherwise the coming-soon page and the Sierra Leone
 * shop.
 */
import { LAUNCHED_COUNTRIES, westAfricanCountry, type CountryCode } from '../src/lib/westAfrica.js';
import { exchangeRates, type RatesSnapshot } from './fxRates.js';

export interface VisitorLocale {
  country: CountryCode | null;
  launched: CountryCode[];
  rates: RatesSnapshot['rates'];
  ratesAsOf: string;
  ratesSource: RatesSnapshot['source'];
}

/** The header the hosting platform (Vercel) sets to the visitor's two-letter country. */
export const COUNTRY_HEADER = 'x-vercel-ip-country';

export async function visitorLocale(
  headers: Record<string, string | string[] | undefined>,
  rates: () => Promise<RatesSnapshot> = () => exchangeRates(),
): Promise<VisitorLocale> {
  const header = headers[COUNTRY_HEADER];
  const snapshot = await rates();
  return {
    country: westAfricanCountry(Array.isArray(header) ? header[0] : header),
    launched: [...LAUNCHED_COUNTRIES],
    rates: snapshot.rates,
    ratesAsOf: snapshot.asOf,
    ratesSource: snapshot.source,
  };
}
