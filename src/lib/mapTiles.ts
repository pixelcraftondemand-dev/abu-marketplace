/**
 * The basemap used by every Leaflet map.
 *
 * OpenStreetMap is the default. Point VITE_MAP_TILE_URL at another raster provider
 * (for example a Google Maps tile endpoint or a self-hosted style) to swap it
 * without touching the map component; the attribution must travel with it.
 */
export interface MapTileConfig {
  url: string;
  attribution: string;
  maxZoom: number;
}

export const MAP_TILES: MapTileConfig = {
  url: import.meta.env.VITE_MAP_TILE_URL || 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
  attribution:
    import.meta.env.VITE_MAP_TILE_ATTRIBUTION ||
    '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
  maxZoom: 19,
};
