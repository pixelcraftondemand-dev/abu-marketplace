import React, { useEffect, useRef } from 'react';
import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MAP_TILES } from '../lib/mapTiles';
import type { RiderPositionPoint } from '../services/api';

interface LiveTrackingMapProps {
  /** Oldest first, as returned by the tracking endpoint. */
  positions: RiderPositionPoint[];
  riderName?: string | null;
  className?: string;
}

/** Freetown, where every delivery run starts before the rider shares a live fix. */
const DEFAULT_CENTER: L.LatLngTuple = [8.484, -13.234];

const RIDER_MARKER_HTML = `<span style="display:block;width:18px;height:18px;border-radius:9999px;background:#00875A;border:3px solid #ffffff;box-shadow:0 0 0 4px rgba(0,135,90,0.3)"></span>`;

/**
 * A keyless Leaflet map of the courier's live position and the trail travelled so far.
 * The basemap is configurable in lib/mapTiles.
 */
export const LiveTrackingMap: React.FC<LiveTrackingMapProps> = ({
  positions,
  riderName,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const trailRef = useRef<L.Polyline | null>(null);
  const riderMarkerRef = useRef<L.Marker | null>(null);
  const hasCentredRef = useRef(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    const map = L.map(container, {
      zoomControl: true,
      attributionControl: true,
      scrollWheelZoom: false,
    });
    L.tileLayer(MAP_TILES.url, {
      attribution: MAP_TILES.attribution,
      maxZoom: MAP_TILES.maxZoom,
    }).addTo(map);
    map.setView(DEFAULT_CENTER, 12);
    mapRef.current = map;

    // The map often mounts inside a dialog that is still settling, so re-measure it.
    const resize = () => map.invalidateSize();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    observer?.observe(container);

    return () => {
      observer?.disconnect();
      map.remove();
      mapRef.current = null;
      trailRef.current = null;
      riderMarkerRef.current = null;
      hasCentredRef.current = false;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const points = positions
      .filter((position) => Number.isFinite(position.latitude) && Number.isFinite(position.longitude))
      .map((position) => [position.latitude, position.longitude] as L.LatLngTuple);

    if (points.length === 0) {
      trailRef.current?.setLatLngs([]);
      riderMarkerRef.current?.remove();
      riderMarkerRef.current = null;
      return;
    }

    if (!trailRef.current) {
      trailRef.current = L.polyline(points, { color: '#00875A', weight: 4, opacity: 0.75 }).addTo(map);
    } else {
      trailRef.current.setLatLngs(points);
    }

    const latest = points[points.length - 1];
    const icon = L.divIcon({
      className: 'abu-rider-marker',
      html: RIDER_MARKER_HTML,
      iconSize: [18, 18],
      iconAnchor: [9, 9],
    });

    if (!riderMarkerRef.current) {
      riderMarkerRef.current = L.marker(latest, { icon, title: riderName || 'Courier' }).addTo(map);
    } else {
      riderMarkerRef.current.setLatLng(latest);
      riderMarkerRef.current.setIcon(icon);
    }
    riderMarkerRef.current.bindTooltip(riderName ? `${riderName} (courier)` : 'Courier', {
      permanent: false,
      direction: 'top',
    });

    // Frame the whole trail once; afterwards only follow the rider if they leave the view.
    if (!hasCentredRef.current) {
      map.fitBounds(L.latLngBounds(points).pad(0.25), { maxZoom: 16 });
      hasCentredRef.current = true;
    } else if (!map.getBounds().contains(latest)) {
      map.panTo(latest);
    }
  }, [positions, riderName]);

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label={
        riderName
          ? `Live map of ${riderName}'s delivery route`
          : 'Live map of the courier delivery route'
      }
      className={`relative isolate z-0 h-56 w-full ${className}`}
    />
  );
};

export default LiveTrackingMap;
