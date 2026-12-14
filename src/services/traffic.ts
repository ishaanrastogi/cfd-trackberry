import type { TrafficApiVersion, TrafficProvider } from '../types';

/**
 * Traffic integration: HERE (default, free Base plan) or TomTom.
 *
 * TomTom Traffic integration (Traffic Flow + Traffic Incidents).
 *
 * Tiles:
 *  - v1 (TomTom Maps):   /traffic/map/4/tile/flow/relative0-dark/{z}/{x}/{y}.png
 *                        /traffic/map/4/tile/incidents/s0-dark/{z}/{x}/{y}.png?t=-1
 *  - Orbis (v2):         /maps/orbis/traffic/flow/raster/tile/{z}/{x}/{y}?apiVersion=2&style=dark
 *                        /maps/orbis/traffic/incidents/raster/tile/{z}/{x}/{y}?apiVersion=2&style=dark
 * Incident list: /traffic/services/5/incidentDetails (bbox query).
 *
 * The "relative0" flow style colours roads relative to free-flow speed:
 * green = free flow, orange/yellow = moderate, red = heavy, dark red = severe / stationary.
 *
 * No traffic data is ever generated locally. If no key/proxy is configured, traffic is disabled.
 */

export interface TrafficConfig {
  /** Which traffic provider to use. Missing means TomTom (the original provider). */
  provider?: TrafficProvider;
  key: string;
  /** TomTom only: a proxy that adds the secret server-side. */
  proxyUrl: string;
  /** TomTom only: v1 or Orbis. */
  version: TrafficApiVersion;
}

export const isHere = (c: TrafficConfig) => c.provider === 'here';

export function isTrafficConfigured(c: TrafficConfig): boolean {
  if (isHere(c)) return Boolean(c.key);
  return Boolean(c.key || c.proxyUrl);
}

export function providerName(c: TrafficConfig): string {
  return isHere(c) ? 'HERE' : 'TomTom';
}

/** Raster incident tiles exist only at TomTom; HERE incidents are drawn from the incident list instead. */
export function hasIncidentTiles(c: TrafficConfig): boolean {
  return !isHere(c);
}

// ---- HERE (Traffic Raster Tile API v3 + Traffic API v7) ----
// Flow tiles: https://traffic.maps.hereapi.com/v3/flow/mc/{z}/{x}/{y}/png8?size=256&apiKey=...
// Incidents:  https://data.traffic.hereapi.com/v7/incidents?in=bbox:w,s,e,n&locationReferencing=shape&apiKey=...
// Flow check: https://data.traffic.hereapi.com/v7/flow?in=circle:lat,lng;r=150&locationReferencing=none&apiKey=...
const HERE_TILES = 'https://traffic.maps.hereapi.com';
const HERE_DATA = 'https://data.traffic.hereapi.com';
const hereKey = (c: TrafficConfig) => `apiKey=${encodeURIComponent(c.key)}`;

export function hereFlowTileUrl(c: TrafficConfig, bust: number): string {
  return `${HERE_TILES}/v3/flow/mc/{z}/{x}/{y}/png8?size=256&r=${bust}&${hereKey(c)}`;
}

function base(c: TrafficConfig): string {
  return (c.proxyUrl || 'https://api.tomtom.com').replace(/\/+$/, '');
}

function withKey(url: string, c: TrafficConfig): string {
  if (c.proxyUrl || !c.key) return url;
  return `${url}${url.includes('?') ? '&' : '?'}key=${encodeURIComponent(c.key)}`;
}

/** Tile URL templates. `bust` changes on each refresh so tiles are re-requested. */
export function flowTileUrl(c: TrafficConfig, bust: number): string {
  if (isHere(c)) return hereFlowTileUrl(c, bust);
  if (c.version === 'orbis')
    return withKey(`${base(c)}/maps/orbis/traffic/flow/raster/tile/{z}/{x}/{y}?apiVersion=2&style=dark&tileSize=256&r=${bust}`, c);
  return withKey(`${base(c)}/traffic/map/4/tile/flow/relative0-dark/{z}/{x}/{y}.png?tileSize=256&r=${bust}`, c);
}

export function incidentTileUrl(c: TrafficConfig, bust: number): string {
  if (c.version === 'orbis')
    return withKey(`${base(c)}/maps/orbis/traffic/incidents/raster/tile/{z}/{x}/{y}?apiVersion=2&style=dark&r=${bust}`, c);
  return withKey(`${base(c)}/traffic/map/4/tile/incidents/s0-dark/{z}/{x}/{y}.png?t=-1&r=${bust}`, c);
}

