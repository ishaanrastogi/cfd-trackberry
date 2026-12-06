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

import { LapTimer, gateFromEdges } from '../src/utils/laps';

const M = 1 / 111320; // ~deg latitude per metre
describe('map-drawn lines', () => {
  // A road running north at lon 0; the line is drawn across it from x=-6 m to x=+6 m at y=0.
  const edges = gateFromEdges({ lat: 0, lon: -6 * M }, { lat: 0, lon: 6 * M });
  it('builds a gate across the road', () => {
    expect(edges.widthM).toBeGreaterThan(12);
    expect(Math.round(edges.heading) % 180).toBe(0); // perpendicular to an east-west line
  });
  it('counts laps driving either way round (direction fixed by first crossing)', () => {
    for (const dir of [1, -1]) {
      const lt = new LapTimer(edges, 5);
      let t = 0, events = 0;
      // cross the line 3 times in the same direction (teleporting back between passes)
      for (let pass = 0; pass < 3; pass++) {
        lt.push({ t: (t += 10000), lat: -20 * M * dir, lon: 0 });
        lt.push({ t: (t += 1000), lat: 20 * M * dir, lon: 0 });
        events++;
      }
      expect(lt.laps.length).toBe(2);
      expect(events).toBe(3);
    }
  });
  it('sprint mode times start line to finish line', () => {
    const start = gateFromEdges({ lat: 0, lon: -6 * M }, { lat: 0, lon: 6 * M });
    const finish = gateFromEdges({ lat: 400 * M, lon: -6 * M }, { lat: 400 * M, lon: 6 * M });
    const lt = new LapTimer(start, 3, finish);
    let ev = null;
    for (let i = 0; i <= 25; i++) { const e = lt.push({ t: i * 1000, lat: (-10 + i * 20) * M, lon: 0 }); if (e) ev = e; }
    expect(lt.laps.length).toBe(1);
    expect(lt.laps[0].timeS).toBeCloseTo(20, 1); // 400 m at 20 m/s
    expect(ev?.type).toBe('lap');
  });
  it('sprint mode allows short runs (below the circuit minimum lap time)', () => {
    const start = gateFromEdges({ lat: 0, lon: -6 * M }, { lat: 0, lon: 6 * M });
    const finish = gateFromEdges({ lat: 100 * M, lon: -6 * M }, { lat: 100 * M, lon: 6 * M });
    const lt = new LapTimer(start, 15, finish);
    for (let i = 0; i <= 8; i++) lt.push({ t: i * 1000, lat: (-10 + i * 20) * M, lon: 0 });
    expect(lt.laps.length).toBe(1);
    expect(lt.laps[0].timeS).toBeCloseTo(5, 1);
  });
});
