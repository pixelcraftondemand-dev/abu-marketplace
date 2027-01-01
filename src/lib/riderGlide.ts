/**
 * Moving the rider's marker smoothly. The phone sends a place every few seconds; jumping from
 * one to the next looks broken, so the marker travels along the places in between instead.
 */
import { distanceKm } from './deliveryLocation';

export interface MapPoint {
  lat: number;
  lon: number;
}

/** Further than this between two places is a lost signal, not riding: jump there. */
const JUMP_KM = 1.5;

/** A fix this rough would throw the marker into the next street. */
const ROUGH_METRES = 100;

/** Drops rough fixes, unless they are all there is. */
export function usableFixes<T extends { latitude: number; longitude: number; accuracy: number | null }>(fixes: T[]): T[] {
  const real = fixes.filter((f) => Number.isFinite(f.latitude) && Number.isFinite(f.longitude));
  const sharp = real.filter((f) => f.accuracy === null || f.accuracy <= ROUGH_METRES);
  return sharp.length > 0 ? sharp : real.slice(-1);
}

/** The place `fraction` (0 to 1) of the way along a path, measured by distance, not by points. */
export function pointAlong(path: MapPoint[], fraction: number): MapPoint {
  const last = path[path.length - 1];
  const lengths = path.slice(1).map((p, i) => distanceKm(path[i], p));
  const total = lengths.reduce((a, b) => a + b, 0);
  if (fraction >= 1 || total === 0) return last;
  let left = Math.max(0, fraction) * total;
  for (let i = 0; i < lengths.length; i += 1) {
    if (left <= lengths[i] && lengths[i] > 0) {
      const part = left / lengths[i];
      return { lat: path[i].lat + (path[i + 1].lat - path[i].lat) * part, lon: path[i].lon + (path[i + 1].lon - path[i].lon) * part };
    }
    left -= lengths[i];
  }
  return last;
}

/**
 * What the marker should travel: from where it is drawn now, through every new place, to the
 * newest. Null when there is nothing to travel, or the gap is too big to pretend it was ridden.
 */
export function glidePath(shownAt: MapPoint, fresh: MapPoint[]): MapPoint[] | null {
  if (fresh.length === 0) return null;
  const path = [shownAt, ...fresh];
  const steps = path.slice(1).map((p, i) => distanceKm(path[i], p));
  if (steps.some((km) => km > JUMP_KM)) return null;
  return steps.reduce((a, b) => a + b, 0) > 0.002 ? path : null;
}

/** Which way the rider faces: true when heading west. Null when they barely moved. */
export function headingWest(from: MapPoint, to: MapPoint): boolean | null {
  const metresEast = (to.lon - from.lon) * 111_320 * Math.cos((to.lat * Math.PI) / 180);
  return Math.abs(metresEast) < 4 ? null : metresEast < 0;
}