export interface TrafficIncident {
  id: string;
  category: string;
  magnitude: number; // 0 unknown, 1 minor, 2 moderate, 3 major, 4 undefined
  description: string;
  from: string;
  to: string;
  delayS: number | null;
  lengthM: number | null;
  startTime: string | null;
  lastReportTime: string | null;
  roads: string[];
  coordinates: [number, number] | null;
}

const ICON_CATEGORY: Record<number, string> = {
  0: 'Unknown', 1: 'Accident', 2: 'Fog', 3: 'Dangerous conditions', 4: 'Rain', 5: 'Ice', 6: 'Jam',
  7: 'Lane closed', 8: 'Road closed', 9: 'Road works', 10: 'Wind', 11: 'Flooding', 14: 'Broken down vehicle',
};

export class TrafficError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** Fetch current incidents in a bounding box [minLon,minLat,maxLon,maxLat] (max ~10,000 km²). */
export async function fetchIncidents(c: TrafficConfig, bbox: [number, number, number, number], signal?: AbortSignal): Promise<TrafficIncident[]> {
  if (isHere(c)) return fetchHereIncidents(c, bbox, signal);
  const fields = '{incidents{type,geometry{type,coordinates},properties{id,iconCategory,magnitudeOfDelay,events{description,code},startTime,endTime,from,to,length,delay,roadNumbers,lastReportTime}}}';
  const params = new URLSearchParams({
    bbox: bbox.map((n) => n.toFixed(5)).join(','),
    fields,
    language: 'en-GB',
    timeValidityFilter: 'present',
  });
  const url = withKey(`${base(c)}/traffic/services/5/incidentDetails?${params.toString()}`, c);
  const res = await fetch(url, { signal });
  if (!res.ok) throw new TrafficError(describeHttp(res.status), res.status);
  const json = (await res.json()) as { incidents?: RawIncident[] };
  return (json.incidents ?? []).map(parseIncident);
}

interface RawIncident {
  geometry?: { type: string; coordinates: unknown };
  properties?: {
    id?: string; iconCategory?: number; magnitudeOfDelay?: number; events?: { description?: string }[];
    startTime?: string; from?: string; to?: string; length?: number; delay?: number; roadNumbers?: string[]; lastReportTime?: string;
  };
}

function parseIncident(r: RawIncident, i: number): TrafficIncident {
  const p = r.properties ?? {};
  let coord: [number, number] | null = null;
  const g = r.geometry;
  if (g?.type === 'Point' && Array.isArray(g.coordinates)) coord = g.coordinates as [number, number];
  else if (g?.type === 'LineString' && Array.isArray(g.coordinates) && g.coordinates.length) coord = (g.coordinates as [number, number][])[0];
  return {
    id: p.id ?? `inc_${i}`,
    category: ICON_CATEGORY[p.iconCategory ?? 0] ?? 'Incident',
    magnitude: p.magnitudeOfDelay ?? 0,
    description: p.events?.map((e) => e.description).filter(Boolean).join('; ') || ICON_CATEGORY[p.iconCategory ?? 0] || 'Incident',
    from: p.from ?? '',
    to: p.to ?? '',
    delayS: p.delay ?? null,
    lengthM: p.length ?? null,
    startTime: p.startTime ?? null,
    lastReportTime: p.lastReportTime ?? null,
    roads: p.roadNumbers ?? [],
    coordinates: coord,
  };
}

// ---- HERE incidents ----
interface HereIncident {
  location?: { description?: { value?: string }; length?: number; shape?: { links?: { points?: { lat: number; lng: number }[] }[] } };
  incidentDetails?: {
    id?: string; type?: string; criticality?: string; roadClosed?: boolean;
    summary?: { value?: string }; description?: { value?: string };
    startTime?: string; entryTime?: string;
  };
}

const HERE_TYPE: Record<string, string> = {
  accident: 'Accident', congestion: 'Jam', construction: 'Road works', disabledVehicle: 'Broken down vehicle',
  massTransit: 'Public transport', plannedEvent: 'Planned event', roadHazard: 'Dangerous conditions',
  roadClosure: 'Road closed', weather: 'Weather', laneRestriction: 'Lane closed', other: 'Incident',
};
const HERE_MAGNITUDE: Record<string, number> = { low: 1, minor: 1, major: 2, critical: 3 };

export function parseHereIncident(r: HereIncident, i: number): TrafficIncident {
  const d = r.incidentDetails ?? {};
  const first = r.location?.shape?.links?.[0]?.points?.[0];
  const type = HERE_TYPE[d.type ?? ''] ?? 'Incident';
  const category = d.roadClosed && d.type !== 'roadClosure' ? `${type} · road closed` : type;
  return {
    id: d.id ?? `here_${i}`,
    category,
    magnitude: d.roadClosed ? 3 : HERE_MAGNITUDE[d.criticality ?? ''] ?? 0,
    description: d.description?.value || d.summary?.value || category,
    from: r.location?.description?.value ?? '',
    to: '',
    delayS: null,
    lengthM: r.location?.length ?? null,
    startTime: d.startTime ?? null,
    lastReportTime: d.entryTime ?? null,
    roads: [],
    coordinates: first ? [first.lng, first.lat] : null,
  };
}

