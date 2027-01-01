/**
 * Buyer-facing arithmetic for the order tracker: how far the courier is, roughly when
 * they arrive, whether the order is still on schedule, and how old the last GPS fix is.
 *
 * Kept pure (every function takes `now`) so the tracker and its tests agree on the
 * numbers. The destination is a delivery area's hub (Sierra Leone street addresses do not
 * geocode reliably), unless the buyer chose to show their own place on the map.
 */
import { DELIVERY_HUB_COORDINATES, distanceKm } from './deliveryLocation';

/** Roads wind; a straight line under-counts the distance a rider actually covers. */
const ROAD_FACTOR = 1.4;
/** Okada and keke through Freetown traffic, door to door. */
const CITY_SPEED_KMH = 18;
/** Upcountry runs on the highways between towns. */
const HIGHWAY_SPEED_KMH = 45;
const HIGHWAY_FROM_KM = 30;
/** Inside this, the rider is in the neighbourhood and a minute count would be noise. */
const ARRIVING_KM = 0.6;
/** The same, when the buyer's own place is known. */
const AT_THE_DOOR_KM = 0.1;
/** A phone that has not reported for this long has probably lost signal or data. */
export const STALE_FIX_MS = 5 * 60 * 1000;

export interface CourierEta {
  /** Road distance estimate in km, rounded to 0.1. */
  roadKm: number;
  /** Lower and upper minutes, or null when the rider is already arriving. */
  minutes: { min: number; max: number } | null;
  arriving: boolean;
}

/** Distance and arrival range from the courier's last fix to an area, or to an exact place. */
export function courierEta(
  position: { latitude: number; longitude: number } | null | undefined,
  destination: string | { lat: number; lon: number } | null | undefined,
): CourierEta | null {
  if (!position || !destination) return null;
  const exact = typeof destination !== 'string';
  const hub = typeof destination === 'string' ? DELIVERY_HUB_COORDINATES[destination] : destination;
  if (!hub || !Number.isFinite(position.latitude) || !Number.isFinite(position.longitude)) return null;
  const straight = distanceKm({ lat: position.latitude, lon: position.longitude }, hub);
  const roadKm = Math.round(straight * ROAD_FACTOR * 10) / 10;
  if (straight <= (exact ? AT_THE_DOOR_KM : ARRIVING_KM)) return { roadKm, minutes: null, arriving: true };
  const speed = roadKm >= HIGHWAY_FROM_KM ? HIGHWAY_SPEED_KMH : CITY_SPEED_KMH;
  const central = (roadKm / speed) * 60;
  // Traffic, stops and finding the house: give a range rather than a false precision.
  const min = Math.max(1, Math.round(central * 0.8));
  const max = Math.max(min + 2, Math.round(central * 1.3));
  return { roadKm, minutes: { min, max }, arriving: false };
}

/** "450 m", "1.2 km". */
export function formatRoad(km: number): string {
  return km < 1 ? `${Math.max(50, Math.round(km * 20) * 50)} m` : `${km} km`;
}

/** "3 min", "1 hr 10 min", "2 hr". */
export function formatMinutes(total: number): string {
  if (total < 60) return `${total} min`;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return rest === 0 ? `${hours} hr` : `${hours} hr ${rest} min`;
}

/** "just now", "4 min ago", "2 hr ago". */
export function formatAge(iso: string, now: number): string {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return '';
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.round(minutes / 60)} hr ago`;
}

export function isStaleFix(iso: string, now: number): boolean {
  const at = Date.parse(iso);
  return Number.isFinite(at) && now - at > STALE_FIX_MS;
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function dayLabel(date: Date, now: Date): string {
  if (sameDay(date, now)) return 'Today';
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  if (sameDay(date, tomorrow)) return 'Tomorrow';
  return date.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
}

function clock(date: Date): string {
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/**
 * A delivery window a buyer can plan around: "Today, 2:15 PM – 4:15 PM" for a same-day
 * run, "Tomorrow, 9:00 AM – Thu 10 Dec, 9:00 AM" across days. The old tracker printed two
 * identical dates for a two-hour window.
 */
export function formatDeliveryWindow(eta: { from: string; to: string }, now: number): string {
  const from = new Date(eta.from);
  const to = new Date(eta.to);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return '';
  const today = new Date(now);
  if (sameDay(from, to)) return `${dayLabel(from, today)}, ${clock(from)} – ${clock(to)}`;
  return `${dayLabel(from, today)}, ${clock(from)} – ${dayLabel(to, today)}, ${clock(to)}`;
}

export type ScheduleState = 'on_time' | 'due_soon' | 'late';

/** Compares now with the promised window, so "On schedule" is only said when it is true. */
export function scheduleState(eta: { from: string; to: string } | null | undefined, now: number): ScheduleState | null {
  if (!eta) return null;
  const to = Date.parse(eta.to);
  const from = Date.parse(eta.from);
  if (!Number.isFinite(to) || !Number.isFinite(from)) return null;
  if (now > to) return 'late';
  if (now >= from) return 'due_soon';
  return 'on_time';
}
