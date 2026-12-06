import { describe, expect, it } from 'vitest';
import { fmtLapTime, lapPoints } from '../src/utils/laps';
import { gateEnds } from '../src/components/RouteMap';

describe('lap map helpers', () => {
  it('formats lap times', () => {
    expect(fmtLapTime(83.456)).toBe('1:23.46');
    expect(fmtLapTime(null)).toBe('0:00.00');
  });
  it('selects the points of one lap plus one either side', () => {
    const pts = [0, 1, 2, 3, 4, 5, 6].map((t) => ({ t: t * 1000 }));
    expect(lapPoints(pts, { startT: 1500, endT: 4500 }).map((p) => p.t)).toEqual([1000, 2000, 3000, 4000, 5000]);
  });
  it('draws the start/finish line across the direction of travel', () => {
    const [a, b] = gateEnds({ lat: 0, lon: 0, heading: 0, widthM: 30 }); // driving north -> line runs east-west
    expect(a[1]).toBeCloseTo(0, 8);
    expect(b[1]).toBeCloseTo(0, 8);
    expect(Math.abs(b[0] - a[0]) * 111320).toBeCloseTo(30, 0);
  });
});
