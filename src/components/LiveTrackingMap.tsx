import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { LocateFixed, Route } from 'lucide-react';
import { t } from '../lib/i18n';
import { MAP_TILES } from '../lib/mapTiles';
import { glidePath, headingWest, pointAlong, usableFixes, type MapPoint } from '../lib/riderGlide';
import type { RiderPositionPoint } from '../services/api';

interface LiveTrackingMapProps {
  /** Oldest first, as returned by the tracking endpoint. */
  positions: RiderPositionPoint[];
  riderName?: string | null;
  /** Where the parcel is going: the buyer's own spot when they showed it, else their area. */
  destination?: MapPoint | null;
  /** The rider is on the road now, so open close up on them instead of on the whole way. */
  live?: boolean;
  className?: string;
}

/** 'street' stays close up on the rider, 'whole' shows them and home, 'free' is wherever the buyer dragged it. */
type MapView = 'street' | 'whole' | 'free';

/** Close enough to read street names and see the rider travel along them. */
const STREET_ZOOM = 17;

/** Freetown, where every delivery run starts before the rider shares a live fix. */
const DEFAULT_CENTER: L.LatLngTuple = [8.484, -13.234];

/** A little longer than the gap between two looks, so the rider never stops between them. */
const GLIDE_MS = 6_500;

/** A rider on a motorbike, facing east; `is-west` turns them round. */
const RIDER_HTML = `<span class="abu-rider-bike"><svg viewBox="0 0 48 48" width="34" height="34" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="34" r="6" stroke="#002541" stroke-width="3.4"/><circle cx="37" cy="34" r="6" stroke="#002541" stroke-width="3.4"/><path d="M12 34h11l7-10h5l2 10M30 24l-2-5h5" stroke="#002541" stroke-width="3.4"/><path d="M15 26h12l-3 6H13z" fill="#00875A"/><path d="M5 14h11v10H5z" fill="#F59E0B"/><path d="M21 26l-1-10 8 5" stroke="#00875A" stroke-width="4.4"/><circle cx="21.5" cy="9.5" r="4.5" fill="#00875A"/></svg></span>`;
const HOME_HTML = `<svg viewBox="0 0 32 40" width="32" height="40" aria-hidden="true"><path d="M16 39s13-13.5 13-23A13 13 0 1 0 3 16c0 9.500 13 23 13 23z" fill="#D84315" stroke="#fff" stroke-width="2"/><path d="M9.500 16 16 10l6.500 6v6.500h-4.500v-4h-4v4H9.500z" fill="#fff"/></svg>`;

const latLng = (p: MapPoint): L.LatLngTuple => [p.lat, p.lon];

/**
 * The rider travelling on a street map, the way they came, and where they are going.
 * No key is needed; the basemap is configurable in lib/mapTiles.
 */
