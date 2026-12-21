/**
 * Automatic delivery-destination detection.
 *
 * Sierra Leone addresses are not reliable enough to geocode a street, but the
 * delivery network only has a handful of hubs. So the browser's position is
 * matched to the nearest hub with the haversine distance and that hub's
 * destination node is used. No third-party geocoding service and no API key.
 */
import type { LocationNode } from '../types';
import type { CountryCode } from './westAfrica';

/** Where each delivery hub sits, keyed by the location id used by the catalogue. */
export const DELIVERY_HUB_COORDINATES: Record<string, { lat: number; lon: number }> = {
  'freetown-central': { lat: 8.484, lon: -13.234 },
  'freetown-west': { lat: 8.48, lon: -13.27 },
  'freetown-east': { lat: 8.474, lon: -13.197 },
  waterloo: { lat: 8.338, lon: -13.07 },
  'bo-city': { lat: 7.9647, lon: -11.7383 },
  makeni: { lat: 8.8833, lon: -12.05 },
  kenema: { lat: 7.8767, lon: -11.185 },
  kono: { lat: 8.6, lon: -10.9667 },
};

/**
 * A visitor far outside the delivery network (abroad, or a country border town)
 * keeps the default destination instead of being assigned a random province.
 */
const MAX_MATCH_KM = 150;
const GEOLOCATION_TIMEOUT_MS = 8_000;
/** One cached position per session is enough; it is only used for the hub match. */
const GEOLOCATION_MAX_AGE_MS = 10 * 60 * 1000;

export const SAVED_LOCATION_STORAGE_KEY = 'abu.deliveryLocationId';

function toRadians(value: number) {
  return (value * Math.PI) / 180;
}

/** Great-circle distance in kilometres. */
export function distanceKm(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
): number {
  const earthRadiusKm = 6371;
  const dLat = toRadians(b.lat - a.lat);
  const dLon = toRadians(b.lon - a.lon);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * earthRadiusKm * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The delivery node closest to a position, or null when the position is off-network. */
export function nearestDeliveryLocation(
  locations: LocationNode[],
  position: { lat: number; lon: number },
  maxKm: number = MAX_MATCH_KM,
): LocationNode | null {
  let best: LocationNode | null = null;
  let bestKm = Infinity;
  for (const location of locations) {
    const hub = DELIVERY_HUB_COORDINATES[location.id];
    if (!hub) continue;
    const km = distanceKm(position, hub);
    if (km < bestKm) {
      bestKm = km;
      best = location;
    }
  }
  return best && bestKm <= maxKm ? best : null;
}

/**
 * Asks the browser for a position. Resolves null when geolocation is missing,
 * refused, unavailable or slow, so a shopper is never blocked on the permission
 * prompt: they simply keep the manual destination picker.
 */
export function detectCoordinates(): Promise<{ lat: number; lon: number } | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({ lat: position.coords.latitude, lon: position.coords.longitude }),
      () => resolve(null),
      {
        enableHighAccuracy: false,
        timeout: GEOLOCATION_TIMEOUT_MS,
        maximumAge: GEOLOCATION_MAX_AGE_MS,
      },
    );
  });
}

/** The delivery node for the visitor's current position, or null if none applies. */
export async function detectDeliveryLocation(
  locations: LocationNode[],
): Promise<LocationNode | null> {
  const position = await detectCoordinates();
  if (!position) return null;
  return nearestDeliveryLocation(locations, position);
}

/** A destination the shopper picked (or detection already resolved) earlier. */
export function readSavedLocationId(): string | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    return localStorage.getItem(SAVED_LOCATION_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function saveLocationId(id: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(SAVED_LOCATION_STORAGE_KEY, id);
  } catch {
    // Private mode or a full quota: detection just runs again next visit.
  }
}

/**
 * Towns across West Africa, a few per country, to tell which country a position is in
 * without sending it anywhere: the nearest town's country wins. Border towns can be off by
 * one country; the shopper can always change it.
 */
