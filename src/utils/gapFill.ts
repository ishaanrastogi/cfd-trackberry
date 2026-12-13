// Fill in the distance driven while the app was in the background.
// Phone browsers stop sending GPS to a web page once you leave it, so when you come back there is a hole
// in the trip. We estimate the road distance across that hole instead of joining it with a straight line.

import { haversine } from './geo';

export type GapFillMethod = 'route' | 'detour' | 'straight';

export interface GapPoint { lat: number; lon: number; t: number }

/** Typical road "bendiness" (road distance ÷ straight-line distance) when the trip has too little data. */
export const DEFAULT_DETOUR = 1.3;
export const MIN_DETOUR = 1.1;
export const MAX_DETOUR = 1.5;
/** Below this straight-line distance (m) the car basically didn't move: no detour is added. */
export const STAYED_PUT_M = 50;
/** Fastest average believable across a gap (m/s), ~200 km/h. */
export const MAX_GAP_SPEED = 55;
/** Chord length (m) of the pieces of recorded path used to learn the trip's bendiness. */
const LEARN_CHORD_M = 300;

interface PathPoint { lat: number; lon: number; segment?: number; segmentDistance: number }

/**
 * Learn how bendy this trip's roads are from the parts that were recorded:
 * cut the path into pieces whose ends are ~300 m apart, and compare driven distance with the straight line.
 * Returns the median ratio, kept between 1.1 and 1.5. Falls back to 1.3 with too little data.
 */
export function learnDetourFactor(points: PathPoint[]): number {
  const ratios: number[] = [];
  let start = 0;
  let path = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[start], p = points[i];
    if ((p.segment ?? 0) !== (a.segment ?? 0)) { start = i; path = 0; continue; }
    path += p.segmentDistance;
    const chord = haversine(a.lat, a.lon, p.lat, p.lon);
    if (chord >= LEARN_CHORD_M) {
      ratios.push(path / chord);
      start = i;
      path = 0;
    }
  }
  if (ratios.length < 3) return DEFAULT_DETOUR;
  ratios.sort((x, y) => x - y);
  const m = ratios[Math.floor(ratios.length / 2)];
  return Math.min(MAX_DETOUR, Math.max(MIN_DETOUR, m));
}

export interface GapEstimate { distanceM: number; method: GapFillMethod; straightM: number }

/**
 * Best guess of the distance driven between `from` (last point before leaving the app) and `to` (first point after
 * coming back). Uses the road-routing distance when we have one, otherwise straight line × bendiness.
 * Never shorter than the straight line, never implies an average above ~200 km/h.
 */
export function estimateGap(from: GapPoint, to: GapPoint, detour: number, routedM?: number | null): GapEstimate {
  const straightM = haversine(from.lat, from.lon, to.lat, to.lon);
  if (straightM < STAYED_PUT_M) return { distanceM: straightM, method: 'straight', straightM };
  let distanceM: number;
  let method: GapFillMethod;
  // A road route shorter than the straight line, or more than 3× it, is not believable: ignore it.
  if (routedM != null && Number.isFinite(routedM) && routedM >= straightM * 0.98 && routedM <= straightM * 3) {
    distanceM = Math.max(straightM, routedM);
    method = 'route';
  } else {
    distanceM = straightM * detour;
    method = 'detour';
  }
  const awayS = Math.max(0, (to.t - from.t) / 1000);
  const cap = Math.max(straightM, awayS * MAX_GAP_SPEED);
  return { distanceM: Math.min(distanceM, cap), method, straightM };
}

/** Public OpenStreetMap routing server (OSRM). Only the two gap coordinates are sent. */
export const ROUTE_URL = 'https://router.project-osrm.org/route/v1/driving';

/** Driving distance (m) along roads between two points, or null when offline, slow (4 s) or failing. */
export async function fetchRouteDistance(from: GapPoint, to: GapPoint, timeoutMs = 4000): Promise<number | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const f = (p: GapPoint) => `${p.lon.toFixed(6)},${p.lat.toFixed(6)}`;
    const res = await fetch(`${ROUTE_URL}/${f(from)};${f(to)}?overview=false&alternatives=false&steps=false`, { signal: ctrl.signal });
    if (!res.ok) return null;
    const j = (await res.json()) as { code?: string; routes?: { distance?: number }[] };
    const d = j.code === 'Ok' ? j.routes?.[0]?.distance : undefined;
    return typeof d === 'number' && Number.isFinite(d) ? d : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
