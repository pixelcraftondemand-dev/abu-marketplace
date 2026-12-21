import React, { createContext, useContext } from 'react';
import type { LocationNode } from '../types';
import { SIERRA_LEONE_LOCATIONS } from '../data/mockData';
import { activeLanguage } from './i18n';
import {
  countryInfo,
  countryName,
  currencyOf,
  destinationCountry,
  formatMoney,
  HOME_COUNTRY,
  isCountryCode,
  isLaunched,
  LAUNCHED_COUNTRIES,
  listingCountry,
  listingCurrency,
  priceEstimate,
  sellerDeliveryDestination,
  sellerDeliveryDestinations,
  type CountryCode,
  type CurrencyCode,
  type ExchangeRates,
  type LanguageCode,
} from './westAfrica';

/**
 * The shopper's market: the country they are shopping in (from where they deliver to),
 * its currency, the shop language and today's exchange rates for estimates. Provided
 * once by the app, so a product card can show "≈ ₦5,860" without props passed down.
 */
export interface MarketContextValue {
  country: CountryCode;
  currency: CurrencyCode;
  language: LanguageCode;
  rates: ExchangeRates | null;
  ratesAsOf: string | null;
  ratesSource: 'exchangerate-api' | 'reference' | null;
  /** The countries ABU has launched in: the only ones the location picker offers. */
  launched: readonly CountryCode[];
  /** Switches the shop language and remembers the choice; null is automatic. */
  setLanguage?: (language: LanguageCode | null) => void;
  /** The language the shopper picked, or null when it follows where they are. */
  languageChoice?: LanguageCode | null;
  /** The currency the shopper picked for estimates, or null when it follows where they are. */
  currencyChoice?: CurrencyCode | null;
  setCurrency?: (currency: CurrencyCode | null) => void;
  /** The country the shopper's location put them in, once they allowed it. */
  locatedCountry?: CountryCode | null;
  /** Asks for the shopper's location and sets language and currency from it. */
  locateMe?: () => Promise<CountryCode | null>;
  /** Changes when a dictionary finishes loading, so memoised screens redraw their text. */
  textVersion?: number;
}

export const DEFAULT_MARKET: MarketContextValue = {
  country: 'SL',
  currency: 'SLE',
  language: 'en',
  rates: null,
  ratesAsOf: null,
  ratesSource: null,
  launched: LAUNCHED_COUNTRIES,
};

const MarketContext = createContext<MarketContextValue>(DEFAULT_MARKET);

export function MarketProvider({ value, children }: { value: MarketContextValue; children: React.ReactNode }) {
  return <MarketContext.Provider value={value}>{children}</MarketContext.Provider>;
}

export function useMarket(): MarketContextValue {
  return useContext(MarketContext);
}

/** Every place an order can go: Sierra Leone's delivery areas, then the other 15 countries. */
export const ALL_DESTINATIONS: LocationNode[] = [...SIERRA_LEONE_LOCATIONS, ...sellerDeliveryDestinations()];

/** The market a delivery destination puts the shopper in. */
export function marketForLocation(location: LocationNode, base: Omit<MarketContextValue, 'country' | 'currency'>): MarketContextValue {
  const country = location.country ?? destinationCountry(location.id);
  const currency = base.currencyChoice ?? currencyOf(base.locatedCountry ?? country);
  return { ...base, country, currency };
}

/** "🇳🇬 Nigeria" for a country destination, "Freetown" for a Sierra Leone delivery area. */
export function deliveryLabel(location: LocationNode, language: LanguageCode = activeLanguage()): string {
  const country = location.country ?? destinationCountry(location.id);
  if (country !== 'SL' || location.country) {
    return `${countryInfo(country).flag} ${countryName(country, language)}`;
  }
  return location.name.split('(')[0].trim();
}

/** A listing's price as text in its own currency: "SLE 15,000", "₦95,000". */
export function useListingPrice(item: { priceSLE: number; country?: unknown; currency?: unknown }) {
  const market = useMarket();
  const currency = listingCurrency(item);
  return {
    currency,
    country: listingCountry(item),
    text: formatMoney(item.priceSLE, currency, market.language),
    /** "≈ ₦5,860" when the shopper's currency differs and a rate is known. */
    estimate: priceEstimate(item.priceSLE, currency, market.currency, market.rates, market.language),
  };
}

/** The estimate line for any amount, in the shopper's currency, or null. */
export function useEstimate(amount: number, currency: CurrencyCode): string | null {
  const market = useMarket();
  return priceEstimate(amount, currency, market.currency, market.rates, market.language);
}

/** An amount and, beneath it, the estimate in the shopper's currency when it differs. */
export function Money({
  amount,
  currency,
  className,
  estimateClassName = 'block text-[10px] font-medium text-[#5B6874] dark:text-slate-400',
  withEstimate = true,
}: {
  amount: number;
  currency: CurrencyCode;
  className?: string;
  estimateClassName?: string;
  withEstimate?: boolean;
}) {
  const market = useMarket();
  const estimate = withEstimate ? priceEstimate(amount, currency, market.currency, market.rates, market.language) : null;
  return (
    <>
      <span className={className}>{formatMoney(amount, currency, market.language)}</span>
      {estimate && (
        <span className={estimateClassName} title="Estimate in your currency at today's rate">
          {estimate}
        </span>
      )}
    </>
  );
}

