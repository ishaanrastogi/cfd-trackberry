import type { StyleSpecification } from 'maplibre-gl';
import type { MapStyleId, ResolvedTheme } from '../types';
import { BETTER_DARK_MODE } from './config';

/**
 * Map tile providers
 * ------------------
 * Standard & Dark: OpenFreeMap (https://openfreemap.org) — free vector tiles built from
 *   OpenStreetMap data, no API key, no registration. Attribution is required and shown on the map.
 *   Bulk/offline downloading is limited by their terms; this app does not pre-fetch tiles.
 * Satellite / Hybrid: MapTiler (https://www.maptiler.com) — requires a (free tier available)
 *   API key restricted to your domain. Without a key the satellite option is disabled.
 *
 * The public tile.openstreetmap.org servers are NOT used: their usage policy forbids heavy use.
 */
export interface MapStyleOption {
  id: MapStyleId;
  label: string;
  requiresKey: boolean;
  description: string;
}

export const MAP_STYLES: MapStyleOption[] = [
  { id: 'auto', label: 'Auto', requiresKey: false, description: 'Matches the app theme (dark or light)' },
  { id: 'dark', label: 'Dark', requiresKey: false, description: 'Premium dark map (OpenFreeMap)' },
  { id: 'standard', label: 'Street', requiresKey: false, description: 'Standard street map (OpenFreeMap Liberty)' },
  { id: 'satellite', label: 'Satellite', requiresKey: true, description: 'Satellite hybrid (MapTiler key required)' },
];

export function styleUrl(id: MapStyleId, maptilerKey: string, theme: ResolvedTheme = 'dark'): string | StyleSpecification {
  const resolved = id === 'auto' ? (theme === 'light' ? 'standard' : 'dark') : id;
  switch (resolved) {
    case 'standard':
      return 'https://tiles.openfreemap.org/styles/liberty';
    case 'satellite':
      if (maptilerKey) return `https://api.maptiler.com/maps/hybrid/style.json?key=${encodeURIComponent(maptilerKey)}`;
      return 'https://tiles.openfreemap.org/styles/dark';
    case 'dark':
    default:
      return 'https://tiles.openfreemap.org/styles/dark';
  }
}

/**
 * Plain map with no tiles, used when there is no internet and the street map can't load.
 * The route line, accuracy circle and car marker still draw on it, so you can see where you drove.
 */
export function offlineStyle(theme: ResolvedTheme = 'dark'): StyleSpecification {
  return {
    version: 8,
    sources: {},
    layers: [{ id: 'background', type: 'background', paint: { 'background-color': theme === 'light' ? '#e9eaec' : '#17181b' } }],
  };
}

/** Brighter roads, labels and land on the OpenFreeMap dark style, so the map reads clearly at night. */
const DARK_MAP_PAINT: [string, string, string | number][] = [
  ['background', 'background-color', '#17181b'],
  ['water', 'fill-color', '#1d2733'],
  ['waterway', 'line-color', '#243241'],
  ['landuse_residential', 'fill-color', '#1c1d21'],
  ['landcover_wood', 'fill-color', '#1c231f'],
  ['landuse_park', 'fill-color', '#1c251f'],
  ['building', 'fill-color', '#24252a'],
  ['highway_path', 'line-color', '#3c3f46'],
  ['highway_minor', 'line-color', '#40434b'],
  ['highway_major_casing', 'line-color', 'rgba(140,143,152,0.9)'],
  ['highway_major_inner', 'line-color', '#5b5e66'],
  ['highway_major_subtle', 'line-color', '#4d5058'],
  ['highway_motorway_casing', 'line-color', 'rgba(170,173,182,0.95)'],
  ['highway_motorway_subtle', 'line-color', '#4d5058'],
  ['railway', 'line-color', '#3d3e43'],
  ['railway_minor', 'line-color', '#3d3e43'],
  ['railway_transit', 'line-color', '#3d3e43'],
  ['highway_name_other', 'text-color', '#b3b6bd'],
  ['highway_name_motorway', 'text-color', '#d0d2d8'],
  ['water_name', 'text-color', '#8fa0b3'],
  ['place_other', 'text-color', '#c3c6cc'],
  ['place_suburb', 'text-color', '#c3c6cc'],
  ['place_village', 'text-color', '#c3c6cc'],
  ['place_town', 'text-color', '#d4d6db'],
  ['place_city', 'text-color', '#e1e3e7'],
  ['place_city_large', 'text-color', '#e1e3e7'],
];
const DARK_LABELS = ['highway_name_other', 'highway_name_motorway', 'water_name', 'place_other', 'place_suburb', 'place_village', 'place_town', 'place_city', 'place_city_large'];

/** Call on every 'style.load'. Only touches the dark street map in dark mode (BETTER_DARK_MODE). */
export function brightenDarkMap(map: { getLayer(id: string): unknown; setPaintProperty(id: string, p: string, v: unknown): void }, id: MapStyleId, theme: ResolvedTheme) {
  if (!BETTER_DARK_MODE) return;
  const resolved = id === 'auto' ? (theme === 'light' ? 'standard' : 'dark') : id;
  if (resolved !== 'dark') return;
  for (const [layer, prop, value] of DARK_MAP_PAINT) {
    if (!map.getLayer(layer)) continue;
    try { map.setPaintProperty(layer, prop, value); } catch { /* layer changed upstream: skip */ }
  }
  for (const layer of DARK_LABELS) {
    if (!map.getLayer(layer)) continue;
    try { map.setPaintProperty(layer, 'text-halo-color', 'rgba(10,10,12,0.9)'); map.setPaintProperty(layer, 'text-halo-width', 1.4); } catch { /* skip */ }
  }
}
