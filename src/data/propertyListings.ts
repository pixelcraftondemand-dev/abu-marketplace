import type { ListingKind, ListingPriceUnit, PropertyListing } from '../types.js';

export const LISTING_KIND_LABELS: Record<ListingKind, string> = {
  airbnb: 'Airbnb stay',
  estate: 'Estate & home',
  land: 'Land & plot',
  vehicle: 'Vehicle',
};

export const PRICE_UNIT_LABELS: Record<ListingPriceUnit, string> = {
  night: 'per night',
  month: 'per month',
  total: 'asking price',
};

/**
 * Homes, land, places to stay and vehicles whose owner asked ABU to show them. Nobody has yet, and
 * the page says so while this is empty. Add one only with what its owner really gave us: no paper,
 * badge, phone number or photo that nobody supplied.
 */
export const PROPERTY_LISTINGS: PropertyListing[] = [];
