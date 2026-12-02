/**
 * Automatic delivery-destination detection.
 *
 * Sierra Leone addresses are not reliable enough to geocode a street, but the
 * delivery network only has a handful of hubs. So the browser's position is
 * matched to the nearest hub with the haversine distance and that hub's
 * destination node is used. No third-party geocoding service and no API key.
 */
import type { LocationNode } from '../types';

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