/** The country a basket is delivered in: its items' country, or the shopper's when empty. */
export function basketCountry(items: Array<{ product: { country?: unknown } }>, fallback: CountryCode): CountryCode {
  return items.length ? listingCountry(items[0].product) : fallback;
}

/**
 * Where a basket is delivered. A Sierra Leone basket uses the shopper's Sierra Leone
 * delivery area (or Freetown when they are shopping from another country, changeable at
 * checkout); a basket from elsewhere goes to that country's seller delivery.
 */
export function destinationForBasket(
  items: Array<{ product: { country?: unknown } }>,
  currentLocation: LocationNode,
): LocationNode {
  const shopperCountry = currentLocation.country ?? destinationCountry(currentLocation.id);
  const country = basketCountry(items, shopperCountry);
  if (country === shopperCountry) return currentLocation;
  if (country === 'SL') return SIERRA_LEONE_LOCATIONS[0];
  return ALL_DESTINATIONS.find((location) => location.country === country) ?? currentLocation;
}

/**
 * A market's own listings, stores or technicians. Each launched country is its own
 * market, so everything from another country is left out. The same array comes back when
 * nothing is left out, so screens built from it do not redraw for nothing.
 */
export function inMarket<T extends { country?: unknown }>(items: T[], country: CountryCode): T[] {
  const own = items.filter((item) => listingCountry(item) === country);
  return own.length === items.length ? items : own;
}

/** A saved delivery destination, unless it is in a country ABU has not launched in. */
export function savedDestination(
  savedId: string | null,
  launched: readonly CountryCode[] = LAUNCHED_COUNTRIES,
): LocationNode | undefined {
  const saved = savedId ? ALL_DESTINATIONS.find((location) => location.id === savedId) : undefined;
  if (!saved) return undefined;
  return isLaunched(saved.country ?? destinationCountry(saved.id), launched) ? saved : undefined;
}

/** Where a first page load puts the shopper, decided once the visitor's country is known. */
export interface Arrival {
  /** The destination to shop in: the saved one, or a new market. Null: Sierra Leone's default or detected area. */
  location: LocationNode | null;
  /** Whether `location` is new: remember it and tell the shopper. */
  isNew: boolean;
  /** The country whose language the shop switches to, unless the shopper chose one. */
  languageCountry: CountryCode | null;
  /** Show the coming-soon page: the visitor is from this country and ABU has not launched there. */
  comingSoon: CountryCode | null;
  /** Ask the browser for a position, to pick the nearest Sierra Leone delivery area. */
  detectArea: boolean;
}

/**
 * The arrival rules. A saved choice in a launched market wins. A visitor from another
 * launched country starts in that country's market, in its currency and language. A
 * visitor from a country ABU has not launched in stays in the Sierra Leone shop and sees
 * the coming-soon page once, in their country's language. Everyone else (Sierra Leone,
 * abroad, unknown) gets their Sierra Leone delivery area from their position.
 */
export function arrivalFor({
  savedId,
  visitorCountry,
  launched = LAUNCHED_COUNTRIES,
  comingSoonSeen = null,
}: {
  savedId: string | null;
  visitorCountry: CountryCode | null;
  launched?: readonly CountryCode[];
  comingSoonSeen?: CountryCode | null;
}): Arrival {
  const notLaunched = visitorCountry !== null && !isLaunched(visitorCountry, launched);
  const comingSoon = notLaunched && comingSoonSeen !== visitorCountry ? visitorCountry : null;
  const saved = savedDestination(savedId, launched);
  if (saved) {
    return { location: saved, isNew: false, languageCountry: null, comingSoon, detectArea: false };
  }
  if (notLaunched) {
    return { location: null, isNew: false, languageCountry: visitorCountry, comingSoon, detectArea: false };
  }
  if (visitorCountry && visitorCountry !== HOME_COUNTRY) {
    return {
      location: sellerDeliveryDestination(visitorCountry),
      isNew: true,
      languageCountry: visitorCountry,
      comingSoon: null,
      detectArea: false,
    };
  }
  return { location: null, isNew: false, languageCountry: null, comingSoon: null, detectArea: true };
}

const COMING_SOON_STORAGE_KEY = 'abu_coming_soon_seen';

/** The country whose coming-soon page the visitor already closed, if any. */
export function readComingSoonSeen(): CountryCode | null {
  try {
    const value = typeof localStorage === 'undefined' ? null : localStorage.getItem(COMING_SOON_STORAGE_KEY);
    return isCountryCode(value) ? value : null;
  } catch {
    return null;
  }
}

export function saveComingSoonSeen(country: CountryCode): void {
  try {
    localStorage.setItem(COMING_SOON_STORAGE_KEY, country);
  } catch {
    // Private mode or a full quota: the page shows again next visit, and closes the same way.
  }
}
