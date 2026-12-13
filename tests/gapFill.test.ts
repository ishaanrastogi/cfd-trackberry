import { afterEach, describe, expect, it, vi } from 'vitest';
import { destination, haversine } from '../src/utils/geo';
import { DEFAULT_DETOUR, MAX_DETOUR, MIN_DETOUR, estimateGap, fetchRouteDistance, learnDetourFactor } from '../src/utils/gapFill';

const T0 = 1_700_000_000_000;
const A = { lat: 51.5, lon: -0.12, t: T0 };

/** A point `m` metres north of A, `s` seconds later. */
function north(m: number, s: number) {
  const [lat, lon] = destination(A.lat, A.lon, 0, m);
  return { lat, lon, t: T0 + s * 1000 };
}

/** Zig-zag path: each leg 100 m at ±angle off north, so path/chord = 1/cos(angle). */
function zigzag(legs: number, angleDeg: number) {
  const pts = [{ lat: A.lat, lon: A.lon, segment: 0, segmentDistance: 0 }];
  for (let i = 0; i < legs; i++) {
    const p = pts[pts.length - 1];
    const [lat, lon] = destination(p.lat, p.lon, i % 2 ? angleDeg : 360 - angleDeg, 100);
    pts.push({ lat, lon, segment: 0, segmentDistance: haversine(p.lat, p.lon, lat, lon) });
  }
  return pts;
}

describe('learnDetourFactor', () => {
  it('falls back to the default with too little data', () => {
    expect(learnDetourFactor([])).toBe(DEFAULT_DETOUR);
    expect(learnDetourFactor(zigzag(4, 30))).toBe(DEFAULT_DETOUR);
  });

  it('learns a bendy road (≈1.15 for 30° zig-zags)', () => {
    const f = learnDetourFactor(zigzag(60, 30));
    expect(f).toBeGreaterThan(1.12);
    expect(f).toBeLessThan(1.2);
  });

  it('keeps the factor between 1.1 and 1.5', () => {
    expect(learnDetourFactor(zigzag(60, 0))).toBe(MIN_DETOUR); // dead straight road
    expect(learnDetourFactor(zigzag(200, 60))).toBe(MAX_DETOUR); // very twisty
  });

  it('does not measure across pauses or gaps', () => {
    const a = zigzag(60, 30);
    const b = a.map((p, i) => ({ ...p, segment: i % 3 })); // segment changes every point
    expect(learnDetourFactor(b)).toBe(DEFAULT_DETOUR);
  });
});

describe('estimateGap', () => {
  it('uses straight line × bendiness when there is no route', () => {
    const e = estimateGap(A, north(2000, 120), 1.3);
    expect(e.method).toBe('detour');
    expect(e.distanceM).toBeCloseTo(2600, 0);
  });

  it('uses the road route when it is believable', () => {
    const e = estimateGap(A, north(2000, 120), 1.3, 2450);
    expect(e.method).toBe('route');
    expect(e.distanceM).toBe(2450);
  });

  it('ignores a route shorter than the straight line or far too long', () => {
    expect(estimateGap(A, north(2000, 120), 1.3, 1500).method).toBe('detour');
    expect(estimateGap(A, north(2000, 120), 1.3, 9000).method).toBe('detour');
  });

  it('adds nothing extra when the car barely moved', () => {
    const e = estimateGap(A, north(20, 600), 1.3, 800);
    expect(e.method).toBe('straight');
    expect(e.distanceM).toBeCloseTo(20, 0);
  });

  it('never implies more than ~200 km/h, but never less than the straight line', () => {
    // 3 km in 60 s straight line = 180 km/h; ×1.3 would be 234 km/h → capped at 55 m/s × 60 s = 3300 m.
    const e = estimateGap(A, north(3000, 60), 1.3);
    expect(e.distanceM).toBeCloseTo(3300, 0);
    const f = estimateGap(A, north(5000, 60), 1.3);
    expect(f.distanceM).toBeCloseTo(5000, 0);
  });
});

describe('fetchRouteDistance', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('reads the OSRM driving distance and sends only the two points', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ code: 'Ok', routes: [{ distance: 2450.7 }] })));
    vi.stubGlobal('fetch', fetchMock);
    const d = await fetchRouteDistance(A, north(2000, 120));
    expect(d).toBe(2450.7);
    const url = String((fetchMock.mock.calls[0] as unknown[])[0]);
    expect(url).toMatch(/^https:\/\/router\.project-osrm\.org\/route\/v1\/driving\/-0\.120000,51\.500000;-0\.120000,51\.51\d+\?/);
  });

  it('returns null on errors or no route', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    expect(await fetchRouteDistance(A, north(2000, 120))).toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code: 'NoRoute' }))));
    expect(await fetchRouteDistance(A, north(2000, 120))).toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('busy', { status: 429 })));
    expect(await fetchRouteDistance(A, north(2000, 120))).toBeNull();
  });
});