async function fetchHereIncidents(c: TrafficConfig, bbox: [number, number, number, number], signal?: AbortSignal): Promise<TrafficIncident[]> {
  const box = bbox.map((n) => n.toFixed(5)).join(',');
  const url = `${HERE_DATA}/v7/incidents?in=bbox:${box}&locationReferencing=shape&lang=en-GB&${hereKey(c)}`;
  const res = await fetch(url, { signal });
  if (!res.ok) throw new TrafficError(describeHttp(res.status), res.status);
  const json = (await res.json()) as { results?: HereIncident[] };
  return (json.results ?? []).map(parseHereIncident);
}

async function testHereKey(c: TrafficConfig, lat: number, lon: number): Promise<{ ok: boolean; message: string }> {
  try {
    const url = `${HERE_DATA}/v7/flow?in=circle:${lat.toFixed(5)},${lon.toFixed(5)};r=150&locationReferencing=none&${hereKey(c)}`;
    const res = await fetch(url);
    if (!res.ok) return { ok: false, message: describeHttp(res.status) };
    const j = (await res.json()) as { results?: { currentFlow?: { speed?: number; freeFlow?: number; jamFactor?: number } }[] };
    const f = j.results?.find((r) => r.currentFlow?.speed != null)?.currentFlow;
    if (!f) return { ok: true, message: 'Key accepted. No road with traffic data found right here.' };
    const kmh = (ms?: number) => Math.round((ms ?? 0) * 3.6);
    return { ok: true, message: `Key accepted. Nearest road: ${kmh(f.speed)} km/h now vs ${kmh(f.freeFlow)} km/h free-flow (jam factor ${(f.jamFactor ?? 0).toFixed(1)} of 10).` };
  } catch (e) {
    return { ok: false, message: `Network error: ${(e as Error).message}` };
  }
}

export function describeHttp(status: number): string {
  if (status === 401 || status === 403) return 'Traffic API key rejected (invalid key, not authorised for this domain, or product not enabled).';
  if (status === 429) return 'Traffic API rate limit reached. Try a longer refresh interval.';
  if (status >= 500) return 'Traffic provider is temporarily unavailable.';
  return `Traffic request failed (HTTP ${status}).`;
}

/** Validate a key with one Flow Segment Data request at a point. */
export async function testTrafficKey(c: TrafficConfig, lat: number, lon: number): Promise<{ ok: boolean; message: string }> {
  if (isHere(c)) return testHereKey(c, lat, lon);
  try {
    const url = withKey(`${base(c)}/traffic/services/4/flowSegmentData/relative0/10/json?point=${lat.toFixed(5)},${lon.toFixed(5)}&unit=KMPH`, c);
    const res = await fetch(url);
    if (!res.ok) return { ok: false, message: describeHttp(res.status) };
    const j = (await res.json()) as { flowSegmentData?: { currentSpeed?: number; freeFlowSpeed?: number; confidence?: number } };
    const f = j.flowSegmentData;
    if (!f) return { ok: true, message: 'Key accepted. No flow segment found at this point.' };
    return { ok: true, message: `Key accepted. Nearest road: ${f.currentSpeed} km/h now vs ${f.freeFlowSpeed} km/h free-flow (confidence ${Math.round((f.confidence ?? 0) * 100)}%).` };
  } catch (e) {
    return { ok: false, message: `Network error: ${(e as Error).message}` };
  }
}

export type TrafficFreshness = 'unconfigured' | 'disabled' | 'offline' | 'loading' | 'live' | 'stale' | 'error';

/** Data is only called "live" if the last successful refresh is recent enough. */
export function trafficFreshness(opts: {
  configured: boolean; enabled: boolean; online: boolean; lastSuccess: number | null; lastError: string | null; refreshS: number; now?: number;
}): TrafficFreshness {
  if (!opts.configured) return 'unconfigured';
  if (!opts.enabled) return 'disabled';
  if (!opts.online) return opts.lastSuccess ? 'stale' : 'offline';
  if (opts.lastError && !opts.lastSuccess) return 'error';
  if (!opts.lastSuccess) return 'loading';
  const age = ((opts.now ?? Date.now()) - opts.lastSuccess) / 1000;
  if (age > opts.refreshS * 2 + 30) return 'stale';
  if (opts.lastError) return 'stale';
  return 'live';
}