export const LiveTrackingMap: React.FC<LiveTrackingMapProps> = ({ positions, riderName, destination, live = false, className = '' }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const trailRef = useRef<L.Polyline | null>(null);
  const riderRef = useRef<L.Marker | null>(null);
  const homeRef = useRef<L.Marker | null>(null);
  const destRef = useRef<string | null>(null);
  const shownRef = useRef<MapPoint | null>(null);
  const lastSeenRef = useRef('');
  const frameRef = useRef(0);
  const zoomingRef = useRef(false);
  const viewRef = useRef<MapView>(live ? 'street' : 'whole');
  const [view, setView] = useState<MapView>(viewRef.current);

  const destLat = destination?.lat;
  const destLon = destination?.lon;

  const look = useCallback((next: MapView) => {
    viewRef.current = next;
    setView(next);
  }, []);

  /** Point the map at what the chosen view shows. */
  const frame = useCallback((animate: boolean) => {
    const map = mapRef.current;
    const rider = shownRef.current;
    if (!map || !rider || viewRef.current === 'free') return;
    if (viewRef.current === 'street') {
      map.setView(latLng(rider), STREET_ZOOM, { animate });
      return;
    }
    const points = [latLng(rider)];
    if (destLat !== undefined && destLon !== undefined) points.push([destLat, destLon]);
    map.fitBounds(L.latLngBounds(points), { maxZoom: 16, padding: [44, 44], animate });
  }, [destLat, destLon]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    const map = L.map(container, { zoomControl: true, attributionControl: true, scrollWheelZoom: false });
    L.tileLayer(MAP_TILES.url, { attribution: MAP_TILES.attribution, maxZoom: MAP_TILES.maxZoom }).addTo(map);
    map.setView(DEFAULT_CENTER, 12);
    map.on('dragstart', () => look('free'));
    map.on('zoomstart', () => { zoomingRef.current = true; });
    map.on('zoomend', () => { zoomingRef.current = false; });
    mapRef.current = map;

    // The map often mounts inside a dialog that is still settling, so re-measure it.
    const resize = () => map.invalidateSize();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    observer?.observe(container);

    return () => {
      observer?.disconnect();
      window.cancelAnimationFrame(frameRef.current);
      map.remove();
      mapRef.current = null;
      trailRef.current = null;
      riderRef.current = null;
      homeRef.current = null;
      shownRef.current = null;
      lastSeenRef.current = '';
    };
  }, [look]);

  useEffect(() => {
    const map = mapRef.current;
    const fixes = usableFixes(positions);
    if (!map || fixes.length === 0) return;
    const name = riderName || 'Courier';

    const points = fixes.map((f) => ({ lat: f.latitude, lon: f.longitude }));
    const newest = points[points.length - 1];
    const newestAt = fixes[fixes.length - 1].timestamp;
    const firstLook = !riderRef.current;

    if (!riderRef.current) {
      trailRef.current = L.polyline([], { color: '#00875A', weight: 5, opacity: 0.75 }).addTo(map);
      riderRef.current = L.marker(latLng(newest), {
        icon: L.divIcon({ className: 'abu-rider-marker', html: RIDER_HTML, iconSize: [46, 46], iconAnchor: [23, 23] }),
        title: name,
        alt: name,
        zIndexOffset: 1000,
        keyboard: false,
      }).addTo(map);
    }
    const marker = riderRef.current;
    const face = (from: MapPoint, to: MapPoint) => {
      const west = headingWest(from, to);
      if (west !== null) marker.getElement()?.classList.toggle('is-west', west);
    };
    const draw = (at: MapPoint, way: MapPoint[]) => {
      shownRef.current = at;
      marker.setLatLng(latLng(at));
      trailRef.current?.setLatLngs([...way, at].map(latLng));
      // Close up, the rider stays near the middle; on the whole way they only have to stay in sight.
      const margin = viewRef.current === 'street' ? -0.3 : -0.12;
      if (viewRef.current !== 'free' && !map.getBounds().pad(margin).contains(latLng(at))) map.panTo(latLng(at), { duration: 0.8 });
    };

    if (newestAt === lastSeenRef.current) return;
    const fresh = points.filter((_, i) => fixes[i].timestamp > lastSeenRef.current);
    const travelled = points.slice(0, points.length - fresh.length);
    lastSeenRef.current = newestAt;
    window.cancelAnimationFrame(frameRef.current);

    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const path = firstLook || still || !shownRef.current ? null : glidePath(shownRef.current, fresh);
    if (!path) {
      if (points.length > 1) face(points[points.length - 2], newest);
      shownRef.current = newest;
      if (firstLook) frame(false);
      draw(newest, points);
      return;
    }

    const began = performance.now();
    const step = (time: number) => {
      // Moving the marker while the map zooms would throw it to the wrong place; it catches up after.
      if (zoomingRef.current) {
        frameRef.current = window.requestAnimationFrame(step);
        return;
      }
      const fraction = Math.min(1, Math.max(0, (time - began) / GLIDE_MS));
      const at = pointAlong(path, fraction);
      face(shownRef.current ?? at, pointAlong(path, Math.min(1, fraction + 0.15)));
      // The road behind the marker grows as it passes each place.
      const passed = fresh.filter((_, i) => fraction >= 1 || fraction > (i + 1) / fresh.length);
      draw(at, [...travelled, ...passed]);
      if (fraction < 1) frameRef.current = window.requestAnimationFrame(step);
    };
    frameRef.current = window.requestAnimationFrame(step);
  }, [positions, riderName, frame]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const place = `${destLat},${destLon}`;
    const moved = destRef.current !== null && destRef.current !== place;
    destRef.current = place;
    homeRef.current?.remove();
    homeRef.current = null;
    if (destLat === undefined || destLon === undefined) return;
    homeRef.current = L.marker([destLat, destLon], {
      icon: L.divIcon({ className: 'abu-home-marker', html: HOME_HTML, iconSize: [32, 40], iconAnchor: [16, 39] }),
      keyboard: false,
    }).addTo(map);
    // The buyer just showed where they are, so let them see themselves and the rider together.
    if (moved) look('whole');
    if (viewRef.current === 'whole') frame(true);
  }, [destLat, destLon, frame, look]);

  return (
    <div className={`relative isolate z-0 ${className}`}>
      <div
        ref={containerRef}
        role="img"
        aria-label={riderName ? `Live map of ${riderName}'s delivery route` : 'Live map of the courier delivery route'}
        className="h-72 w-full sm:h-80"
      />
      {positions.length > 0 && (
        <button
          type="button"
          onClick={() => {
            look(view === 'street' ? 'whole' : 'street');
            frame(true);
          }}
          className="absolute bottom-7 left-1/2 z-[500] inline-flex h-11 -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#002541] px-4 text-xs font-bold text-white shadow-lg hover:bg-[#0B3B60]"
        >
          {view === 'street' ? <Route className="h-4 w-4" aria-hidden="true" /> : <LocateFixed className="h-4 w-4" aria-hidden="true" />}
          {view === 'street' ? t('See the whole way') : t('Follow the rider')}
        </button>
      )}
    </div>
  );
};

export default LiveTrackingMap;
