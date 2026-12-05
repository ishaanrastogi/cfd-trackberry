import type { StyleSpecification } from 'maplibre-gl';
import type { MapStyleId, ResolvedTheme } from '../types';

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