const COUNTRY_TOWNS: ReadonlyArray<[CountryCode, number, number]> = [
  ['SL', 8.48, -13.23], ['SL', 7.96, -11.74], ['SL', 7.88, -11.19], ['SL', 8.88, -12.04], ['SL', 8.64, -10.97], ['SL', 9.59, -11.55],
  ['GN', 9.64, -13.58], ['GN', 10.06, -12.87], ['GN', 11.32, -12.28], ['GN', 10.38, -9.31], ['GN', 7.75, -8.82], ['GN', 10.94, -14.29], ['GN', 10.04, -10.74],
  ['LR', 6.3, -10.8], ['LR', 7.0, -9.47], ['LR', 5.88, -10.05], ['LR', 6.07, -8.13], ['LR', 4.38, -7.72], ['LR', 8.42, -9.75],
  ['CI', 5.36, -4.01], ['CI', 7.69, -5.03], ['CI', 6.83, -5.29], ['CI', 9.46, -5.63], ['CI', 7.41, -7.55], ['CI', 4.75, -6.64], ['CI', 9.51, -7.56], ['CI', 8.04, -2.8],
  ['GH', 5.6, -0.19], ['GH', 6.69, -1.62], ['GH', 9.4, -0.84], ['GH', 4.9, -1.76], ['GH', 6.6, 0.47], ['GH', 10.79, -0.85], ['GH', 10.06, -2.5], ['GH', 7.34, -2.33],
  ['TG', 6.13, 1.22], ['TG', 8.98, 1.13], ['TG', 9.55, 1.19], ['TG', 7.53, 1.13], ['TG', 10.86, 0.21],
  ['BJ', 6.37, 2.43], ['BJ', 6.5, 2.6], ['BJ', 9.34, 2.63], ['BJ', 7.18, 1.99], ['BJ', 10.3, 1.38], ['BJ', 11.13, 2.94],
  ['NG', 6.52, 3.38], ['NG', 9.08, 7.4], ['NG', 12.0, 8.52], ['NG', 7.38, 3.95], ['NG', 4.82, 7.03], ['NG', 6.45, 7.5], ['NG', 10.52, 7.44],
  ['NG', 11.83, 13.15], ['NG', 13.06, 5.24], ['NG', 9.9, 8.86], ['NG', 6.34, 5.63], ['NG', 4.95, 8.32], ['NG', 8.5, 4.55], ['NG', 9.2, 12.48],
  ['NE', 13.51, 2.11], ['NE', 13.81, 8.99], ['NE', 13.5, 7.1], ['NE', 16.97, 7.99], ['NE', 14.89, 5.27], ['NE', 13.05, 3.19], ['NE', 13.32, 12.61],
  ['BF', 12.37, -1.52], ['BF', 11.18, -4.3], ['BF', 12.25, -2.36], ['BF', 13.58, -2.42], ['BF', 12.06, 0.36], ['BF', 14.03, -0.03], ['BF', 10.63, -4.76],
  ['ML', 12.64, -8.0], ['ML', 11.32, -5.67], ['ML', 13.43, -6.27], ['ML', 14.49, -4.19], ['ML', 14.45, -11.44], ['ML', 16.27, -0.04], ['ML', 16.77, -3.01], ['ML', 18.44, 1.41],
  ['SN', 14.72, -17.47], ['SN', 14.79, -16.93], ['SN', 16.03, -16.49], ['SN', 14.15, -16.07], ['SN', 12.58, -16.27], ['SN', 13.77, -13.67], ['SN', 14.86, -15.88],
  ['GM', 13.45, -16.58], ['GM', 13.44, -16.68], ['GM', 13.27, -16.65], ['GM', 13.57, -15.6], ['GM', 13.31, -14.21], ['GM', 13.54, -14.77],
  ['GW', 11.86, -15.6], ['GW', 12.17, -14.66], ['GW', 12.28, -14.22], ['GW', 12.27, -16.17], ['GW', 11.59, -15.0],
  ['CV', 14.93, -23.51], ['CV', 16.89, -24.98], ['CV', 16.76, -22.95],
  ['MR', 18.08, -15.98], ['MR', 20.94, -17.04], ['MR', 16.62, -11.4], ['MR', 20.52, -13.05], ['MR', 16.62, -7.26], ['MR', 16.51, -15.81], ['MR', 22.73, -12.47],
];

/** The West African country a position is in, or null when it is far from all of them. */
export function countryAt(position: { lat: number; lon: number }, maxKm = 500): CountryCode | null {
  let best: CountryCode | null = null;
  let bestKm = Infinity;
  for (const [country, lat, lon] of COUNTRY_TOWNS) {
    const km = distanceKm(position, { lat, lon });
    if (km < bestKm) {
      bestKm = km;
      best = country;
    }
  }
  return bestKm <= maxKm ? best : null;
}

export const LOCATED_COUNTRY_STORAGE_KEY = 'abu_located_country';

/** The country the shopper's own location put them in, once they allowed it. */
export function readLocatedCountry(): CountryCode | null {
  try {
    const value = typeof localStorage === 'undefined' ? null : localStorage.getItem(LOCATED_COUNTRY_STORAGE_KEY);
    return value && COUNTRY_TOWNS.some(([code]) => code === value) ? (value as CountryCode) : null;
  } catch {
    return null;
  }
}

export function saveLocatedCountry(country: CountryCode): void {
  try {
    localStorage.setItem(LOCATED_COUNTRY_STORAGE_KEY, country);
  } catch {
    // Located again next visit.
  }
}
