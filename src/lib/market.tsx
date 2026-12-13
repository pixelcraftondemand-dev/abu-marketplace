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
  listingCountry,
  listingCurrency,
  priceEstimate,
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
  /** Switches the shop language and remembers the choice. */
  setLanguage?: (language: LanguageCode) => void;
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
  return { ...base, country, currency: currencyOf(country) };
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
  estimateClassName = 'block text-[10px] font-medium text-[#5A6872] dark:text-slate-400',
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
